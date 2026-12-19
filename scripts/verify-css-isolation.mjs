/**
 * 跨插件 CSS Modules 类名隔离检查。
 *
 * ## 为什么需要这个
 *
 * CSS Modules 的哈希只由传给 lightningcss 的 `filename` 派生。两个插件若都有
 * `src/client/settings-card.module.css`，在各自仓库根目录下 `relative(cwd, abs)`
 * 得到的是同一个字符串，于是哈希相同、类名相同。
 *
 * 两个插件都装着时，两张样式表**同时生效**（注入用的 `tagId` 带包名，只是让它们
 * 不互相覆盖，不负责选择器隔离）。于是 `A` 的规则会命中 `B` 的元素。
 *
 * 实测过一次真实事故：`dsh-auto-expand` 与 `dsh-project-groups` 撞了 10 个类名，
 * 其中 DPG 的 `.section > :first-child { margin-top: -12px }` 落到 auto-expand 的
 * `<h3>` 上，把分组标题从 `section` 顶部 16px 处拽到 4px —— 12px 凭空消失。
 * 只有两个插件同时启用时才会出现，因此极难归因。
 *
 * ## 判据
 *
 * 直接比对本仓库产物与同级其它插件产物的**类名集合**，交集必须为空。
 * 这个判据不依赖任何内部实现细节：只要隔离成立，交集就是空的。
 *
 * ## 反假绿
 *
 * 一个同级插件都没有时报告 SKIP 而不是 PASS —— 缺少对照物时"通过"是假象。
 * 仅仅 SKIP 还不够：**`compared === 0` 必须以非零退出**，否则这个门禁在
 * 只有自己一个 checkout 的 worktree 里永远绿，却什么都没验证。
 * 同类失效方式还有不受控 I/O：sibling 的 `package.json` / 产物不可读时旧实现
 * 直接 `continue`，`compared` 依旧是 0，门禁照样通过。读取失败必须变成带原因的
 * SKIP 项（而不是 ENOENT/EISDIR 堆栈），并且全部 skip 同样是非零的
 * inconclusive。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 本仓库根目录（脚本在 `scripts/` 下）。 */
export const SELF_ROOT = resolve(import.meta.dirname, '..')

/**
 * 判断本文件是否作为入口被执行（`pnpm verify:css-isolation`）。
 *
 * `import.meta.main` 只在较新的 Node 上存在，而 `engines.node` 允许
 * `^22.19.0 || >=24.0.0`：在 22.19 与 24.0 上它恒为 `undefined`，脚本会
 * 「什么都不做然后 exit 0」——隔离门禁于是假绿。因此必须有 `process.argv[1]`
 * 回退，而不是把 engines 抬到只有新版才有的特性上。
 * @returns {boolean} 是否直接运行。
 */
function isMain() {
  if (typeof import.meta.main === 'boolean') return import.meta.main
  const entry = process.argv[1]
  if (entry === undefined) return false
  return resolve(entry) === resolve(fileURLToPath(import.meta.url))
}

/** 同级目录里不当作插件的条目。 */
const IGNORED_ENTRIES = new Set(['node_modules', 'temp', 'backups'])

/**
 * 从构建产物里取出所有 CSS Module 类名。
 *
 * 产物把编译后的 CSS 存成 JS 字符串常量（旧预设的 `const css = "..."` 或
 * rc.4 元数据的 `text: () => "..."`），类名形如 `[hash]_[local]`：
 * hash 是 6~8 位（大小写字母、数字、`-`、`_`），local 以字母开头。
 * 只在 CSS 文本里扫，不扫整个 bundle —— 后者会把普通标识符也匹配进来。
 * @param {string} file - `lib/client.js` 的路径。
 * @returns {Set<string>} 类名集合。
 */
export function classNamesOf(file) {
  const source = readFileSync(file, 'utf8')
  const names = new Set()
  // 产物里每个样式表是一个 JS 字符串字面量，变量名带 rolldown 的去重后缀：
  // `const css = "…"`、`const css$4 = "…"`、`const css$12 = "…"`。
  //
  // 第一版只匹配 `const css = `，于是每个包只看到第一个样式表 —— 本项目有 5 个、
  // auto-expand 有 7 个，却各自只读到一个。漏掉的那几个样式表里的撞名不会被发现，
  // 检查会假绿。这里的正则必须吃掉可选后缀。
  for (const literal of source.matchAll(/const css(\$\d+)? = ("(?:[^"\\]|\\.)*")/g)) {
    let text
    try {
      text = JSON.parse(literal[2])
    } catch {
      continue
    }
    for (const m of text.matchAll(/\.([A-Za-z0-9_-]{6,8})_([A-Za-z][A-Za-z0-9]*)/g)) {
      names.add(`${m[1]}_${m[2]}`)
    }
  }
  // rc.4：CSS 只在模块注册的 meta.stylesheets 里，由 renderer 安装。
  // 不执行产物，直接从 `text: () => "<css>"` 的字符串字面量取样式文本；
  // 本插件把资源全部内联成 data URL，因此这里始终是单个字符串字面量。
  for (const literal of source.matchAll(/text:\s*\(\)\s*=>\s*("(?:[^"\\]|\\.)*")/g)) {
    let text
    try {
      text = JSON.parse(literal[1])
    } catch {
      continue
    }
    for (const m of text.matchAll(/\.([A-Za-z0-9_-]{6,8})_([A-Za-z][A-Za-z0-9]*)/g)) {
      names.add(`${m[1]}_${m[2]}`)
    }
  }
  return names
}

/**
 * 找出同级目录里其它已构建的插件。
 *
 * 所有 I/O 失败都收进 `skipped` 并带原因：受控诊断，不得抛堆栈。
 * @param {string} parent - 同级目录。
 * @param {string} selfRoot - 本仓库根目录（跳过自己）。
 * @returns {{ plugins: { name: string, file: string, dir: string }[], skipped: { path: string, reason: string }[] }} 结果。
 */
export function siblingPlugins(parent, selfRoot) {
  const plugins = []
  const skipped = []
  let entries
  try {
    entries = readdirSync(parent)
  } catch (error) {
    return { plugins, skipped, error }
  }
  for (const name of entries) {
    if (IGNORED_ENTRIES.has(name) || name.startsWith('.')) continue
    const dir = join(parent, name)
    let stats
    try {
      stats = statSync(dir)
    } catch (error) {
      skipped.push({ path: dir, reason: `无法读取目录：${error.message}` })
      continue
    }
    if (!stats.isDirectory()) continue
    if (resolve(dir) === resolve(selfRoot)) continue
    // 只认真正的插件包：必须有 package.json 且声明了 client 导出。
    // 顺序很重要：先确认「这是一个 dsh 插件」，再确认它是否已构建 ——
    // 未构建的插件旧实现直接 `continue`，于是 compared 静默保持 0，
    // 门禁看起来「没有对照物」而不是「对照物没构建」。
    const pkgFile = join(dir, 'package.json')
    const file = join(dir, 'lib', 'client.js')
    const built = existsSync(file)
    if (!existsSync(pkgFile)) {
      // 无关目录（同级目录里通常还有一堆别的项目）不记录，避免噪音；
      // 只有「已经有 lib/client.js 却读不到清单」才值得诊断。
      if (built) skipped.push({ path: dir, reason: '缺少 package.json，无法确认是插件包' })
      continue
    }
    let pkg
    try {
      pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
    } catch (error) {
      skipped.push({ path: dir, reason: `无法读取 package.json：${error.message}` })
      continue
    }
    if (typeof pkg.name !== 'string' || !pkg.name.startsWith('dsh-')) continue
    if (!built) {
      skipped.push({ path: dir, reason: `未构建（缺少 lib/client.js）：${pkg.name}` })
      continue
    }
    plugins.push({ name: pkg.name, file, dir })
  }
  return { plugins, skipped }
}

/**
 * 运行隔离检查。
 * @param {{ selfRoot?: string, parent?: string, log?: (message?: unknown) => void }} [options] - 测试可指向受控夹具。
 * @returns {{ code: number, failures: string[], compared: number, skipped: { path: string, reason: string }[], selfName: string | null, selfClasses: number | null }} 结果。
 */
export function verifyCssIsolation(options = {}) {
  const selfRoot = resolve(options.selfRoot ?? SELF_ROOT)
  const parent = resolve(options.parent ?? dirname(selfRoot))
  const log = options.log ?? console.log
  /** @type {string[]} */
  const failures = []
  /** @type {{ path: string, reason: string }[]} */
  const skipped = []
  let compared = 0

  /**
   * 记录一条断言。
   * @param {string} label - 断言名。
   * @param {boolean} ok - 是否通过。
   * @param {string} [detail] - 补充说明。
   */
  const check = (label, ok, detail) => {
    log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail === undefined ? '' : ` — ${detail}`}`)
    if (!ok) failures.push(label)
  }

  // ── 本插件产物 ────────────────────────────────────────────────────────
  const selfPkgFile = join(selfRoot, 'package.json')
  let selfName
  try {
    selfName = JSON.parse(readFileSync(selfPkgFile, 'utf8')).name
  } catch (error) {
    log(`无法读取 ${selfPkgFile}：${error.message}`)
    return {
      code: 2,
      failures: [...failures, `无法读取 ${selfPkgFile}`],
      compared,
      skipped,
      selfName: null,
      selfClasses: null,
    }
  }

  const selfFile = join(selfRoot, 'lib', 'client.js')
  if (!existsSync(selfFile)) {
    log(`未找到构建产物：${selfFile}`)
    log('先跑 pnpm build 再来。')
    return {
      code: 2,
      failures: [...failures, `未找到构建产物：${selfFile}`],
      compared,
      skipped,
      selfName,
      selfClasses: null,
    }
  }

  let selfClasses
  try {
    selfClasses = classNamesOf(selfFile)
  } catch (error) {
    log(`无法读取构建产物 ${selfFile}：${error.message}`)
    return {
      code: 2,
      failures: [...failures, `无法读取构建产物 ${selfFile}`],
      compared,
      skipped,
      selfName,
      selfClasses: null,
    }
  }

  log(`${selfName}：${selfClasses.size} 个 CSS Module 类名`)
  check('本插件产物里取到了类名', selfClasses.size > 0, String(selfClasses.size))

  // ── 同级插件 ──────────────────────────────────────────────────────────
  const siblings = siblingPlugins(parent, selfRoot)
  if (siblings.error !== undefined) {
    log(`无法列出同级目录 ${parent}：${siblings.error.message}`)
    failures.push(`无法列出同级目录：${parent}`)
    return { code: 1, failures, compared, skipped, selfName, selfClasses: selfClasses.size }
  }
  for (const item of siblings.skipped) {
    skipped.push(item)
    log(`SKIP  ${item.path} — ${item.reason}`)
  }
  if (siblings.plugins.length === 0) {
    log('')
    log('SKIP  同级目录没有其它已构建的 dsh 插件 —— 缺少对照物，隔离性未验证')
  }

  for (const sibling of siblings.plugins) {
    let other
    try {
      other = classNamesOf(sibling.file)
    } catch (error) {
      const reason = `无法读取产物：${error.message}`
      skipped.push({ path: sibling.dir, reason })
      log(`SKIP  ${sibling.name} — ${reason}`)
      continue
    }
    if (other.size === 0) {
      skipped.push({ path: sibling.dir, reason: '产物里没有 CSS Module 类名' })
      log(`SKIP  ${sibling.name} 的产物里没有 CSS Module 类名`)
      continue
    }
    compared += 1
    const shared = [...selfClasses].filter(name => other.has(name)).sort()
    log('')
    log(`${sibling.name}：${other.size} 个 CSS Module 类名`)
    check(
      `与 ${sibling.name} 的类名无交集`,
      shared.length === 0,
      shared.length === 0 ? '交集为空' : `${shared.length} 个撞名：${shared.slice(0, 12).join(', ')}${shared.length > 12 ? ' …' : ''}`,
    )
    if (shared.length > 0) {
      log('')
      log('  撞名意味着两个插件的样式会互相作用。修法：给哈希输入加包名，')
      log('  让 tsdown.config.ts 里传 filename: `${PACKAGE_NAME}/${identity}`。')
    }
  }

  // compared = 0 是 inconclusive：没有对照物时"通过"是假象。
  if (compared === 0) {
    log('')
    log('INCONCLUSIVE  没有实际比较任何同级插件产物（compared=0）—— 隔离性未验证')
    failures.push('没有实际比较任何同级插件产物（compared=0）')
  }

  log('')
  log(failures.length === 0 ? 'ALL CHECKS PASSED' : `${failures.length} CHECK(S) FAILED`)
  return { code: failures.length === 0 ? 0 : 1, failures, compared, skipped, selfName, selfClasses: selfClasses.size }
}

if (isMain()) {
  process.exit(verifyCssIsolation().code)
}
