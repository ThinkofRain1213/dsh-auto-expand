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
 *  3. Host 产物没有把 `@deepseek-ai/schemastery` 打包进去（会把 1.7 kB
 *     涨成 35 kB，并制造第二个 schema 实例）。
 *  4. 客户端产物把平台模块全部 external（否则两份 React / 两份 slot 注册表）。
 *     双向断言：源码里 value 导入的平台模块必须在产物里出现 `require()`（正向），
 *     产物里不认识的 external 与平台实现符号必须失败（反向）。
 *  5. 浏览器里没有 Node 内置模块。判定用 `node:module` 的 `builtinModules`，
 *     因此 `require("fs")`、`require("fs/promises")` 与 `require("node:fs")`
 *     三种写法都会被抓到（旧实现只认带 `node:` 前缀的一种）。
 *
 * 缺少产物（`lib/index.js` / `lib/client.js`）只是一条失败项，不是 ENOENT
 * 堆栈：检查必须把**所有**问题聚合打印完再退出。
 *
 * 用法：`pnpm pack:check`（会先 build）
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { dirname, join, relative, sep } from 'node:path'
import { PROJECT_ROOT } from './upstream-io.mjs'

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

/** Host 产物的体积上限（超过说明有依赖被打包）。 */
const HOST_BUNDLE_LIMIT = 8 * 1024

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
 * 把 exports target 的通配模式转成正则（`*` 匹配任意字符，含 `/`）。
 * @param {string} pattern - 已去掉 `./` 前缀的模式。
 * @returns {RegExp} 锚定正则。
 */
function globToRegExp(pattern) {
  const escaped = pattern
    .split('*')
    .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return new RegExp(`^${escaped}$`)
}

/**
 * 递归校验一个 exports target 是否落在发布包里。
 * @param {string} subpath - 出错的 subpath（嵌套条件时用 `#条件` 标注层级）。
 * @param {unknown} target - 字符串、条件对象、嵌套条件或数组 fallback。
 * @param {Set<string>} packed - 发布包内文件集合。
 * @param {string[]} failures - 失败项收集器。
 */
function validateTarget(subpath, target, packed, failures) {
  if (typeof target === 'string') {
    const bare = target.replace(/^\.\//, '')
    if (target.includes('*')) {
      const regex = globToRegExp(bare)
      if (![...packed].some(path => regex.test(path))) {
        failures.push(`exports["${subpath}"] 的 target ${target} 匹配不到发布包里的任何文件`)
      }
      return
    }
    if (!packed.has(bare)) {
      failures.push(`exports["${subpath}"] 的 target ${target} 不在发布包里`)
    }
    return
  }
  if (target === null) {
    failures.push(`exports["${subpath}"] 的 target 是 null —— 无法确认发布包里存在对应文件`)
    return
  }
  if (Array.isArray(target)) {
    for (const item of target) validateTarget(subpath, item, packed, failures)
    return
  }
  if (typeof target === 'object') {
    for (const [condition, nested] of Object.entries(target)) {
      validateTarget(`${subpath}#${condition}`, nested, packed, failures)
    }
    return
  }
  failures.push(`exports["${subpath}"] 的 target 类型不受支持：${typeof target}（${String(target)}）`)
}

/**
 * 递归列出目录下的 TypeScript 源文件。
 * @param {string} directory - 起始目录。
 * @param {string[]} out - 收集结果的集合。
 * @returns {string[]} 源文件绝对路径。
 */
function sourceFiles(directory, out = []) {
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const absolute = join(directory, entry.name)
    if (entry.isDirectory()) {
      sourceFiles(absolute, out)
      continue
    }
    if (entry.isFile() && /\.(?:ts|tsx|mts|cts)$/.test(entry.name)) out.push(absolute)
  }
  return out
}

/**
 * 收集源码里以 **value** 形式导入的模块标识（`import type` 不算）。
 *
 * 这些是构建后必须保持 external 的候选：若 bundler 把它们内联，
 * 产物里就不会出现对应的 `require()`。
 * @param {string} root - 项目根。
 * @param {string[]} failures - 失败项收集器（不可读的源码聚合为失败项）。
 * @returns {Set<string>} 模块标识集合。
 */
function valueImportsOf(root, failures) {
  const specifiers = new Set()
  const patterns = [
    // `import … from 'x'` / `export … from 'x'`（排除语句级 `import type`）。
    /^\s*(?:import|export)\s+(?!type\b)[\s\S]*?\bfrom\s*['"]([^'"]+)['"]/gm,
    // 副作用导入：`import 'x'`。
    /^\s*import\s*['"]([^'"]+)['"]/gm,
    // 动态导入与 require。
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]
  for (const file of sourceFiles(join(root, 'src', 'client'))) {
    let source
    try {
      source = withoutComments(readFileSync(file, 'utf8'))
    } catch (error) {
      failures.push(`无法读取客户端源码 ${toPosix(relative(root, file))}：${error.message}`)
      continue
    }
    for (const pattern of patterns) {
      for (const match of source.matchAll(pattern)) specifiers.add(match[1])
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
 * 判定一个模块标识是否是 Node 内置模块（含 `node:` 前缀与子路径）。
 * @param {string} specifier - 模块标识。
 * @returns {boolean} 是否内置。
 */
function isBuiltin(specifier) {
  const bare = specifier.replace(/^node:/, '')
  return builtinModules.includes(bare)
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

  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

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
    validateTarget(subpath, target, packed, failures)
  }

  // ── 3. Host 产物 ──────────────────────────────────────────────────────
  const hostPath = join(root, 'lib', 'index.js')
  if (!existsSync(hostPath)) {
    failures.push('缺少 Host 产物 lib/index.js，无法检查 @deepseek-ai/schemastery 是否被打包')
  } else {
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
  }

  // ── 4. 客户端产物 ─────────────────────────────────────────────────────
  const clientPath = join(root, 'lib', 'client.js')
  if (!existsSync(clientPath)) {
    failures.push('缺少客户端产物 lib/client.js，无法检查平台模块是否被内联')
  } else {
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
  }

  return { failures, notes, packed }
}

if (import.meta.main) {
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
