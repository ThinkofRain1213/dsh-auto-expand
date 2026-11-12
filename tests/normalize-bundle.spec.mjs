/**
 * 构建后 sourcemap / 产物路径规范化的回归测试。
 *
 * 背景：`scripts/normalize-bundle.mjs` 旧实现把整个 map 文件当字符串做
 * **全局替换**。当前仓库里没有 `.pnpm` 路径，所以它看起来是绿的；一旦
 * pnpm 在别的平台上把虚拟 store 目录写进 `sources`，同一份替换会顺手改掉
 * `sourcesContent` 里内联的**源码原文**——而 `sourcesContent` 是构建可复现
 * 断言的输入，改它等于让「committed bundle 与 src 一致」永远无法成立。
 *
 * 本文件钉住修复后的契约：
 *  1. 只规范化 map 的 `sources`（解析 JSON 后逐项替换），其余字段逐字不变；
 *  2. `lib/client.js` 只规范化**注释**里的路径，可执行字符串字面量保持原样；
 *  3. 绝对路径 `sources` 受控失败（发布出去会泄漏构建机路径且不可复现），
 *     且失败时不得留下半写文件；
 *  4. 产物不存在时静默跳过（Host 半边没有 map 的情形）；
 *  5. `isMain` 在 `import.meta.main` 缺失的 Node（22.19 / 24.0）上回退到
 *     `process.argv[1]`，否则门禁「什么都不做然后 exit 0」。
 *
 * 所有夹具写在 `mkdtemp` 出来的临时目录里，并在 `t.after` 清理——测试不得
 * 改动真实 `lib/` 产物。
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  BUNDLE_TARGET,
  MAP_TARGET,
  normalizeBundle,
  normalizeComments,
  normalizeSourceMap,
  normalizeSources,
  isMain,
} from '../scripts/normalize-bundle.mjs'

/** 一个 pnpm 虚拟 store 路径（Windows 短目录名形态）。 */
const PNPM_PATH = 'node_modules/.pnpm/@deepseek-ai+dsh-util-works_9bdbca/node_modules/@deepseek-ai/dsh-util-workspace-path/lib/index.js'
/** 规范化后的期望值。 */
const NORMALIZED_PATH = 'node_modules/@deepseek-ai/dsh-util-workspace-path/lib/index.js'

/**
 * 造一份最小 sourcemap 文本。
 * @param {object} [patch] - 覆盖字段。
 * @returns {string} JSON 文本。
 */
function sourceMapText(patch = {}) {
  return JSON.stringify({
    version: 3,
    file: 'client.js',
    sources: [`../${PNPM_PATH}`],
    sourcesContent: ['const x = 1\n'],
    names: [],
    mappings: 'AAAA',
    ...patch,
  })
}

/**
 * 建立只含 `lib/` 的临时仓库根。
 * @param {import('node:test').TestContext} t - 测试上下文（注册清理）。
 * @param {object} files - `{ map?: string, client?: string }`。
 * @returns {string} 临时根目录。
 */
function fixture(t, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-normalize-bundle-'))
  t.after(() => { rmSync(root, { recursive: true, force: true }) })
  mkdirSync(join(root, 'lib'), { recursive: true })
  if (files.map !== undefined) writeFileSync(join(root, MAP_TARGET), files.map)
  if (files.client !== undefined) writeFileSync(join(root, BUNDLE_TARGET), files.client)
  return root
}

/**
 * 读取并解析临时仓库里的 map。
 * @param {string} root - 临时仓库根。
 * @returns {object} 解析后的 map。
 */
function readMap(root) {
  return JSON.parse(readFileSync(join(root, MAP_TARGET), 'utf8'))
}

test('normalizeSources 只把 pnpm 虚拟 store 段替换成 node_modules/', () => {
  assert.deepEqual(
    normalizeSources([`../${PNPM_PATH}`, '../src/client/index.ts']),
    [`../${NORMALIZED_PATH}`, '../src/client/index.ts'],
    'sources 里的虚拟 store 段应被去掉，其余相对路径保持原样',
  )
})

test('map 的 sourcesContent 逐字不变（旧实现的全局替换会破坏源码原文）', (t) => {
  // 源码原文里同样带有这个路径（例如上游 util 包的一行注释）。
  const content = `//#region ${PNPM_PATH}\nexport const x = 1\n`
  const root = fixture(t, {
    map: sourceMapText({ sources: [`../${PNPM_PATH}`], sourcesContent: [content] }),
  })

  normalizeBundle({ root })

  const after = readMap(root)
  assert.deepEqual(after.sources, [`../${NORMALIZED_PATH}`], 'sources 应被规范化')
  assert.equal(after.sourcesContent[0], content,
    'sourcesContent 是内联源码原文，任何路径规范化都不得改动它')
})

test('map 的其它字段（names/mappings/version/file）逐字不变', (t) => {
  const before = sourceMapText({
    names: ['x', 'y'],
    mappings: 'AAAA,CAAC',
    sourceRoot: '',
  })
  const root = fixture(t, { map: before })
  normalizeBundle({ root })
  const after = readMap(root)
  const { sources: _beforeSources, ...beforeRest } = JSON.parse(before)
  const { sources: _afterSources, ...afterRest } = after
  assert.deepEqual(afterRest, beforeRest, '只有 sources 允许变化')
})

test('绝对路径 sources 受控失败，且不写入半成品', (t) => {
  const absolutes = [
    '/Users/dev/repo/src/index.ts',
    'C:\\repo\\src\\index.ts',
    'C:/repo/src/index.ts',
    '\\\\server\\share\\src\\index.ts',
    'file:///repo/src/index.ts',
  ]
  for (const absolute of absolutes) {
    const before = sourceMapText({ sources: [absolute] })
    const root = fixture(t, { map: before })
    assert.throws(
      () => normalizeBundle({ root }),
      /绝对路径/,
      `应拒绝绝对路径 source：${absolute}`,
    )
    assert.equal(readFileSync(join(root, MAP_TARGET), 'utf8'), before,
      '失败时不得写出半成品 map')
  }
})

test('map 损坏（非法 JSON / sources 非数组）受控失败', () => {
  assert.throws(() => normalizeSourceMap('{', { file: MAP_TARGET }), /解析失败/)
  assert.throws(
    () => normalizeSourceMap('{"version":3,"sources":"x"}', { file: MAP_TARGET }),
    /sources 不是数组/,
  )
})

test('lib/client.js 只规范化注释，可执行字符串字面量保持原样', (t) => {
  const root = fixture(t, {
    client: `//#region ${PNPM_PATH}\nconst source = ${JSON.stringify(PNPM_PATH)};\n/* ${PNPM_PATH} */\n`,
  })

  normalizeBundle({ root })

  const after = readFileSync(join(root, BUNDLE_TARGET), 'utf8')
  assert.ok(after.includes(`//#region ${NORMALIZED_PATH}`), '行注释应被规范化')
  assert.ok(after.includes(`/* ${NORMALIZED_PATH} */`), '块注释应被规范化')
  assert.ok(after.includes(JSON.stringify(PNPM_PATH)),
    '字符串字面量是可执行代码的一部分，不得改动')
})

test('normalizeComments 不误解转义引号与模板字符串', () => {
  const source = `const a = "${PNPM_PATH}"; const b = '${PNPM_PATH}'; const c = \`${PNPM_PATH}\`;\n`
  assert.equal(normalizeComments(source), source, '三种引号里的路径都不应被当作注释')
})

/**
 * 全部属于**可执行代码**的片段：正则字面量、转义引号、嵌套模板。
 *
 * 旧实现的词法器不区分正则与除号，`const re = /'/;` 里的 `'` 会被当作字符串
 * 起点，随后字符串里的 `//` 又会被当作注释——最坏结果不是「少规范化一条注释」，
 * 而是**改坏可执行字符串**。
 */
const EXECUTABLE_ONLY = [
  // 正则里出现单引号：后面的字符串字面量必须原样保留。
  `const re = /'/; const s = 'see // ${PNPM_PATH}';\n`,
  // 正则里的转义引号、转义斜杠与字符类（`[//]` 中的斜杠不结束正则）。
  `const re = /a\\'b\\/c[//]/; const s = "a\\"// ${PNPM_PATH}";\n`,
  // 转义引号之后字符串仍然没有结束。
  `const s = 'it\\'s // ${PNPM_PATH}';\n`,
  // 嵌套模板：外层模板的 `${}` 里再套一层模板。
  'const t = `outer ${`inner // ' + PNPM_PATH + '`} tail`;\n',
  // 除号不是正则起点；`b` 之后的 `;` 属于代码。
  'const d = a / b;\n',
  // 三元里的正则与字符串：`?` 之后是正则，`:` 之后是字符串。
  `const q = a ? /'/.test(b) : '// ${PNPM_PATH}';\n`,
]

test('normalizeComments 不把正则/字符串/模板内部的 `//` 当注释（字节不变）', () => {
  for (const source of EXECUTABLE_ONLY) {
    assert.equal(normalizeComments(source), source,
      `可执行代码不得改动：${JSON.stringify(source)}`)
  }
})

test('normalizeComments 只改注释：正则里的引号之后的 `//` 仍是注释', () => {
  const source = `const re = /'/; // ${PNPM_PATH}\n`
    + `const s = 'see // ${PNPM_PATH}'; /* ${PNPM_PATH} */\n`
  const expected = `const re = /'/; // ${NORMALIZED_PATH}\n`
    + `const s = 'see // ${PNPM_PATH}'; /* ${NORMALIZED_PATH} */\n`
  assert.equal(normalizeComments(source), expected,
    '注释应被规范化，而字符串字面量与正则保持原样（旧实现会改坏字符串）')
})

test('normalizeComments 处理嵌套模板表达式里的块注释', () => {
  const source = 'const t = `a ${/* ' + PNPM_PATH + ' */ x} b`; // ' + PNPM_PATH + '\n'
  const expected = 'const t = `a ${/* ' + NORMALIZED_PATH + ' */ x} b`; // ' + NORMALIZED_PATH + '\n'
  assert.equal(normalizeComments(source), expected,
    '模板表达式里的注释应被规范化，模板字面量本身保持原样')
})

test('normalizeComments 遇到未闭合模板/字符串时不改坏后续字节', () => {
  // 语法不完整的输入（构建中途/截断）不得让词法器把后续代码当成注释。
  const source = 'const broken = `unterminated // ' + PNPM_PATH + '\n'
  assert.equal(normalizeComments(source), source, '模板外的内容不得被改写')
})

test('产物不存在时静默跳过（Host 半边没有 map）', (t) => {
  const root = fixture(t)
  const result = normalizeBundle({ root })
  assert.deepEqual(result.changed, [], '没有产物时不应报告改动')
  assert.ok(result.notes.length >= 1, '应说明跳过了哪个产物')
})

test('isMain 在 import.meta.main 缺失时回退 argv（Node 22.19 / 24.0）', () => {
  const self = fileURLToPath(new URL('../scripts/normalize-bundle.mjs', import.meta.url))
  // 模拟旧 Node：import.meta 上没有 main 成员。
  assert.equal(isMain({}, ['node', self]), true, '直接运行应识别为入口')
  assert.equal(isMain({}, ['node', '/other/script.mjs']), false, '其它入口不应误判')
  assert.equal(isMain({}, []), false, '没有 argv[1] 时按非入口处理')
  // 新 Node 上以 import.meta.main 为准。
  assert.equal(isMain({ main: true }, ['node', '/other/script.mjs']), true)
  assert.equal(isMain({ main: false }, ['node', self]), false)
})
