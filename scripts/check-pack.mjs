/**
 * 发布产物自检。
 *
 * `pnpm verify` 检查的是源码与构建；这里检查**用户实际拿到的东西**。
 * 不调用 `npm pack`：那需要一个跨平台的子进程调用（Windows 上只能走
 * `shell: true`），而本仓库的 `files` 规则足够简单，直接按规则收集更快、
 * 更可控，也不受 `.gitignore` 之外的隐式行为影响。
 *
 * 五项检查：
 *  1. `files` 声明的路径全部真实存在（写错目录名时本地看不出来）。
 *  2. `exports` 的每个 string target 都落在 `files` 的覆盖范围内 —— 这是最容易
 *     漏的一类发布事故：本地一切正常，用户 import 时 404。target 可能是字符串、
 *     条件对象、嵌套条件或数组 fallback，必须**递归**校验；`null` 与其它形状
 *     受控失败而不是抛 `Object.entries(null)`。
 *
 *     **通配 subpath 必须做捕获 → 替换**，不能只看 target 的通配是否匹配到
 *     任意打包文件：`"./src/*": "./lib/*"` 里 target `./lib/*` 当然能匹配到
 *     `lib/index.js`，但真实请求 `./src/index.ts` 会被替换成 `lib/index.ts`，
 *     而那个文件并不存在。判据因此是「把 subpath 捕获到的部分替换进 target 的
 *     每个 `*`，替换结果必须在打包文件里」。
 *  3. Host 产物没有把 `@deepseek-ai/schemastery` 打包进去（会把约 8.5 kB
 *     涨成 35 kB 以上，并制造第二个 schema 实例）。
 *  4. 客户端产物把平台模块全部 external（否则两份 React / 两份 slot 注册表）。
 *     双向断言：源码里 value 导入的平台模块必须在产物里出现 `require()`（正向），
 *     产物里不认识的 external 与平台实现符号必须失败（反向）。内联的
 *     `import { type X }` 说明符会被擦除，不算 value 导入。
 *  5. 浏览器里没有 Node 内置模块。判定来自 `node:module` 的 `builtinModules`，
 *     并同时接受「裸名」与「只在 `node:` 前缀下存在」的模块（Node 26 的
 *     `test` / `sqlite` / `sea` / `ffi` 在清单里就是带前缀的）：`require("fs")`、
 *     `require("fs/promises")`、`require("node:fs")`、`require("node:test")`
 *     都会被抓到（旧实现只认带 `node:` 前缀的一种）。
 *
 * 缺少产物（`lib/index.js` / `lib/client.js`）、根 `package.json` 不可读、
 * 源码目录不可读都只是失败项，不是 ENOENT 堆栈：检查必须把**所有**问题聚合
 * 打印完再退出。
 *
 * 用法：`pnpm pack:check`（会先 build）
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PROJECT_ROOT } from './upstream-io.mjs'

/**
 * 判断本文件是否作为入口被执行（`pnpm pack:check` / `node scripts/check-pack.mjs`）。
 *
 * `import.meta.main` 只在较新的 Node 上存在，而 `engines.node` 允许
 * `^22.19.0 || >=24.0.0`：在 22.19 与 24.0 上它恒为 `undefined`，脚本会
 * 「什么都不做然后 exit 0」——门禁于是假绿。因此必须有 `process.argv[1]` 回退，
 * 而不是把 engines 抬到只有新版才有的特性上。
 * @returns {boolean} 是否直接运行。
 */
function isMain() {
  if (typeof import.meta.main === 'boolean') return import.meta.main
  const entry = process.argv[1]
  if (entry === undefined) return false
  return resolve(entry) === resolve(fileURLToPath(import.meta.url))
}

/** 打包后必须存在的文件。 */
export const REQUIRED = [
  'package.json',
  'cordis.patch.yml',
  'icon.svg',
  'README.md',
  'lib/index.js',
  'lib/client.js',
  'src/index.ts',
  'src/client/index.ts',
  // `exports` 里的 `"./src/*"` 与各克隆组件的类型引用都落在 src 下。
  'src/client/contract/client-services.d.ts',
  'src/client/contract/slot-declarations.ts',
  'locale/zh.json',
  'locale/en.json',
]

/**
 * Host 产物的体积上限（超过说明有依赖被打包）。
 *
 * 合并后的 Host 除设置 schema 外还包含三维收起与高度三档的共享枚举；
 * 未压缩的合法产物约 8.5 kB。16 kB 仍远小于内联 schemastery 的 35 kB 以上，
 * 同时避免把正常的功能增量误判成依赖被打包。
 */
const HOST_BUNDLE_LIMIT = 16 * 1024

/**
 * 必须保持 external 的平台模块（与 `tsdown.config.ts` 的 `PLATFORM_MODULES`
 * 逐字一致，由 `tests/contract-consistency.spec.mjs` 守住）。
 *
 * 这些模块由 shell 提供：打包副本会制造第二份 React / 第二个 slot 注册表，
 * 而 Symbol 身份与 `instanceof` 都按实例判断。
 */
export const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-runtime/client',
]

/**
 * 平台实现的关键符号。它们只应存在于平台模块自己的产物里；出现在本插件产物
 * 里说明该模块被**内联**而不是 external —— 例如 `@deepseek-ai/dsh-client-ui-slots`
 * 的 `SlotCore` 类。`SlotCore` 在注释里出现是正常的（源码注释引用它），所以
 * 断言前会先剥掉注释。
 */
export const PLATFORM_IMPLEMENTATION_MARKERS = [
  { module: '@deepseek-ai/dsh-client-ui-slots', marker: 'SlotCore' },
]

/** 客户端产物里**不允许**出现的模块标识（平台模块必须 external）。 */
export const CLIENT_FORBIDDEN_MARKERS = ['react.development', 'react.production', 'scheduler.development']

/**
 * 剥掉块注释与行注释，只留可执行代码。
 *
 * 必须保留字符串字面量里的内容：产物把编译后的 CSS 存成 JS 字符串，
 * 直接删 `//` 之后的内容会把样式表切坏（也就漏掉类名/实现符号）。
 * @param {string} source - 源码文本。
 * @returns {string} 去注释后的文本。
 */
function withoutComments(source) {
  let result = ''
  let index = 0
  while (index < source.length) {
    const char = source[index]
    const next = source[index + 1]
    if (char === '/' && next === '/') {
      while (index < source.length && source[index] !== '\n') index += 1
      continue
    }
    if (char === '/' && next === '*') {
      index += 2
      while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) index += 1
      index += 2
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      const quote = char
      result += char
      index += 1
      while (index < source.length) {
        const current = source[index]
        result += current
        index += 1
        if (current === '\\') {
          if (index < source.length) {
            result += source[index]
            index += 1
          }
          continue
        }
        if (current === quote) break
      }
      continue
    }
    result += char
    index += 1
  }
  return result
}

/**
 * 把 `files` 里的一个条目展开成实际文件列表。
 * @param {string} root - 项目根。
 * @param {string} pattern - `files` 里的一个条目（目录、单文件或 `dir/*.ext`）。
 * @param {Set<string>} out - 收集结果的集合（相对项目根、用 `/` 分隔）。
 * @param {string[]} failures - 失败项收集器。
 */
function collect(root, pattern, out, failures) {
  const absolute = join(root, pattern)
  if (pattern.includes('*')) {
    // 只支持 `dir/*.ext` 这一种形式，本仓库的 locale 条目正好是它。
    const directory = join(root, pattern.slice(0, pattern.lastIndexOf('/')))
    const suffix = pattern.slice(pattern.lastIndexOf('*') + 1)
    let entries
    try {
      entries = readdirSync(directory)
    } catch (error) {
      failures.push(`files 条目无法展开：${pattern}（${error.message}）`)
      return
    }
    for (const entry of entries) {
      if (entry.startsWith('.')) continue
      if (suffix !== '' && !entry.endsWith(suffix)) continue
      out.add(toPosix(relative(root, join(directory, entry))))
    }
    return
  }
  if (!existsSync(absolute)) {
    failures.push(`files 条目不存在：${pattern}`)
    return
  }
  let stats
  try {
    stats = statSync(absolute)
  } catch (error) {
    failures.push(`files 条目无法读取：${pattern}（${error.message}）`)
    return
  }
  if (stats.isDirectory()) {
    walk(root, absolute, out, failures)
    return
  }
  out.add(toPosix(relative(root, absolute)))
}

/**
 * 递归收集目录下的文件，跳过 node_modules 与以 `.` 开头的条目。
 *
 * 读取失败聚合成失败项：检查必须把**所有**问题打印完再退出。
 * @param {string} root - 项目根。
 * @param {string} directory - 起始目录。
 * @param {Set<string>} out - 收集结果的集合。
 * @param {string[]} failures - 失败项收集器。
 */
function walk(root, directory, out, failures) {
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch (error) {
    failures.push(`files 目录无法读取：${toPosix(relative(root, directory))}（${error.message}）`)
    return
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const absolute = join(directory, entry.name)
    if (entry.isDirectory()) walk(root, absolute, out, failures)
    else out.add(toPosix(relative(root, absolute)))
  }
}

/**
 * 把路径分隔符统一成 `/`。
 * @param {string} path - 平台路径。
 * @returns {string} 正斜杠路径。
 */
function toPosix(path) {
  return sep === '/' ? path : path.split(sep).join('/')
}

/**
 * 从 `exports` 的通配 subpath 里取出通配捕获的部分。
 *
 * Node 的 `exports` 通配语义：subpath 里**第一个** `*` 之前的静态前缀与之后的
 * 静态后缀都必须匹配，中间那段就是「捕获」。请求 `./src/index.ts` 命中
 * `./src/*` 时捕获 `index.ts`，随后 target 里的每个 `*` 都用它替换。
 * @param {string} pattern - 带单个 `*` 的 subpath（形如 `./src/*`）。
 * @param {string} requestPath - 带 `./` 前缀的请求路径（形如 `./src/index.ts`）。
 * @returns {string | null} 捕获到的部分；不匹配时返回 `null`。
 */
function captureSubpath(pattern, requestPath) {
  const star = pattern.indexOf('*')
  if (star === -1) return null
  const prefix = pattern.slice(0, star)
  const trailer = pattern.slice(star + 1)
  if (!requestPath.startsWith(prefix) || !requestPath.endsWith(trailer)) return null
  // 前缀与后缀不能重叠（例如 pattern `./a*b` 不能匹配 `./ab` 之外的 `./b`）。
  if (requestPath.length < prefix.length + trailer.length) return null
  return requestPath.slice(prefix.length, requestPath.length - trailer.length)
}

/**
 * 递归校验一个 exports target 是否落在发布包里。
 * @param {string} subpath - 出错的 subpath（嵌套条件时用 `#条件` 标注层级）。
 * @param {string} pattern - 该 subpath 的原始模式（可能含 `*`），递归时保持不变。
 * @param {unknown} target - 字符串、条件对象、嵌套条件或数组 fallback。
 * @param {Set<string>} packed - 发布包内文件集合。
 * @param {string[]} failures - 失败项收集器。
 */
function validateTarget(subpath, pattern, target, packed, failures) {
  if (typeof target === 'string') {
    const bare = target.replace(/^\.\//, '')
    const wildcard = pattern.includes('*')
    if (!wildcard) {
      if (target.includes('*')) {
        failures.push(`exports["${subpath}"] 的 target ${target} 含通配符，但 subpath 没有 "*" 可捕获`)
        return
      }
      if (!packed.has(bare)) {
        failures.push(`exports["${subpath}"] 的 target ${target} 不在发布包里`)
      }
      return
    }
    // 通配 subpath：target 若不是通配串，就是一个固定文件；否则必须做
    // 「捕获 → 替换 → 存在」三连，而不是只问 target 的 glob 能否匹配到东西。
    if (!target.includes('*')) {
      if (!packed.has(bare)) {
        failures.push(`exports["${subpath}"] 的 target ${target} 不在发布包里`)
      }
      return
    }
    const missing = []
    let matched = 0
    for (const path of packed) {
      const captured = captureSubpath(pattern, `./${path}`)
      if (captured === null) continue
      matched += 1
      const replaced = target.split('*').join(captured).replace(/^\.\//, '')
      if (!packed.has(replaced)) missing.push(replaced)
    }
    if (matched === 0) {
      failures.push(`exports["${subpath}"] 的通配 subpath 匹配不到发布包里的任何文件`)
      return
    }
    if (missing.length > 0) {
      const preview = missing.slice(0, 5).join(', ')
      failures.push(`exports["${subpath}"] 的 target ${target} 把 ${missing.length} 个 subpath 映射到`
        + `发布包里不存在的文件：${preview}${missing.length > 5 ? ' …' : ''}`)
    }
    return
  }
  if (target === null) {
    failures.push(`exports["${subpath}"] 的 target 是 null —— 无法确认发布包里存在对应文件`)
    return
  }
  if (Array.isArray(target)) {
    for (const item of target) validateTarget(subpath, pattern, item, packed, failures)
    return
  }
  if (typeof target === 'object') {
    for (const [condition, nested] of Object.entries(target)) {
      validateTarget(`${subpath}#${condition}`, pattern, nested, packed, failures)
    }
    return
  }
  failures.push(`exports["${subpath}"] 的 target 类型不受支持：${typeof target}（${String(target)}）`)
}

/**
 * 递归列出目录下的 TypeScript 源文件。
 * @param {string} root - 项目根（用于把失败项里的路径写成仓库相对路径）。
 * @param {string} directory - 起始目录。
 * @param {string[]} failures - 失败项收集器（不可读的目录聚合为失败项）。
 * @param {string[]} [out] - 收集结果的集合。
 * @returns {string[]} 源文件绝对路径。
 */
function sourceFiles(root, directory, failures, out = []) {
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch (error) {
    // 旧实现静默 `return out`：目录不可读时 value 导入清单为空，
    // 「平台模块必须保持 external」的正向断言就变成了空转。
    failures.push(`无法读取客户端源码目录 ${toPosix(relative(root, directory))}：${error.message}`)
    return out
  }
  for (const entry of entries) {
    const absolute = join(directory, entry.name)
    if (entry.isDirectory()) {
      sourceFiles(root, absolute, failures, out)
      continue
    }
    if (entry.isFile() && /\.(?:ts|tsx|mts|cts)$/.test(entry.name)) out.push(absolute)
  }
  return out
}

/**
 * 判断一个 `import` / `export` 的「子句」是否只包含类型说明符。
 *
 * TypeScript 会擦除内联 `type` 说明符：`import { type A, type B as C } from 'x'`
 * 构建后没有任何 `require('x')`。若把它当成 value 导入，「平台模块必须保持
 * external」的正向断言会误报「被内联」，于是唯一的出路只能是给产物塞一个
 * 假 require —— 那是在为错误的东西改代码。
 * @param {string} clause - `import` / `export` 关键字与 `from` 之间的部分。
 * @returns {boolean} 是否纯类型导入。
 */
function isTypeOnlyClause(clause) {
  const trimmed = clause.trim()
  // `import type { A } from 'x'` / `export type { A } from 'x'`。
  if (/^type\b/.test(trimmed)) return true
  const braces = /^\{([\s\S]*)\}$/.exec(trimmed)
  if (braces === null) return false
  const specifiers = braces[1].split(',').map(specifier => specifier.trim()).filter(Boolean)
  if (specifiers.length === 0) return false
  return specifiers.every(specifier => /^type\s[^,\s]+(?:\s+as\s[^,\s]+)?$/.test(specifier))
}

/**
 * 收集源码里以 **value** 形式导入的模块标识（`import type` 与内联
 * `type` 说明符都不算）。
 *
 * 这些是构建后必须保持 external 的候选：若 bundler 把它们内联，
 * 产物里就不会出现对应的 `require()`。
 * @param {string} root - 项目根。
 * @param {string[]} failures - 失败项收集器（不可读的源码聚合为失败项）。
 * @returns {Set<string>} 模块标识集合。
 */
function valueImportsOf(root, failures) {
  const specifiers = new Set()
  // 子句必须按**形状**匹配：`export const x = …` 这类声明也会以 `export `
  // 开头，若用 `[\s\S]*?from` 偷懒，它会把下一条 `import … from 'x'` 吞进
  // 自己的子句里，于是 `import { type A } from 'ui-slots'` 被误判成 value 导入。
  const named = String.raw`\{[\s\S]*?\}`
  const namespace = String.raw`\*(?:\s+as\s+[\w$]+)?`
  const typeOnly = String.raw`type\s+[^\n;]+`
  const defaultImport = String.raw`[\w$]+(?:\s*,\s*(?:${named}|${namespace}))?`
  const clause = String.raw`(?:${named}|${namespace}|${typeOnly}|${defaultImport})`
  // 副作用导入与动态导入 / require 天然是 value 导入。
  const patterns = [
    {
      pattern: new RegExp(String.raw`^\s*(?:import|export)\s+(${clause})\s*from\s*['"]([^'"]+)['"]`, 'gm'),
      clause: 1,
      specifier: 2,
    },
    { pattern: /^\s*import\s*['"]([^'"]+)['"]/gm, specifier: 1 },
    { pattern: /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g, specifier: 1 },
    { pattern: /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g, specifier: 1 },
  ]
  for (const file of sourceFiles(root, join(root, 'src', 'client'), failures)) {
    let source
    try {
      source = withoutComments(readFileSync(file, 'utf8'))
    } catch (error) {
      failures.push(`无法读取客户端源码 ${toPosix(relative(root, file))}：${error.message}`)
      continue
    }
    for (const { pattern, clause, specifier } of patterns) {
      for (const match of source.matchAll(pattern)) {
        if (clause !== undefined && isTypeOnlyClause(match[clause])) continue
        specifiers.add(match[specifier])
      }
    }
  }
  return specifiers
}

/**
 * 收集产物里所有 `require()` 的模块标识。
 * @param {string} source - 客户端产物（已去注释）。
 * @returns {string[]} 模块标识（保留重复与顺序）。
 */
function requiredSpecifiers(source) {
  return [...source.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)].map(match => match[1])
}

/**
 * Node 内置模块名集合（裸名）。
 *
 * Node 26 的 `builtinModules` 里既有 `fs` 这样的裸名，也有 `node:test`、
 * `node:sqlite`、`node:sea`、`node:ffi` 这种**只带前缀**存在的条目 —— 它们
 * 没有裸名形式。旧实现先剥 `node:` 再用 `includes(bare)` 查，于是
 * `require("node:test")` 认不出来（也不认裸 `test`）。两边都归一化即可。
 */
const BUILTIN_NAMES = new Set(builtinModules.map(name => name.replace(/^node:/, '')))

/**
 * 判定一个模块标识是否是 Node 内置模块（含 `node:` 前缀与子路径）。
 * @param {string} specifier - 模块标识。
 * @returns {boolean} 是否内置。
 */
function isBuiltin(specifier) {
  return BUILTIN_NAMES.has(specifier.replace(/^node:/, ''))
}

/**
 * 运行全部发布产物检查。
 * @param {{ root?: string }} [options] - `root` 允许测试指向受控夹具。
 * @returns {{ failures: string[], notes: string[], packed: Set<string> }} 结果。
 */
export function checkPack(options = {}) {
  const root = options.root ?? PROJECT_ROOT
  const failures = []
  const notes = []

  // 根清单是后面所有检查的输入；不可读时也要作为失败项返回，而不是 ENOENT 堆栈。
  let manifest
  try {
    manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  } catch (error) {
    failures.push(`无法读取根 package.json：${error.message}`)
    return { failures, notes, packed: new Set() }
  }

  // ── 1. files 覆盖集合 ─────────────────────────────────────────────────
  const packed = new Set()
  for (const pattern of manifest.files ?? []) collect(root, pattern, packed, failures)
  // npm 总会带上这几个，无论 files 怎么写。
  for (const implicit of ['package.json', 'README.md', 'LICENSE']) {
    if (existsSync(join(root, implicit))) packed.add(implicit)
  }

  for (const required of REQUIRED) {
    if (!packed.has(required)) failures.push(`缺少必需文件：${required}（不在 files 覆盖范围内）`)
  }

  // ── 2. exports 的可解析性（递归到每个 string target）──────────────────
  for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
    if (subpath === './package.json') continue
    validateTarget(subpath, subpath, target, packed, failures)
  }

  // ── 3. Host 产物 ──────────────────────────────────────────────────────
  const hostPath = join(root, 'lib', 'index.js')
  if (!existsSync(hostPath)) {
    failures.push('缺少 Host 产物 lib/index.js，无法检查 @deepseek-ai/schemastery 是否被打包')
  } else {
    // 存在与可读是两件事：`lib/index.js` 是目录、或被并发清理时，
    // statSync/readFileSync 会抛 EISDIR/ENOENT —— 必须是失败项，不是堆栈。
    try {
      const hostSize = statSync(hostPath).size
      if (hostSize > HOST_BUNDLE_LIMIT) {
        failures.push(`lib/index.js 体积 ${hostSize} B 超过上限 ${HOST_BUNDLE_LIMIT} B，`
          + '可能把 @deepseek-ai/schemastery 或 @deepseek-ai/cordis 打包进来了')
      } else {
        notes.push(`lib/index.js ${hostSize} B`)
      }
      const hostSource = readFileSync(hostPath, 'utf8')
      // `@deepseek-ai/cordis` 在 Host 半边只是类型导入（`import type`），会被擦除，
      // 所以只要求 schemastery 保持 external。
      if (!hostSource.includes('"@deepseek-ai/schemastery"')
        && !hostSource.includes("'@deepseek-ai/schemastery'")) {
        failures.push('lib/index.js 里没有对 @deepseek-ai/schemastery 的 import —— 它可能被打包了')
      }
    } catch (error) {
      failures.push(`无法读取 Host 产物 lib/index.js：${error.message}`)
    }
  }

  // ── 4. 客户端产物 ─────────────────────────────────────────────────────
  const clientPath = join(root, 'lib', 'client.js')
  if (!existsSync(clientPath)) {
    failures.push('缺少客户端产物 lib/client.js，无法检查平台模块是否被内联')
  } else {
    try {
      const clientSource = readFileSync(clientPath, 'utf8')
      // 去注释后再判断：注释里提到 `react.development` / `SlotCore` 是正常的
      // （源码注释解释过为什么必须 external），只有可执行代码里的才是真相。
      const code = withoutComments(clientSource)
      for (const marker of CLIENT_FORBIDDEN_MARKERS) {
        if (code.includes(marker)) failures.push(`lib/client.js 里出现了 ${marker} —— React 被重复打包`)
      }
      if (!clientSource.includes('__ModuleLoader__')) {
        failures.push('lib/client.js 不是 ModuleLoader 闭包格式')
      }

      const required = requiredSpecifiers(code)
      for (const specifier of required) {
        if (isBuiltin(specifier)) {
          failures.push(`lib/client.js 里 require 了 Node 内置模块 "${specifier}" —— 浏览器无法加载`)
        }
      }

      // 反向：产物里的 external 必须在平台模块清单内，否则清单会静默漂移。
      for (const specifier of new Set(required)) {
        if (isBuiltin(specifier) || PLATFORM_MODULES.includes(specifier)) continue
        failures.push(`lib/client.js external 了未声明的模块 "${specifier}" —— 平台模块清单需要更新`)
      }

      // 正向：源码里 value 导入的平台模块必须仍然以 require() 出现。
      for (const specifier of valueImportsOf(root, failures)) {
        if (!PLATFORM_MODULES.includes(specifier)) continue
        if (!required.includes(specifier)) {
          failures.push(`平台模块 "${specifier}" 在源码里是 value 导入，但产物里没有 require("${specifier}") —— 它被内联了`)
        }
      }

      // 反向：平台实现的符号不得出现在产物里（注释已剥掉）。
      for (const { module, marker } of PLATFORM_IMPLEMENTATION_MARKERS) {
        if (code.includes(marker)) {
          failures.push(`lib/client.js 里出现了 ${module} 的实现（${marker}）—— 它被内联而不是 external`)
        }
      }

      notes.push(`lib/client.js ${(statSync(clientPath).size / 1024).toFixed(1)} kB`)
    } catch (error) {
      failures.push(`无法读取客户端产物 lib/client.js：${error.message}`)
    }
  }

  return { failures, notes, packed }
}

if (isMain()) {
  const { failures, notes, packed } = checkPack()
  console.log(`files 覆盖：${packed.size} 个文件`)
  for (const note of notes) console.log(`  ${note}`)

  if (failures.length > 0) {
    console.error('\n❌ 发布产物自检失败：')
    for (const failure of failures) console.error(`   ${failure}`)
    process.exit(1)
  }

  console.log('\n✅ 发布产物自检通过')
}
