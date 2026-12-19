/**
 * 发布就绪性检查（`scripts/verify-release.mjs`）的受控夹具。
 *
 * 旧实现的失效方式分两类：
 *
 *  - **跟踪断言太弱**：`git ls-files lib/` 只要有任意一个文件（例如只有
 *    `lib/index.js`）就成立，`lib/client.js` 与 `lib/client.js.map` 没入库也
 *    发得出去。现在必须**逐文件**断言存在且被跟踪。
 *  - **I/O 不受控**：`.gitignore` 缺失时 `readFileSync` 抛 ENOENT，`locale/`
 *    目录缺失时 `readdirSync` 抛 ENOENT —— 本该作为一条失败项报出，却变成
 *    连 PASS/FAIL 都没有的堆栈。现在必须聚合。
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { TRACKED_ARTIFACTS, TRACKED_DECLARATIONS, verifyRelease } from '../scripts/verify-release.mjs'

/** 本文件创建的临时目录，测试结束后统一清理。 */
const tempDirs = []

/**
 * 建一个临时目录。
 * @param {string} prefix - 目录名前缀。
 * @returns {string} 绝对路径。
 */
function makeTempDir(prefix) {
  const directory = mkdtempSync(join(tmpdir(), `dsh-verify-release-${prefix}-`))
  tempDirs.push(directory)
  return directory
}

/**
 * 写一个文件（自动建父目录）。
 * @param {string} root - 项目根。
 * @param {string} relativePath - 相对路径。
 * @param {string} content - 文件内容。
 */
function write(root, relativePath, content) {
  const absolute = join(root, relativePath)
  mkdirSync(dirname(absolute), { recursive: true })
  writeFileSync(absolute, content, 'utf8')
}

/**
 * 运行 git 并断言成功。
 * @param {string[]} args - git 参数。
 * @param {string} cwd - 工作目录。
 * @returns {string} 标准输出（已 trim）。
 */
function git(args, cwd) {
  const result = spawnSync('git', [
    '-c', 'user.name=dsh-test', '-c', 'user.email=dsh-test@example.invalid', ...args,
  ], { cwd, encoding: 'utf8' })
  assert.equal(result.status, 0, `git ${args.join(' ')} 失败：${result.stderr}`)
  return result.stdout.trim()
}

/**
 * 建一个完整的发布夹具。
 * @param {{ track?: string[] }} [options] - 默认把全部产物加入 index。
 * @returns {string} 夹具根目录。
 */
function makeFixture(options = {}) {
  const root = makeTempDir('green')
  write(root, 'package.json', `${JSON.stringify({
    name: 'dsh-auto-expand',
    version: '0.3.1',
    files: ['lib', 'cordis.patch.yml', 'README.md', 'LICENSE', 'CHANGELOG.md', 'locale/*.json'],
    engines: { dsh: '>=0.2.2-rc.1 <0.2.3' },
  }, null, 2)}\n`)
  write(root, 'CHANGELOG.md', '# 变更\n\n## [0.3.1] — 2026-11-10\n\n- 修复\n')
  write(root, 'README.md', '# fixture\n')
  write(root, 'LICENSE', 'MIT\n')
  write(root, 'cordis.patch.yml', 'name: dsh-auto-expand\n')
  write(root, 'locale/zh.json', `${JSON.stringify({ meta: { title: '标题', description: '描述' } })}\n`)
  write(root, 'locale/en.json', `${JSON.stringify({ meta: { title: 't', description: 'd' } })}\n`)
  write(root, '.gitignore', 'node_modules/\n*.log\n')
  write(root, 'lib/index.js', 'export {}\n')
  write(root, 'lib/client.js', 'window.__ModuleLoader__ = {}\n')
  write(root, 'lib/client.js.map', '{"version":3}\n')
  for (const declaration of TRACKED_DECLARATIONS) write(root, declaration, 'export {}\n')
  git(['init', '-q'], root)
  git(['add', ...(options.track ?? TRACKED_ARTIFACTS), ...TRACKED_DECLARATIONS], root)
  return root
}

/** 静默日志；测试只关心返回值。 */
const quiet = () => {}

after(() => {
  for (const directory of tempDirs) rmSync(directory, { recursive: true, force: true })
})

test('完整夹具通过（基线）', () => {
  const result = verifyRelease({ root: makeFixture(), log: quiet })
  assert.deepEqual(result.failures, [])
  assert.equal(result.code, 0)
  assert.equal(result.name, 'dsh-auto-expand')
})

test('只跟踪一个 lib 产物必须逐文件失败', () => {
  const root = makeFixture({ track: ['lib/index.js'] })
  const result = verifyRelease({ root, log: quiet })
  assert.equal(result.code, 1)
  const messages = result.failures.join('\n')
  for (const artifact of ['lib/client.js', 'lib/client.js.map']) {
    assert.match(messages, new RegExp(artifact.replace(/\./g, '\\.')),
      `${artifact} 未入库时必须单独报失败，而不是被 tracked.length>0 掩盖`)
  }
})

test('.gitignore 缺失时聚合失败而不是 ENOENT', () => {
  const root = makeFixture()
  rmSync(join(root, '.gitignore'))
  let result
  assert.doesNotThrow(() => {
    result = verifyRelease({ root, log: quiet })
  }, '.gitignore 缺失必须变成失败项')
  assert.equal(result.code, 1)
  assert.ok(result.failures.some(label => label.includes('.gitignore')),
    `必须报告 .gitignore：${JSON.stringify(result.failures)}`)
})

test('locale 文件缺失时聚合失败', () => {
  const root = makeFixture()
  rmSync(join(root, 'locale', 'zh.json'))
  const result = verifyRelease({ root, log: quiet })
  assert.equal(result.code, 1)
  assert.ok(result.failures.some(label => label.includes('locale/zh.json')))
})

test('locale 目录缺失时聚合失败而不是 ENOENT', () => {
  const root = makeFixture()
  rmSync(join(root, 'locale'), { recursive: true, force: true })
  let result
  assert.doesNotThrow(() => {
    result = verifyRelease({ root, log: quiet })
  }, 'locale 目录缺失不得让 readdirSync 抛错')
  assert.equal(result.code, 1)
  assert.ok(result.failures.some(label => label.includes('locale')),
    `必须报告 locale 目录不可读：${JSON.stringify(result.failures)}`)
})

test('产物存在性与 tracked 是两条独立断言', () => {
  // 1) 文件仍在磁盘、但已从 index 移除 => 存在通过、tracked 失败。
  const untracked = makeFixture()
  git(['rm', '--cached', '-q', 'lib/client.js.map'], untracked)
  const first = verifyRelease({ root: untracked, log: quiet })
  assert.equal(first.code, 1)
  assert.ok(first.failures.includes('lib/client.js.map 已被 git 跟踪'))
  assert.ok(!first.failures.includes('lib/client.js.map 存在'),
    '文件还在磁盘时不应误报存在性失败')

  // 2) 文件从磁盘删除、但仍在 index 里 => 存在失败、tracked 通过。
  const missing = makeFixture()
  rmSync(join(missing, 'lib', 'client.js.map'))
  const second = verifyRelease({ root: missing, log: quiet })
  assert.equal(second.code, 1)
  assert.ok(second.failures.includes('lib/client.js.map 存在'))
  assert.ok(!second.failures.includes('lib/client.js.map 已被 git 跟踪'),
    'index 里仍然跟踪时不应误报 tracked 失败')
})

test('仓库根目录的 .tgz 产物必须失败', () => {
  const root = makeFixture()
  write(root, 'dsh-auto-expand-0.3.1.tgz', '')
  const result = verifyRelease({ root, log: quiet })
  assert.equal(result.code, 1)
  assert.ok(result.failures.some(label => label.includes('.tgz')))
})

test('非 git 目录时受控报告 git 失败', () => {
  const root = makeFixture()
  rmSync(join(root, '.git'), { recursive: true, force: true })
  let result
  assert.doesNotThrow(() => {
    result = verifyRelease({ root, log: quiet })
  }, 'git 不可用必须变成失败项')
  assert.equal(result.code, 1)
  assert.ok(result.failures.some(label => label.includes('git')),
    `必须报告 git 跟踪状态不可读：${JSON.stringify(result.failures)}`)
})

test('.gitignore 的各种等价 lib 忽略写法都必须失败', () => {
  // 只认逐字 `lib/` 时，把规则写成 `lib`、`/lib`、`/lib/` 或 `lib/**`
  // 都能让 `lib/` 被忽略，而门禁是绿的。
  for (const form of ['lib', '/lib', 'lib/', '/lib/', 'lib/**']) {
    const root = makeFixture()
    write(root, '.gitignore', `node_modules/\n${form}\n`)
    const result = verifyRelease({ root, log: quiet })
    assert.equal(result.code, 1, `忽略规则 ${form} 必须让门禁失败`)
    assert.ok(result.failures.includes('.gitignore 不再忽略 lib/'),
      `必须报告忽略规则 ${form}：${JSON.stringify(result.failures)}`)
  }
})

test('.gitignore 里细粒度的 lib 规则不应误报', () => {
  // `lib/*.map` 只忽略 sourcemap，不是「忽略整个 lib/」，不能变红。
  const root = makeFixture()
  write(root, '.gitignore', 'node_modules/\nlib/*.map\n')
  const result = verifyRelease({ root, log: quiet })
  assert.equal(result.code, 0, JSON.stringify(result.failures))
})

// ── committed-lib 一致性（Task 5）───────────────────────────────────────
//
// 只断言「文件存在且被跟踪」还不够：本地 `pnpm build` 改了产物却不提交时，
// 发布的 tarball 与仓库内容不一致；而新产物忘了 `git add` 时，`files` 规则
// 会把它漏掉，包缺文件却全绿。下面三条把这两类失败与「清单不再完整」分开报。

test('lib/ 下有未入库的产物必须失败（untracked 门禁）', () => {
  const root = makeFixture()
  write(root, 'lib/extra.js', 'export {}\n')
  const result = verifyRelease({ root, log: quiet })
  assert.equal(result.code, 1)
  assert.ok(result.failures.includes('lib/ 没有未入库的产物'),
    `未入库产物必须单独报失败：${JSON.stringify(result.failures)}`)
})

test('lib/ 已跟踪产物被修改必须失败（committed-lib diff 门禁）', () => {
  const root = makeFixture()
  write(root, 'lib/client.js', 'window.__ModuleLoader__ = { changed: true }\n')
  const result = verifyRelease({ root, log: quiet })
  assert.equal(result.code, 1)
  assert.ok(result.failures.includes('lib/ 没有未提交的修改'),
    `构建产物与入库内容不一致时必须失败：${JSON.stringify(result.failures)}`)
})

test('受跟踪产物清单必须与 lib/ 实际 JS/map 完全一致', () => {
  // 清单少一项时「逐文件 tracked」只覆盖剩下的文件，新增产物会静默漏检。
  // Task 6 加入 `lib/types/**` 后本断言仍只比较 JS 与 map（类型声明不在清单里）。
  const root = makeFixture()
  const result = verifyRelease({ root, log: quiet, trackedArtifacts: ['lib/index.js'] })
  assert.equal(result.code, 1)
  assert.ok(result.failures.includes('受跟踪产物清单与 lib/ 实际 JS/map 一致'),
    `清单不完整时必须失败：${JSON.stringify(result.failures)}`)
})

// ── 非 ASCII 路径（Task 5 fix round 1）────────────────────────────────
//
// git 默认把非 ASCII 路径转成八进制转义（`"lib/\344\270\255\346\226\207.js"`），
// 失败详情于是不可读、也无法直接 `git add`。三条返回路径的 git 调用都必须带
// `-c core.quotepath=false`（只作用于单次调用，不改用户全局配置）。

/**
 * 收集 `verifyRelease` 的日志行。
 * @param {Parameters<typeof verifyRelease>[0]} options - 传给 verifyRelease 的选项。
 * @returns {{ result: ReturnType<typeof verifyRelease>, output: string }} 结果与完整日志。
 */
function runWithLog(options) {
  const lines = []
  const result = verifyRelease({ ...options, log: message => lines.push(String(message)) })
  return { result, output: lines.join('\n') }
}

test('未入库的非 ASCII 产物按原样报告（core.quotepath=false）', () => {
  const root = makeFixture()
  write(root, 'lib/未入库.js', 'export {}\n')
  const { result, output } = runWithLog({ root })
  assert.equal(result.code, 1)
  assert.ok(result.failures.includes('lib/ 没有未入库的产物'),
    `未入库产物必须单独报失败：${JSON.stringify(result.failures)}`)
  assert.ok(output.includes('lib/未入库.js'),
    `失败详情必须包含原始路径，实际：${output}`)
  assert.doesNotMatch(output, /\\[0-7]{3}/,
    '不得输出 git 的八进制转义路径（core.quotepath=false）')
})

test('被修改的非 ASCII 已跟踪产物按原样报告（core.quotepath=false）', () => {
  const root = makeFixture()
  write(root, 'lib/中文.js', 'export const a = 1\n')
  git(['add', 'lib/中文.js'], root)
  // 清单里同时包含它：JS/map 子集比较仍应通过（`lib/中文.js` 是 `.js`）。
  const trackedArtifacts = [...TRACKED_ARTIFACTS, 'lib/中文.js']
  assert.equal(verifyRelease({ root, log: quiet, trackedArtifacts }).code, 0,
    '基线夹具必须通过')

  write(root, 'lib/中文.js', 'export const a = 2\n')
  const { result, output } = runWithLog({ root, trackedArtifacts })
  assert.equal(result.code, 1)
  assert.ok(result.failures.includes('lib/ 没有未提交的修改'),
    `已跟踪产物被修改时必须失败：${JSON.stringify(result.failures)}`)
  assert.ok(output.includes('lib/中文.js'),
    `失败详情必须包含原始路径，实际：${output}`)
  assert.doesNotMatch(output, /\\[0-7]{3}/,
    '不得输出 git 的八进制转义路径（core.quotepath=false）')
})

// ── 清单契约：JS/map 子集（Task 5）与声明清单（Task 6）并行 ────────────
//
// Task 6 把 `lib/types/**` 声明加进了发布物。若这里仍要求「清单与 lib/ 的
// JS/map 完全相等」，那条契约在 Task 6 落地时必然变红——声明不是 JS/map。
// 比较因此只取清单的 JS/map **子集**；声明由下面那组独立断言守住。

test('受跟踪清单里的类型声明不参与 JS/map 子集比较', () => {
  const root = makeFixture()
  write(root, 'lib/types/index.d.ts', 'export type A = 1\n')
  git(['add', 'lib/types/index.d.ts'], root)
  const trackedArtifacts = [...TRACKED_ARTIFACTS, 'lib/types/index.d.ts']
  const result = verifyRelease({ root, log: quiet, trackedArtifacts })
  assert.deepEqual(result.failures, [],
    `声明不在 JS/map 子集里，不应影响清单比较：${JSON.stringify(result.failures)}`)
  assert.equal(result.code, 0)
})

// ── 声明清单（Task 6）──────────────────────────────────────────────────
//
// 只列两个入口不够：`files: ["lib"]` 会把 `lib/types/**` 下的每个 `.d.ts`
// 一起发布出去。忘了 `git add` 的其它模块声明、「换了产物布局」留下的幽灵
// 文件、以及 `pnpm build:types` 根本没跑，都必须各自失败。

test('声明入口存在性是一条独立断言', () => {
  const root = makeFixture()
  rmSync(join(root, 'lib', 'types', 'client', 'index.d.ts'))
  const result = verifyRelease({ root, log: quiet })
  assert.equal(result.code, 1)
  assert.ok(result.failures.includes('lib/types/client/index.d.ts 存在'),
    `声明入口缺失必须单独报失败：${JSON.stringify(result.failures)}`)
})

test('声明入口未被跟踪时逐文件失败', () => {
  const root = makeFixture()
  git(['rm', '--cached', '-q', 'lib/types/index.d.ts'], root)
  const result = verifyRelease({ root, log: quiet })
  assert.equal(result.code, 1)
  assert.ok(result.failures.includes('lib/types 下每个声明产物都被 git 跟踪'),
    `未入库的声明必须单独报失败：${JSON.stringify(result.failures)}`)
})

test('lib/types 下的其它声明忘了入库必须失败', () => {
  // 只断言两个入口时，`lib/types/client/settings.d.ts` 没入库仍然绿。
  const root = makeFixture()
  write(root, 'lib/types/client/settings.d.ts', 'export type S = 1\n')
  const result = verifyRelease({ root, log: quiet })
  assert.equal(result.code, 1)
  assert.ok(result.failures.includes('lib/types 下每个声明产物都被 git 跟踪'),
    `非入口声明未入库也必须失败：${JSON.stringify(result.failures)}`)
})

test('被跟踪的声明在磁盘上缺失必须失败（幽灵产物）', () => {
  const root = makeFixture()
  write(root, 'lib/types/shared/extra.d.ts', 'export type E = 1\n')
  git(['add', 'lib/types/shared/extra.d.ts'], root)
  assert.equal(verifyRelease({ root, log: quiet }).code, 0, '基线夹具必须通过')
  rmSync(join(root, 'lib', 'types', 'shared', 'extra.d.ts'))
  const result = verifyRelease({ root, log: quiet })
  assert.equal(result.code, 1)
  assert.ok(result.failures.includes('被跟踪的声明产物都在磁盘上'),
    `index 里有、磁盘上缺失的声明必须失败：${JSON.stringify(result.failures)}`)
})

test('lib/types 目录缺失时受控失败而不是 ENOENT', () => {
  const root = makeFixture()
  rmSync(join(root, 'lib', 'types'), { recursive: true, force: true })
  let result
  assert.doesNotThrow(() => {
    result = verifyRelease({ root, log: quiet })
  }, 'lib/types 缺失必须变成失败项')
  assert.equal(result.code, 1)
  assert.ok(result.failures.includes('lib/types 声明产物清单可读'),
    `必须报告声明产物清单不可读：${JSON.stringify(result.failures)}`)
  assert.ok(result.failures.includes('lib/types 至少有一个声明产物'))
})
