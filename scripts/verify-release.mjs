/**
 * 发布就绪性检查。
 *
 * 发版会触及一些别的检查覆盖不到的事实，每一条都真出过错。这个脚本把它们钉死：
 *
 *   1. **版本一致** —— package.json、CHANGELOG 与该版本对应的章节必须同名；
 *   2. **locale 文案** —— 插件列表里显示的就是它，改功能却忘了改这里，
 *      用户看到的是旧描述；
 *   3. **打包清单** —— `files` 必须覆盖发布新增的文件，且不能误带 `scripts/`；
 *   4. **构建产物已入库** —— `files` 里有 `lib`，而 CI 用仓库里的 `lib` 发布；
 *      `lib/` 没提交或与 `src/` 不同步，发出去的包就是错的；
 *   5. **没有误提交的产物** —— 散落的 `.tgz`、临时脚本。
 *
 * Task 5 把第 4 条从「存在且被跟踪」升级为**一致性**，三类失败分开报：
 *
 *  - `lib/` 下的已跟踪文件有未提交修改（本地构建过却没提交）——发布的
 *    tarball 与仓库内容不一致；
 *  - `lib/` 下有未入库的产物（新产物忘了 `git add`）——`files` 规则会把它
 *    漏掉，包缺文件却全绿；
 *  - 受跟踪产物清单与 `lib/` 实际 JS/map 不一致（清单本身退化成「只要有
 *    任意文件」）。
 *
 * Task 6 追加**独立的声明清单**（{@link TRACKED_DECLARATIONS} 与整棵
 * `lib/types/**` 的 tracked/存在性）。它与上面的 JS/map 子集比较是两条并行
 * 断言：声明不是 `.js`/`.js.map`，塞进同一个清单再要求「清单与 JS/map 完全
 * 相等」是自相矛盾的契约；反过来只比较 JS/map 又会让「声明忘了提交」静默
 * 通过。
 *
 * 三条返回路径的 git 调用都带 `-c core.quotepath=false`：git 默认把非 ASCII
 * 路径转成八进制转义（`"lib/\344\270\255..."`），失败详情于是不可读、也无法
 * 直接 `git add`。`-c` 只作用于单次调用，不改用户全局配置。
 *
 * 所有输入都从 package.json 推导，因此改了版本号却没写 CHANGELOG 章节时，
 * 这里会失败——这正是想要的约束。
 *
 * 两类曾经的失效方式：
 *
 *  - **跟踪断言太弱**：`git ls-files lib/` 只要有任意一个文件就成立，
 *    `lib/client.js` 没入库也能发布。现在按 `TRACKED_ARTIFACTS` **逐文件**
 *    断言存在且被跟踪；Task 6 再把 `lib/types/**` 加进清单。
 *  - **不受控 I/O**：`.gitignore` / `locale/` 缺失时 `readFileSync` /
 *    `readdirSync` 抛 ENOENT，本该是一条失败项，却变成连 PASS/FAIL 都没有的
 *    堆栈。现在全部聚合成失败项。
 *
 * 用法：
 *   pnpm verify:release
 *
 * 退出码：0 = 可以发布；1 = 有未通过项。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 项目根目录（本文件在 scripts/ 下）。 */
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * `.gitignore` 里等价于「忽略整个 `lib/`」的写法。
 *
 * 旧实现只认逐字 `lib/`，于是把忽略规则写成 `lib`、`/lib`、`/lib/` 或
 * `lib/**` 时，`lib/` 明明被忽略、发布包里没有主入口，门禁却是绿的。
 * 只比较这些整目录形式：`lib/*.map` 之类的细粒度规则不应让门禁失败。
 */
export const IGNORED_LIB_FORMS = new Set(['lib', '/lib', 'lib/', '/lib/', 'lib/**'])

/**
 * 判断本文件是否作为入口被执行（`pnpm verify:release` / `prepublishOnly`）。
 *
 * `import.meta.main` 只在较新的 Node 上存在，而 `engines.node` 允许
 * `^22.19.0 || >=24.0.0`：在 22.19 与 24.0 上它恒为 `undefined`，脚本会
 * 「什么都不做然后 exit 0」——发布就绪检查于是假绿。因此必须有
 * `process.argv[1]` 回退，而不是把 engines 抬到只有新版才有的特性上。
 * @returns {boolean} 是否直接运行。
 */
function isMain() {
  if (typeof import.meta.main === 'boolean') return import.meta.main
  const entry = process.argv[1]
  if (entry === undefined) return false
  return resolve(entry) === resolve(fileURLToPath(import.meta.url))
}

/**
 * 必须入库的构建产物（`files` 里的 `lib` 由 CI 原样发布）。
 *
 * 当前是两份 JS 与客户端 sourcemap。**声明产物不在本清单里**：它们是
 * {@link TRACKED_DECLARATIONS} 的独立契约。清单与 `lib/` 实际产物的比较只取
 * **JS/map 子集**（见 {@link bundleArtifactsOf}），声明由
 * {@link declarationArtifactsOf} 与 tracked 断言守住。
 */
export const TRACKED_ARTIFACTS = [
  'lib/index.js',
  'lib/client.js',
  'lib/client.js.map',
]

/**
 * 必须入库的**公开声明入口**（`package.json` 的 `types` / `exports` 指向它们）。
 *
 * 只列两个入口不够：`lib/types/**` 下的其它 `.d.ts`（各模块的声明）同样会被
 * `files: ["lib"]` 发布出去，忘了 `git add` 时「入口存在」仍然绿。因此除了
 * 逐入口断言，还要断言**磁盘上的每个声明都被跟踪**、且**被跟踪的声明都还在
 * 磁盘上**（`tsc` 换了产物布局时不会留下旧文件）。
 */
export const TRACKED_DECLARATIONS = [
  'lib/types/index.d.ts',
  'lib/types/client/index.d.ts',
]

/** 声明产物的根目录（仓库相对、正斜杠）。 */
export const DECLARATIONS_ROOT = 'lib/types'

/** `lib/` 里由 bundler 产出的产物后缀（类型声明不在此列）。 */
const BUNDLE_SUFFIXES = ['.js', '.js.map']

/**
 * 从受跟踪产物清单里取出 JS 与 sourcemap 子集（按字典序）。
 *
 * `TRACKED_ARTIFACTS` 将来会包含 `lib/types/**` 声明，而「清单与 `lib/`
 * 实际产物一致」比较的对象是 bundler 产物。取子集而不是要求完全相等，
 * 否则一条必然变红的自相矛盾契约会逼人删掉声明。
 * @param {readonly string[]} artifacts - 受跟踪产物清单（可含类型声明）。
 * @returns {string[]} 按字典序排序的 JS/map 子集。
 */
export function bundleArtifactsOf(artifacts) {
  return [...artifacts]
    .filter(artifact => BUNDLE_SUFFIXES.some(suffix => artifact.endsWith(suffix)))
    .sort()
}

/**
 * 递归列出 `lib/types` 下的全部声明文件（仓库相对、正斜杠、按字典序）。
 *
 * 读取失败**向上抛**：调用方必须把它聚合成失败项，而不是让目录缺失退化成
 * 「没有声明产物」的静默通过。
 * @param {string} root - 项目根。
 * @returns {string[]} 声明文件。
 */
export function declarationArtifactsOf(root) {
  /** @type {string[]} */
  const files = []
  /**
   * 递归。
   * @param {string} directory - 绝对目录。
   */
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name)
      if (entry.isDirectory()) walk(absolute)
      else if (entry.isFile() && entry.name.endsWith('.d.ts')) {
        files.push(relative(root, absolute).split(sep).join('/'))
      }
    }
  }
  walk(join(root, DECLARATIONS_ROOT))
  return files.sort()
}

/**
 * 运行发布就绪性检查。
 * @param {{ root?: string, log?: (message?: unknown) => void, trackedArtifacts?: readonly string[], trackedDeclarations?: readonly string[] }} [options] - 测试可指向受控夹具。
 * @returns {{ code: number, failures: string[], name: string | null, version: string | null }} 结果。
 */
export function verifyRelease(options = {}) {
  const root = options.root ?? ROOT
  const log = options.log ?? console.log
  const trackedArtifacts = options.trackedArtifacts ?? TRACKED_ARTIFACTS
  const trackedDeclarations = options.trackedDeclarations ?? TRACKED_DECLARATIONS

  /** @type {string[]} */
  const failures = []
  /**
   * 记录一条断言。
   * @param {string} label - 断言名。
   * @param {boolean} ok - 是否通过。
   * @param {string} [detail] - 可选的补充说明。
   */
  const check = (label, ok, detail) => {
    log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail === undefined ? '' : ` — ${detail}`}`)
    if (!ok) failures.push(label)
  }

  // ── 读取输入 ──────────────────────────────────────────────────────────
  // 这些读取曾经直接裸跑，于是「package.json 不可读」这种本该被本脚本报出来的
  // 情况，反而变成一条 ENOENT 堆栈、一条 PASS/FAIL 都没有。
  let manifest
  try {
    manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  } catch (error) {
    log(`无法读取 package.json：${error.message}`)
    return { code: 1, failures: [`无法读取 package.json：${error.message}`], name: null, version: null }
  }

  const { name, version, files } = manifest
  const changelogPath = join(root, 'CHANGELOG.md')
  let changelog = null
  try {
    changelog = readFileSync(changelogPath, 'utf8')
  } catch {
    changelog = null
  }

  log(`包名    : ${name}`)
  log(`版本    : ${version}`)
  log('')

  // ── 1. 版本一致 ───────────────────────────────────────────────────────
  check('package.json 有 name 与 version', Boolean(name) && Boolean(version))

  if (changelog === null) {
    check('CHANGELOG.md 存在', false)
  } else {
    check('CHANGELOG.md 存在', true)
    // 本版本对应的章节标题，例如 `## [0.1.0] — 2026-10-26`
    const escaped = version.replace(/\./g, '\\.')
    const heading = new RegExp(`^## \\[${escaped}\\][^\\n]*$`, 'm')
    const section = changelog.match(heading)
    check(`CHANGELOG 有 [${version}] 章节`, section !== null)

    // 该章节不能再挂着「未发布」——那是给还没发的版本用的占位。
    if (section !== null) {
      const rest = changelog.slice(section.index + section[0].length)
      const nextHeading = rest.search(/^## /m)
      const body = nextHeading === -1 ? rest : rest.slice(0, nextHeading)
      const titleLine = section[0]
      const stillUnreleased = /未发布|unreleased/i.test(titleLine) || /未发布|unreleased/i.test(body.slice(0, 200))
      check(`[${version}] 章节已标注发布日期（不带「未发布」）`, !stillUnreleased,
        stillUnreleased ? '标题或开头仍写着「未发布」' : undefined)
      // 发布日期要是个真实日期，别写占位符。
      check(`[${version}] 章节标题含日期`, /\d{4}-\d{2}-\d{2}/.test(titleLine), titleLine.trim())
    }
  }

  // ── 2. locale 文案 ────────────────────────────────────────────────────
  // 插件列表里显示什么，取决于这两个文件；它们与 README 是两处独立的文案。
  for (const lang of ['zh', 'en']) {
    const path = join(root, 'locale', `${lang}.json`)
    if (!existsSync(path)) {
      check(`locale/${lang}.json 存在`, false)
      continue
    }
    let text
    try {
      text = readFileSync(path, 'utf8')
    } catch (error) {
      check(`locale/${lang}.json 可读`, false, error.message)
      continue
    }
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch (error) {
      check(`locale/${lang}.json 是合法 JSON`, false, error.message)
      continue
    }
    check(`locale/${lang}.json 是合法 JSON`, true)
    const meta = parsed.meta ?? {}
    check(`locale/${lang}.json 有 meta.title`, typeof meta.title === 'string' && meta.title.length > 0)
    check(`locale/${lang}.json 有 meta.description`, typeof meta.description === 'string' && meta.description.length > 0)
  }

  // ── 3. 打包清单 ───────────────────────────────────────────────────────
  check('package.json 有 files 数组', Array.isArray(files) && files.length > 0)

  if (Array.isArray(files)) {
    // 发布必须带上的东西。
    for (const required of ['lib', 'cordis.patch.yml', 'README.md', 'LICENSE', 'CHANGELOG.md']) {
      check(`files 覆盖 ${required}`, files.includes(required))
    }
    // 不该发出去的：脚本与测试只用于开发。
    for (const forbidden of ['scripts', 'tests']) {
      check(`files 不包含 ${forbidden}/`, !files.includes(forbidden))
    }
    // locale 用通配符列出时要确认真的能匹配到文件。
    if (files.includes('locale/*.json')) {
      try {
        const localeFiles = readdirSync(join(root, 'locale')).filter(file => file.endsWith('.json'))
        check('files 的 locale/*.json 能匹配到文件', localeFiles.length > 0, `${localeFiles.length} 个`)
      } catch (error) {
        check('files 的 locale/*.json 能列出 locale 目录', false, error.message)
      }
    }
  }

  // ── 4. 构建产物已入库且与源码同步 ─────────────────────────────────────
  // 这条是本项目特有的：`files` 发的是仓库里的 `lib/`，而不是发布时现构建的产物。
  // 若 `lib/` 被 gitignore 或忘了提交，发出去的包会缺主入口。
  if (Array.isArray(files) && files.includes('lib')) {
    for (const artifact of trackedArtifacts) {
      check(`${artifact} 存在`, existsSync(join(root, artifact)))
    }

    // 逐文件断言，而不是 `tracked.length > 0`：只提交一个产物时后者是绿的。
    let tracked = null
    // 用 spawnSync 而不是 execFileSync：后者在 Node 26 会把 git 的 stderr
    // 直接回显，非仓库目录下先打一行 `fatal: not a git repository` 再给失败项。
    // `-c core.quotepath=false`：非 ASCII 路径必须原样输出（见文件头注释）。
    const listing = spawnSync('git', ['-c', 'core.quotepath=false', 'ls-files', 'lib/'],
      { cwd: root, encoding: 'utf8' })
    if (listing.error !== undefined || listing.status !== 0) {
      const detail = listing.error?.message
        ?? (listing.stderr.trim() || `git 以退出码 ${listing.status} 结束`)
      check('lib/ 的 git 跟踪状态可读', false, detail)
    } else {
      tracked = listing.stdout.split('\n').filter(Boolean)
    }
    if (tracked !== null) {
      for (const artifact of trackedArtifacts) {
        check(`${artifact} 已被 git 跟踪`, tracked.includes(artifact),
          tracked.includes(artifact) ? undefined : '未入库，检查 .gitignore 或忘了 git add')
      }
      log(`  lib/ 已跟踪 ${tracked.length} 个文件`)

      // 已跟踪产物必须与工作区逐字节一致：本地构建过却忘记提交时，
      // 发布的 tarball（来自工作区）与仓库内容（来自 index）不同。
      // 用 `git diff`（工作区 vs index）而不是 `git status`：夹具是未提交的
      // 新仓库，`status` 会把所有已 add 的文件都报成 `A`。
      const dirty = spawnSync('git', ['-c', 'core.quotepath=false', 'diff', '--name-only', '--', 'lib/'],
        { cwd: root, encoding: 'utf8' })
      if (dirty.error !== undefined || dirty.status !== 0) {
        const detail = dirty.error?.message
          ?? (dirty.stderr.trim() || `git 以退出码 ${dirty.status} 结束`)
        check('lib/ 的未提交修改状态可读', false, detail)
      } else {
        const changed = dirty.stdout.split('\n').filter(Boolean)
        check('lib/ 没有未提交的修改', changed.length === 0,
          changed.length === 0 ? undefined : `请 pnpm build 后提交：${changed.join(', ')}`)
      }

      // 未入库的产物会被 `files` 规则静默漏掉：包缺文件，本地门禁全绿。
      const untrackedListing = spawnSync('git', [
        '-c', 'core.quotepath=false', 'ls-files', '--others', '--exclude-standard', '--', 'lib/',
      ], { cwd: root, encoding: 'utf8' })
      if (untrackedListing.error !== undefined || untrackedListing.status !== 0) {
        const detail = untrackedListing.error?.message
          ?? (untrackedListing.stderr.trim() || `git 以退出码 ${untrackedListing.status} 结束`)
        check('lib/ 的未入库产物清单可读', false, detail)
      } else {
        const untracked = untrackedListing.stdout.split('\n').filter(Boolean)
        check('lib/ 没有未入库的产物', untracked.length === 0,
          untracked.length === 0 ? undefined : `请 git add：${untracked.join(', ')}`)
      }
    }

    // 清单本身必须完整：新增/删除产物时若忘了同步 TRACKED_ARTIFACTS，
    // 「逐文件 tracked」会静默退化成「只要清单里的文件在」。
    // 只比较 JS/map 子集：清单将来含 `lib/types/**` 声明，而声明不在
    // `lib/*.js` 的产物集合里（见 `bundleArtifactsOf`）。
    /** @type {string[] | null} */
    let actualArtifacts = null
    try {
      actualArtifacts = readdirSync(join(root, 'lib'))
        .filter(entry => BUNDLE_SUFFIXES.some(suffix => entry.endsWith(suffix)))
        .map(entry => `lib/${entry}`)
        .sort()
    } catch (error) {
      check('lib/ 产物清单可读', false, error.message)
    }
    if (actualArtifacts !== null) {
      const expected = bundleArtifactsOf(trackedArtifacts)
      const same = expected.length === actualArtifacts.length
        && expected.every((artifact, index) => artifact === actualArtifacts[index])
      check('受跟踪产物清单与 lib/ 实际 JS/map 一致', same,
        same ? undefined : `清单 [${expected.join(', ')}] ≠ 实际 [${actualArtifacts.join(', ')}]`)
    }

    let gitignore = null
    try {
      gitignore = readFileSync(join(root, '.gitignore'), 'utf8')
    } catch (error) {
      check('.gitignore 可读', false, error.message)
    }
    if (gitignore !== null) {
      // 逐行 trim + 去空行/注释后比较等价形式；只认整目录忽略。
      const rules = gitignore
        .split('\n')
        .map(line => line.trim())
        .filter(line => line !== '' && !line.startsWith('#'))
      const ignoring = rules.filter(rule => IGNORED_LIB_FORMS.has(rule))
      check('.gitignore 不再忽略 lib/', ignoring.length === 0,
        ignoring.length > 0 ? `发现忽略规则：${ignoring.join(', ')}` : undefined)
    }
  }

  // ── 4b. 声明产物（Task 6，独立于 JS/map 子集）────────────────────────
  // `package.json` 的 `types` / `exports` 现在指向 `lib/types/**`。声明与
  // JS/map 是两条并行契约：
  //  - 只比较 JS/map 时，声明忘了提交（或换了布局留下旧文件）仍然全绿；
  //  - 把声明塞进 TRACKED_ARTIFACTS 再要求「清单与 JS/map 完全相等」，
  //    那条契约必然变红（声明不是 .js/.js.map）。
  // 因此这里单独断言：两个入口存在且被跟踪；磁盘上的每个 .d.ts 都被跟踪；
  // 被跟踪的 .d.ts 都还在磁盘上；声明根目录不是「空目录假装通过」。
  if (Array.isArray(files) && files.includes('lib')) {
    for (const declaration of trackedDeclarations) {
      check(`${declaration} 存在`, existsSync(join(root, declaration)))
    }

    /** @type {string[] | null} */
    let onDisk = null
    try {
      onDisk = declarationArtifactsOf(root)
    } catch (error) {
      // 目录缺失是「构建没跑」的强信号，必须是失败项而不是 ENOENT 堆栈。
      check('lib/types 声明产物清单可读', false, error.message)
    }
    if (onDisk !== null) {
      check('lib/types 至少有一个声明产物', onDisk.length > 0,
        onDisk.length === 0 ? '请先 pnpm build:types' : undefined)
      for (const declaration of trackedDeclarations) {
        check(`${declaration} 是声明产物清单的一项`, onDisk.includes(declaration),
          onDisk.includes(declaration) ? undefined : `实际：${onDisk.join(', ') || '（空）'}`)
      }
    } else {
      // 目录不可读时「至少有一个声明产物」同样不成立：把它作为独立失败项报出，
      // 而不是让整组声明断言静默消失。
      check('lib/types 至少有一个声明产物', false, '声明产物清单不可读')
    }

    // 逐文件断言「磁盘上的声明都已入库」：只列两个入口时，其它模块的 .d.ts
    // 忘了 `git add` 仍然绿，而 `files: ["lib"]` 会把它一起发布出去。
    const declarationListing = spawnSync('git', [
      '-c', 'core.quotepath=false', 'ls-files', '--', `${DECLARATIONS_ROOT}/`,
    ], { cwd: root, encoding: 'utf8' })
    if (declarationListing.error !== undefined || declarationListing.status !== 0) {
      const detail = declarationListing.error?.message
        ?? (declarationListing.stderr.trim() || `git 以退出码 ${declarationListing.status} 结束`)
      check('lib/types 的 git 跟踪状态可读', false, detail)
    } else if (onDisk !== null) {
      const trackedDeclarationsOnDisk = declarationListing.stdout.split('\n').filter(Boolean)
      const untrackedDeclarations = onDisk.filter(declaration => !trackedDeclarationsOnDisk.includes(declaration))
      check('lib/types 下每个声明产物都被 git 跟踪', untrackedDeclarations.length === 0,
        untrackedDeclarations.length === 0 ? undefined : `请 git add：${untrackedDeclarations.join(', ')}`)
      // 反向：index 里跟踪、磁盘上却没有 —— 换布局（或删模块）后留下的幽灵，
      // 会让发布包声称含有一个并不存在的声明。
      const missingDeclarations = trackedDeclarationsOnDisk.filter(declaration => !onDisk.includes(declaration))
      check('被跟踪的声明产物都在磁盘上', missingDeclarations.length === 0,
        missingDeclarations.length === 0 ? undefined : `磁盘缺少：${missingDeclarations.join(', ')}`)
      log(`  lib/types 已跟踪 ${trackedDeclarationsOnDisk.length} 个声明（磁盘 ${onDisk.length} 个）`)
    }
  }

  // ── 5. 没有误提交的产物 ───────────────────────────────────────────────
  try {
    const stray = readdirSync(root).filter(entry => entry.endsWith('.tgz'))
    check('仓库根目录没有 .tgz 产物', stray.length === 0, stray.length > 0 ? stray.join(', ') : undefined)
  } catch (error) {
    check('仓库根目录可读', false, error.message)
  }

  // ── 汇总 ──────────────────────────────────────────────────────────────
  log('')
  if (failures.length === 0) {
    log(`✅ 发布就绪：${name}@${version}`)
    return { code: 0, failures, name, version }
  }
  log(`❌ ${failures.length} 项未通过：`)
  for (const item of failures) log(`   - ${item}`)
  return { code: 1, failures, name, version }
}

if (isMain()) {
  process.exit(verifyRelease().code)
}
