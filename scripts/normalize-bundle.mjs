/**
 * 构建后把产物里的 pnpm 虚拟 store 路径规范化。
 *
 * ## 为什么需要这一步
 *
 * tsdown/rolldown 会在产物里写源码来源标记：
 *
 * ```
 * //#region node_modules/.pnpm/@deepseek-ai+dsh-util-works_e9bdbcaf…/node_modules/@deepseek-ai/dsh-util-workspace-path/lib/index.js
 * ```
 *
 * 那个 `.pnpm/<虚拟目录>` 的名字由 **pnpm 的 `virtual-store-dir-max-length`** 决定，
 * 而它的默认值按平台分叉：
 *
 * | 平台 | 默认值 | 目录名 |
 * |---|---|---|
 * | Windows | 60 | `@deepseek-ai+dsh-util-works_<hash>` |
 * | Linux / macOS | 120 | `@deepseek-ai+dsh-util-workspace-path@0.2.1-rc.3_<hash>` |
 *
 * 于是**同一份源码在两个平台上产出不同的 `lib/client.js`**，而 `lib/` 是入库的、
 * CI 又要求重建结果与入库内容逐字节一致（`Assert committed bundles match src`），
 * 所以那条断言从仓库第一个提交起就一直在失败——11 次运行、0 次通过。
 *
 * ## 为什么不在源头修
 *
 * 在 `.npmrc` 里固定 `virtual-store-dir-max-length=60` 是更「上游」的做法，但实测
 * CI 侧不生效（目录名仍是完整形式）。而这个脚本作用于**构建产物本身**，与 pnpm
 * 版本、平台、安装方式全都无关，是确定性的。
 *
 * ## 两条边界（旧实现的缺陷）
 *
 * 1. **map 必须解析 JSON 后只改 `sources`**。旧实现把整个 `.map` 文件当字符串
 *    做全局替换，`sourcesContent`（内联的源码原文）里同名的路径也会被改掉——
 *    而它正是「committed bundle 与 src 一致」断言的输入，改它等于让断言永远
 *    无法成立。`mappings` / `names` / `sourcesContent` 一律逐字保留。
 * 2. **`lib/client.js` 只改注释**。路径出现在字符串字面量里时它已经属于可执行
 *    代码，替换会改变运行时行为。
 *
 * 绝对路径 `sources` 直接失败：发布出去既泄漏构建机路径，又让产物不可复现。
 * 被替换的只是注释里的来源路径和 map 的 `sources` 字符串，不涉及可执行代码；
 * 替换后的形式 `node_modules/@deepseek-ai/...` 仍然是可读的来源说明。
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

/** 项目根目录（本文件在 `scripts/` 下）。 */
const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 需要按 JSON 解析、只规范化 `sources` 的 sourcemap 产物。 */
export const MAP_TARGET = 'lib/client.js.map'

/** 需要按注释规范化路径的可执行产物。 */
export const BUNDLE_TARGET = 'lib/client.js'

/** 匹配 `node_modules/.pnpm/<任意虚拟目录>/node_modules/`，只保留后半段。 */
export const PNPM_STORE = /node_modules\/\.pnpm\/[^/]+\/node_modules\//g

/** POSIX 绝对路径。 */
const POSIX_ABSOLUTE = /^\//
/** Windows 盘符绝对路径（正反斜杠都算）。 */
const WINDOWS_ABSOLUTE = /^[A-Za-z]:[\\/]/
/** UNC 绝对路径。 */
const UNC_ABSOLUTE = /^[\\/]{2}/
/** `file:` URL。 */
const FILE_URL = /^file:/i

/**
 * 判断本文件是否作为入口被执行（`pnpm build` / `node scripts/normalize-bundle.mjs`）。
 *
 * `import.meta.main` 只在较新的 Node 上存在，而 `engines.node` 允许
 * `^22.19.0 || >=24.0.0`：在 22.19 与 24.0 上它恒为 `undefined`，脚本会
 * 「什么都不做然后 exit 0」——构建产物于是**未被规范化**，跨平台断言仍然
 * 失败在别处。因此必须有 `process.argv[1]` 回退。
 * @param {object} [meta] - 形如 `import.meta` 的对象（测试可注入）。
 * @param {string[]} [argv] - 形如 `process.argv` 的数组（测试可注入）。
 * @returns {boolean} 是否直接运行。
 */
export function isMain(meta = import.meta, argv = process.argv) {
  if (typeof meta.main === 'boolean') return meta.main
  const entry = argv[1]
  if (entry === undefined) return false
  return resolve(entry) === resolve(fileURLToPath(import.meta.url))
}

/**
 * 一个 sourcemap 来源是否是绝对路径。
 * @param {string} source - `sources` 里的一项。
 * @returns {boolean} 绝对（含 `file:` URL）时为真。
 */
export function isAbsoluteSource(source) {
  return POSIX_ABSOLUTE.test(source)
    || WINDOWS_ABSOLUTE.test(source)
    || UNC_ABSOLUTE.test(source)
    || FILE_URL.test(source)
}

/**
 * 规范化 map 的 `sources` 数组。
 *
 * 只处理这一份数组：`sourcesContent` / `mappings` / `names` 由调用方原样保留。
 * @param {unknown[]} sources - map 的 `sources`。
 * @param {{ file?: string }} [options] - `file` 仅用于错误信息。
 * @returns {string[]} 规范化后的来源。
 */
export function normalizeSources(sources, options = {}) {
  const label = options.file ?? 'sourcemap'
  return sources.map((source, index) => {
    if (typeof source !== 'string') {
      throw new Error(`${label} 的 sources[${index}] 不是字符串：${typeof source}`)
    }
    if (isAbsoluteSource(source)) {
      throw new Error(`${label} 的 sources[${index}] 是绝对路径（破坏可复现构建且泄漏构建机路径）：${source}`)
    }
    return source.replace(PNPM_STORE, 'node_modules/')
  })
}

/**
 * 解析 sourcemap 并只规范化 `sources`。
 *
 * 没有任何 pnpm 路径时返回**原始文本**，避免无意义的重排（map 是单行 JSON，
 * 重排虽等价但会让「无需规范化」的构建产生 diff）。
 * @param {string} text - map 文件原文。
 * @param {{ file?: string }} [options] - `file` 仅用于错误信息。
 * @returns {string} 规范化后的 map 文本。
 */
export function normalizeSourceMap(text, options = {}) {
  const label = options.file ?? 'sourcemap'
  let map
  try {
    map = JSON.parse(text)
  } catch (error) {
    throw new Error(`${label} 解析失败：${error.message}`)
  }
  if (map === null || typeof map !== 'object' || Array.isArray(map)) {
    throw new Error(`${label} 不是 JSON 对象`)
  }
  if (!Array.isArray(map.sources)) {
    throw new Error(`${label} 的 sources 不是数组：${typeof map.sources}`)
  }

  const next = normalizeSources(map.sources, options)
  if (next.every((source, index) => source === map.sources[index])) return text
  map.sources = next
  // 只重写 `sources`：其余字段由 JSON.parse/stringify 逐值保留。
  return JSON.stringify(map)
}

/**
 * 只规范化 JS 文本**注释**里的 pnpm 虚拟 store 路径。
 *
 * 必须做词法级扫描而不是全局 replace：字符串字面量（尤其是模板字符串）里的
 * 同名路径属于可执行代码，替换会改变运行时行为。
 *
 * ## 为什么用 TypeScript 解析器而不是手写词法器
 *
 * 旧实现（以及任何「遇到引号就开始字符串」的手写词法器）无法区分**正则字面量
 * 与除号**：`const re = /'/;` 里的 `'` 会被当作字符串起点，随后那个字符串里
 * 的 `//` 又会被当作行注释——最坏结果不是「少规范化一条注释」，而是**改坏
 * 可执行字符串**。转义引号、字符类里的斜杠、嵌套模板都会扩大这个错误窗口。
 *
 * 这里用已安装的 TypeScript 解析器收集**真实注释范围**：正则/字符串/模板
 * 内部的 `//` 永远不会出现在范围里，因此替换不可能碰到可执行代码。解析失败
 * （语法不完整的输入）时原样返回——「只允许注释变化」，失败必须关闭。
 * @param {string} source - `lib/client.js` 原文。
 * @returns {string} 只改动注释后的文本。
 */
export function normalizeComments(source) {
  let ranges
  try {
    ranges = collectCommentRanges(source)
  } catch {
    // 解析失败时原样返回：规范化可以少做一次，但绝不允许改坏可执行代码。
    return source
  }

  let result = ''
  let copied = 0
  for (const range of ranges) {
    result += source.slice(copied, range.pos)
    result += source.slice(range.pos, range.end).replace(PNPM_STORE, 'node_modules/')
    copied = range.end
  }
  return result + source.slice(copied)
}

/**
 * 收集源码里**真实注释**的范围（升序、去重）。
 *
 * 遍历完整语法树（含 token，`getChildren` 会返回它们）并取每个节点的前导/尾随
 * 注释：注释在词法上属于**下一个** token 的前导 trivia，因此中缀位置的注释
 * （函数实参中间的块注释）也能被覆盖；文件末尾的注释单独从 `source.length` 补一次。
 * @param {string} source - 原文。
 * @returns {{ pos: number, end: number }[]} 注释范围。
 */
function collectCommentRanges(source) {
  const file = ts.createSourceFile(
    'client.js', source, ts.ScriptTarget.Latest,
    // 需要 parent 信息，`getChildren` 才能区分 token 与节点。
    true, ts.ScriptKind.JS,
  )
  /** 用 `pos:end` 去重：同一个注释可能既是前一个节点的尾随、又是后一个节点的前导。 */
  const seen = new Map()

  /**
   * 记录一批注释范围。
   * @param {readonly { pos: number, end: number }[] | undefined} comments - 范围。
   */
  const add = (comments) => {
    for (const comment of comments ?? []) seen.set(`${comment.pos}:${comment.end}`, comment)
  }

  /**
   * 深度遍历（含 token）。
   * @param {import('typescript').Node} node - 当前节点。
   */
  const visit = (node) => {
    add(ts.getLeadingCommentRanges(source, node.getFullStart()))
    add(ts.getTrailingCommentRanges(source, node.getEnd()))
    for (const child of node.getChildren(file)) visit(child)
  }
  visit(file)
  // 文件末尾（最后一个 token 之后）的注释不属于任何节点。
  add(ts.getLeadingCommentRanges(source, source.length))
  add(ts.getTrailingCommentRanges(source, source.length))

  return [...seen.values()].sort((left, right) => left.pos - right.pos)
}

/**
 * 规范化构建产物。
 * @param {{ root?: string }} [options] - `root` 允许测试指向受控夹具。
 * @returns {{ changed: string[], notes: string[] }} 改动过的文件与诊断。
 */
export function normalizeBundle(options = {}) {
  const root = options.root ?? PROJECT_ROOT
  const changed = []
  const notes = []

  /** 逐文件处理；不存在时静默跳过（Host 半边不含这类路径）。 */
  const normalize = (relative, normalizeText, { json }) => {
    const file = resolve(root, relative)
    if (!existsSync(file)) {
      notes.push(`${relative} 不存在，跳过`)
      return
    }
    let before
    try {
      before = readFileSync(file, 'utf8')
    } catch (error) {
      throw new Error(`${relative} 读取失败：${error.message}`)
    }
    const after = normalizeText(before)
    if (after === before) return
    try {
      // JSON 产物写回前再确认一次：无法解析的文本绝不能落盘。
      if (json) JSON.parse(after)
      writeFileSync(file, after)
    } catch (error) {
      throw new Error(`${relative} 写回失败：${error.message}`)
    }
    changed.push(relative)
  }

  normalize(MAP_TARGET, text => normalizeSourceMap(text, { file: MAP_TARGET }), { json: true })
  normalize(BUNDLE_TARGET, normalizeComments, { json: false })

  return { changed, notes }
}

if (isMain()) {
  const { changed, notes } = normalizeBundle()
  for (const note of notes) console.log(`  跳过：${note}`)
  for (const file of changed) console.log(`✔ 规范化 pnpm 虚拟 store 路径：${file}`)
  if (changed.length === 0) console.log('✔ 产物里没有 pnpm 虚拟 store 路径，无需规范化')
}
