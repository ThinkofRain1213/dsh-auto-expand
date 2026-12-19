/**
 * 零依赖 semver 比较与范围判断。
 *
 * 本仓库的 `package.json`、`engines` 与漂移记录都用 semver 范围表达兼容性：
 * `>=0.2.2-rc.1 <0.2.3`、`~4.1.0`、精确版本等。旧实现把版本按 `-` 截断后
 * 只比数字段，导致：
 *
 *  - `0.2.2-rc.0` 被当成满足 `>=0.2.2-rc.1`；
 *  - `~1.2.3` 只比较 major/minor，1.2.0 被误判满足；
 *  - `0.2.3-rc.1` 在 `<0.2.3` 下被当成小于稳定版，把下一个 minor 的预发布
 *    放进了 peer 门禁。
 *
 * 这里实现 semver 2.0.0 的排序与预发布准入规则，并只支持项目实际使用的
 * 比较符（`>=`、`>`、`<=`、`<`、`=`、`~`、`^`、空格分隔的 AND、`||` 的 OR）。
 * 刻意保持零依赖：`pnpm drift` 在没装依赖的环境也要能跑。
 *
 * 预发布准入遵循 npm 语义：**带预发布标识的版本，只有在比较符里存在同一
 * `major.minor.patch` 的预发布下界/上界时才可能满足范围**。否则 `<0.2.3`
 * 会把 `0.2.3-rc.1` 放进来——那不是「更小」，而是另一个未发布版本。
 *
 * Task 5 的发布通道复用 {@link compareVersions} 判断「严格更新」。
 */

/**
 * 完整 semver 版本（build metadata 不参与比较）。
 * @typedef {object} ParsedVersion
 * @property {number} major - 主版本。
 * @property {number} minor - 次版本。
 * @property {number} patch - 补丁版本。
 * @property {string[]} prerelease - 预发布标识符（无则为空数组）。
 */

/** 完整版本：`x.y.z[-prerelease][+build]`。 */
const FULL_VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

/** 部分版本（用于 `~` / `^` 下界）：`x[.y[.z]][-prerelease][+build]`。 */
const PARTIAL_VERSION = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

/**
 * 解析完整版本号。
 * @param version - 版本字符串。
 * @returns 解析结果。
 */
export function parseVersion(version) {
  if (typeof version !== 'string') {
    throw new TypeError(`版本号必须是字符串：${String(version)}`)
  }
  const match = FULL_VERSION.exec(version.trim())
  if (match === null) {
    throw new Error(`版本号格式非法：${JSON.stringify(version)}`)
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] === undefined ? [] : match[4].split('.'),
  }
}

/**
 * 解析部分版本（`~1`、`~1.2`、`~1.2.3-rc.1`）。
 * @param text - 版本文本。
 * @returns 解析结果与已给出的数字段数量。
 */
function parsePartialVersion(text) {
  const match = PARTIAL_VERSION.exec(text)
  if (match === null || text.trim() === '') {
    throw new Error(`版本范围格式非法：${JSON.stringify(text)}`)
  }
  const parts = [match[1], match[2], match[3]].filter(part => part !== undefined).length
  return {
    major: Number(match[1]),
    minor: match[2] === undefined ? null : Number(match[2]),
    patch: match[3] === undefined ? null : Number(match[3]),
    prerelease: match[4] === undefined ? null : match[4],
    parts,
  }
}

/**
 * 比较两个已解析版本的优先级（semver 2.0.0）。
 * @param left - 左侧版本。
 * @param right - 右侧版本。
 * @returns -1 / 0 / 1。
 */
function compareParsed(left, right) {
  for (const key of ['major', 'minor', 'patch']) {
    if (left[key] !== right[key]) return left[key] < right[key] ? -1 : 1
  }
  return comparePrerelease(left.prerelease, right.prerelease)
}

/**
 * 比较预发布标识符列表。
 * @param left - 左侧标识符。
 * @param right - 右侧标识符。
 * @returns -1 / 0 / 1。
 */
function comparePrerelease(left, right) {
  if (left.length === 0 && right.length === 0) return 0
  // 稳定版高于任何同版本预发布。
  if (left.length === 0) return 1
  if (right.length === 0) return -1

  const length = Math.min(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    const a = left[index]
    const b = right[index]
    if (a === b) continue
    const aNumeric = /^\d+$/.test(a)
    const bNumeric = /^\d+$/.test(b)
    // 数字标识符按数值比较；数字始终低于字母。
    if (aNumeric && bNumeric) {
      const leftNumber = BigInt(a)
      const rightNumber = BigInt(b)
      if (leftNumber !== rightNumber) return leftNumber < rightNumber ? -1 : 1
      continue
    }
    if (aNumeric) return -1
    if (bNumeric) return 1
    // 字母标识符按 ASCII 字典序。
    return a < b ? -1 : 1
  }
  // 前缀相同时字段更多者更高。
  if (left.length === right.length) return 0
  return left.length < right.length ? -1 : 1
}

/**
 * 比较两个版本号。
 * @param a - 左侧版本。
 * @param b - 右侧版本。
 * @returns `-1`（a < b）/ `0`（相等）/ `1`（a > b）。
 */
export function compareVersions(a, b) {
  return compareParsed(parseVersion(a), parseVersion(b))
}

/**
 * 把部分版本补成完整下界字符串。
 * @param partial - `parsePartialVersion` 的结果。
 * @returns `x.y.z[-prerelease]`。
 */
function lowerBound(partial) {
  const base = `${partial.major}.${partial.minor ?? 0}.${partial.patch ?? 0}`
  return partial.prerelease === null ? base : `${base}-${partial.prerelease}`
}

/**
 * `~` 的上界：只锁 minor（`~1.2.3` → `1.3.0`，`~1` → `2.0.0`）。
 * @param partial - `parsePartialVersion` 的结果。
 * @returns 上界版本。
 */
function tildeUpper(partial) {
  return partial.parts >= 2
    ? `${partial.major}.${partial.minor + 1}.0`
    : `${partial.major + 1}.0.0`
}

/**
 * `^` 的上界：锁第一个非零段（与 npm 语义一致）。
 * @param partial - `parsePartialVersion` 的结果。
 * @returns 上界版本。
 */
function caretUpper(partial) {
  if (partial.major > 0) return `${partial.major + 1}.0.0`
  if (partial.minor !== null && partial.minor > 0) return `0.${partial.minor + 1}.0`
  if (partial.patch !== null && partial.patch > 0) return `0.0.${partial.patch + 1}`
  // ^0 / ^0.0 / ^0.0.0
  if (partial.minor === null) return '1.0.0'
  if (partial.patch === null) return '0.1.0'
  return '0.0.1'
}

/**
 * 解析单个比较符。
 * @param token - 例如 `>=1.2.3`、`~1.2.3`、`^0.2.3`、`1.2.3`。
 * @returns 比较符列表（`~` / `^` 会展开成两个）。
 */
function parseComparator(token) {
  if (token.startsWith('>=') || token.startsWith('<=')) {
    const op = token.slice(0, 2)
    return [{ op, version: parseVersion(token.slice(2)) }]
  }
  if (token.startsWith('>') || token.startsWith('<')) {
    return [{ op: token[0], version: parseVersion(token.slice(1)) }]
  }
  if (token.startsWith('~')) {
    const partial = parsePartialVersion(token.slice(1))
    return [
      { op: '>=', version: parseVersion(lowerBound(partial)) },
      { op: '<', version: parseVersion(tildeUpper(partial)) },
    ]
  }
  if (token.startsWith('^')) {
    const partial = parsePartialVersion(token.slice(1))
    return [
      { op: '>=', version: parseVersion(lowerBound(partial)) },
      { op: '<', version: parseVersion(caretUpper(partial)) },
    ]
  }
  if (token.startsWith('=')) {
    return [{ op: '=', version: parseVersion(token.slice(1)) }]
  }
  if (/^\d/.test(token)) {
    return [{ op: '=', version: parseVersion(token) }]
  }
  throw new Error(`不支持的版本范围：${JSON.stringify(token)}`)
}

/**
 * 解析一个 AND 组（空格分隔）。
 * @param alternative - 例如 `>=0.2.2-rc.1 <0.2.3`。
 * @returns 比较符列表。
 */
function parseAlternative(alternative) {
  const tokens = alternative.split(/\s+/).filter(token => token !== '')
  if (tokens.length === 0) {
    throw new Error('版本范围不能为空')
  }
  return tokens.flatMap(parseComparator)
}

/**
 * 判断比较符是否成立。
 * @param version - 已解析版本。
 * @param comparator - 比较符。
 * @returns 是否成立。
 */
function testComparator(version, comparator) {
  const order = compareParsed(version, comparator.version)
  switch (comparator.op) {
    case '>=': return order >= 0
    case '>': return order > 0
    case '<=': return order <= 0
    case '<': return order < 0
    case '=': return order === 0
    default: throw new Error(`不支持的比较符：${comparator.op}`)
  }
}

/**
 * 判断版本是否满足一个 AND 组（含 npm 预发布准入规则）。
 * @param version - 已解析版本。
 * @param comparators - 比较符列表。
 * @returns 是否满足。
 */
function matchesAlternative(version, comparators) {
  if (!comparators.every(comparator => testComparator(version, comparator))) return false
  if (version.prerelease.length === 0) return true
  // 预发布版本只有在比较符里存在同一 major.minor.patch 的预发布边界时才准入。
  return comparators.some(comparator => comparator.version.prerelease.length > 0
    && comparator.version.major === version.major
    && comparator.version.minor === version.minor
    && comparator.version.patch === version.patch)
}

/**
 * 判断版本是否满足 semver 范围。
 *
 * 支持项目使用的比较符：`>=`、`>`、`<=`、`<`、`=`、`~`、`^`，空格分隔的
 * AND，以及 `||` 分隔的 OR。非法版本/范围**抛错**而不是返回 true：门禁
 * 判断不了时必须失败，不能静默放行。
 * @param version - 待判断版本。
 * @param range - 版本范围。
 * @returns 是否满足。
 */
export function satisfiesSimple(version, range) {
  if (typeof range !== 'string' || range.trim() === '') {
    throw new Error(`版本范围不能为空：${JSON.stringify(range)}`)
  }
  const parsed = parseVersion(version)
  return range.split('||').some(alternative => matchesAlternative(
    parsed,
    parseAlternative(alternative.trim()),
  ))
}
