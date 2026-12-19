/**
 * 发布工作流的静态契约。
 *
 * 这些值没有任何类型系统能串起来，写错时 CI **看起来**仍然绿，直到真的发布：
 *
 *  - 第三方 action 用浮动 tag 时，tag 被移动就等于让陌生代码在一个能铸造
 *    trusted-publisher OIDC token 的作业里执行（「以本包名义发布」）；
 *  - `pack:check` 之前的门禁看不见「构建产物与入库内容不一致」，因为那一步
 *    本身会重新构建；
 *  - 未入库的 `lib/` 产物会被 `npm pack` 的 `files` 规则忽略，发出去的包
 *    缺文件，而本地 `pnpm verify` 全绿。
 *
 * 这里把两个工作流的这些事实逐条钉住。新增 action 时**必须**同时提供完整
 * 40 位 SHA 与行尾版本注释。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { PROJECT_ROOT } from '../scripts/upstream-io.mjs'
import { parse as parseYaml } from 'yaml'

/** 两个发布工作流（相对项目根）。 */
const WORKFLOWS = ['.github/workflows/validate.yml', '.github/workflows/publish.yml']

test('validate 与 publish 工作流都是合法 YAML', () => {
  for (const workflow of WORKFLOWS) {
    const document = parseYaml(read(workflow))
    assert.ok(document !== null && typeof document === 'object', `${workflow} 解析结果必须是对象`)
  }
})

/**
 * 读一个项目内文件。
 * @param {string} relativePath - 相对项目根的路径。
 * @returns {string} 文件文本。
 */
function read(relativePath) {
  return readFileSync(join(PROJECT_ROOT, relativePath), 'utf8')
}

/**
 * 取出工作流里所有 `uses:` 引用（含行尾版本注释）。
 * @param {string} source - 工作流文本。
 * @returns {{ ref: string, comment: string | undefined }[]} 引用列表。
 */
function actionRefs(source) {
  return [...source.matchAll(/^\s*-\s+uses:\s*(\S+)(?:\s+#\s*(.+))?$/gm)]
    .map(match => ({ ref: match[1], comment: match[2] }))
}

/**
 * 断言某个片段存在并返回其下标。
 * @param {string} source - 文本。
 * @param {string} needle - 片段。
 * @param {string} label - 失败描述。
 * @returns {number} 下标。
 */
function indexOrFail(source, needle, label) {
  const index = source.indexOf(needle)
  assert.notEqual(index, -1, `${label} 必须存在（找不到 ${JSON.stringify(needle)}）`)
  return index
}

/**
 * 去掉整行注释，只留 YAML 的可执行行。
 *
 * 顺序断言必须看**代码**：工作流里解释「为什么 registry 必须在 publish 之前
 * 读取」的注释是正常的，但注释里的字面量不能反过来满足（或违反）顺序。
 * @param {string} source - 工作流文本。
 * @returns {string} 去注释文本。
 */
function codeOnly(source) {
  return source.split('\n').filter(line => !line.trim().startsWith('#')).join('\n')
}

/**
 * 找到一条可执行行的行号（0 基）。
 *
 * 用**行号**而不是 `indexOf` 的字符下标：`run: pnpm verify` 是
 * `run: pnpm verify:release` 的前缀，字符下标会在移动步骤后悄悄指向另一行。
 * @param {string[]} lines - 行数组（调用方负责先 `codeOnly`）。
 * @param {string | ((line: string) => boolean)} matcher - 整行 trim 后的精确值，
 *   或对整行做判定的函数。
 * @param {string} label - 失败描述。
 * @returns {number} 行号。
 */
function lineIndexOf(lines, matcher, label) {
  const test = typeof matcher === 'function' ? matcher : line => line.trim() === matcher
  const index = lines.findIndex(test)
  assert.notEqual(index, -1, `${label} 的可执行行必须存在`)
  return index
}

/**
 * 发布门禁：每一项都必须在**任何** `npm publish` 之前执行。
 *
 * 顺序错了 CI **仍然全绿**——门禁跑在 publish 之后，发布已经发生，检查只是
 * 「事后报告」。这里把 review 点名的每一类门禁都钉成显式条目，包括
 * `pack:check` 的第二次构建之后才成立的 committed/untracked 比较、既有版本的
 * 幂等检查、registry `dist-tags.latest` 与通道门禁。
 *
 * `line` 为整行 trim 后的精确值；命令嵌在赋值/`if` 里时用判定函数。
 */
const PUBLISH_GATES = [
  { label: 'pnpm verify', line: 'run: pnpm verify' },
  { label: 'pnpm pack:check', line: 'run: pnpm pack:check' },
  { label: 'committed-lib diff', line: line => line.includes('git diff --exit-code -- lib/') },
  { label: '未入库产物', line: line => line.includes('git ls-files --others --exclude-standard') },
  { label: 'pnpm verify:release', line: 'run: pnpm verify:release' },
  { label: '既有版本幂等检查', line: 'id: existing' },
  { label: 'registry latest 查询', line: line => line.includes('npm view "${NAME}" dist-tags.latest') },
  { label: 'publish-channel 通道门禁', line: line => line.includes('scripts/publish-channel.mjs') },
]

/**
 * 断言 `publish.yml` 的每项门禁都在 `npm publish` 之前。
 * @param {string} source - 工作流文本（可含注释）。
 * @param {string} file - 失败描述里的文件名。
 * @returns {{ lines: string[], publish: number }} 去注释后的行与 publish 行号。
 */
function assertGatesBeforePublish(source, file) {
  const lines = codeOnly(source).split('\n')
  const publish = lineIndexOf(
    lines,
    line => line.trim().startsWith('run: npm publish'),
    `${file} 的 npm publish`,
  )
  for (const gate of PUBLISH_GATES) {
    const index = lineIndexOf(lines, gate.line, `${file} 的 ${gate.label}`)
    assert.ok(index < publish,
      `${file} 的 ${gate.label} 必须在 npm publish 之前（门禁行 ${index + 1}，publish 行 ${publish + 1}）`)
  }
  return { lines, publish }
}

/**
 * 变异：把某条门禁行移到 `npm publish` 之后（只用于变异自测）。
 * @param {string} source - 工作流文本。
 * @param {{ label: string, line: string | ((line: string) => boolean) }} gate - 门禁定义。
 * @returns {string} 变异后的文本。
 */
function moveGateAfterPublish(source, gate) {
  const lines = source.split('\n')
  const gateIndex = lineIndexOf(lines, gate.line, `变异夹具的 ${gate.label}`)
  const publishIndex = lineIndexOf(
    lines,
    line => line.trim().startsWith('run: npm publish'),
    '变异夹具的 npm publish',
  )
  const [moved] = lines.splice(gateIndex, 1)
  // 删除门禁行后，若 publish 在它后面，行号会前移一位。
  const anchor = gateIndex < publishIndex ? publishIndex - 1 : publishIndex
  lines.splice(anchor + 1, 0, moved)
  return lines.join('\n')
}

test('两个工作流的每个 action 都固定到完整 40 位 SHA 并保留版本注释', () => {
  for (const file of WORKFLOWS) {
    const refs = actionRefs(read(file))
    assert.ok(refs.length >= 3, `${file} 的 action 引用数量异常：${refs.length}`)
    for (const { ref, comment } of refs) {
      const at = ref.lastIndexOf('@')
      assert.notEqual(at, -1, `${file} 的 action 引用缺少 @：${ref}`)
      const name = ref.slice(0, at)
      const sha = ref.slice(at + 1)
      assert.match(sha, /^[0-9a-f]{40}$/,
        `${file} 的 ${name} 必须固定到完整 40 位 commit SHA（tag 可被移动），实际 ${ref}`)
      assert.ok(comment !== undefined && /^v\d+(?:\.\d+)*$/.test(comment.trim()),
        `${file} 的 ${name} 必须在行尾保留版本注释（例如 \`# v7\`），实际 ${JSON.stringify(comment)}`)
    }
  }
})

test('两个工作流都在 verify 之后运行 pack:check 与 lib 一致性门禁', () => {
  for (const file of WORKFLOWS) {
    const lines = codeOnly(read(file)).split('\n')
    const verify = lineIndexOf(lines, 'run: pnpm verify', `${file} 的 pnpm verify`)
    const release = lineIndexOf(lines, 'run: pnpm verify:release', `${file} 的 verify:release`)
    const pack = lineIndexOf(lines, 'run: pnpm pack:check', `${file} 的 pnpm pack:check`)
    // `pack:check` 会重新构建；只有在那之后比较，才是在证明「构建可复现」，
    // 而不是拿一次性的生成快照当证据。
    const diff = lineIndexOf(lines, line => line.includes('git diff --exit-code -- lib/'),
      `${file} 的 committed-lib diff 门禁`)
    const untracked = lineIndexOf(lines, line => line.includes('git ls-files --others --exclude-standard'),
      `${file} 的未入库产物门禁`)
    assert.ok(verify < pack, `${file} 必须先验证再打包自检`)
    assert.ok(verify < release, `${file} 的 verify:release 必须在 verify 之后`)
    assert.ok(pack < diff, `${file} 的 committed-lib diff 必须在第二次构建之后`)
    assert.ok(pack < untracked, `${file} 的未入库产物门禁必须在第二次构建之后`)
  }
})

test('publish.yml 的每一项发布门禁都在 npm publish 之前', () => {
  assertGatesBeforePublish(read('.github/workflows/publish.yml'), 'publish.yml')
})

test('registry latest 查询严格先于 publish-channel 门禁（门禁的输入来自查询结果）', () => {
  const { lines } = assertGatesBeforePublish(read('.github/workflows/publish.yml'), 'publish.yml')
  const latest = lineIndexOf(lines, line => line.includes('npm view "${NAME}" dist-tags.latest'),
    'publish.yml 的 registry latest 查询')
  const gate = lineIndexOf(lines, line => line.includes('scripts/publish-channel.mjs'),
    'publish.yml 的 publish-channel 门禁')
  assert.ok(latest < gate, '门禁的输入必须来自 registry 查询结果')
})

test('门禁顺序断言自身有效：任意一项后移到 publish 之后都必须失败（变异证据）', () => {
  // 只断言「当前顺序对」是不够的：把门禁移到 publish 之后若仍然绿，说明
  // 断言没有真正比较位置。这里对每一类门禁做一次变异，确认契约会变红。
  const source = read('.github/workflows/publish.yml')
  for (const gate of PUBLISH_GATES) {
    const mutated = moveGateAfterPublish(source, gate)
    assert.throws(
      () => assertGatesBeforePublish(mutated, 'mutated-publish.yml'),
      error => error.message.includes(gate.label),
      `把 ${gate.label} 移到 npm publish 之后必须让契约变红`,
    )
  }
})

test('OIDC 与 provenance 不得被削弱', () => {
  const source = read('.github/workflows/publish.yml')
  assert.match(source, /id-token:\s*write/, 'trusted publishing 需要 id-token: write')
  assert.match(source, /contents:\s*read/, '工作流只应读取仓库内容')
  assert.match(source, /npm publish --access public --provenance/,
    '发布必须带 provenance 认证')
  assert.doesNotMatch(source, /--no-provenance|NODE_AUTH_TOKEN|NPM_TOKEN/,
    '不得退回长期 token 或关闭 provenance')
})

test('两个工作流都保留固定 SHA 的真实 CSS 对照物构建（且在 verify 之前）', () => {
  const shas = WORKFLOWS.map(file => {
    const source = read(file)
    const step = indexOrFail(source, '- name: Build pinned sibling plugin for CSS isolation',
      `${file} 的固定 sibling 构建步骤`)
    const verify = indexOrFail(source, 'run: pnpm verify', `${file} 的 pnpm verify`)
    assert.ok(step < verify, `${file} 的 sibling 构建必须在 pnpm verify 之前，否则对照物不存在`)
    const sha = /checkout\s+--detach\s+([0-9a-f]{40})/.exec(source)
    assert.ok(sha !== null, `${file} 必须固定到完整 40 位 commit SHA`)
    assert.match(source, /test -f \.\.\/dsh-smooth-stream\/lib\/client\.js/,
      `${file} 必须断言真实产物存在，而不是伪造 CSS 夹具`)
    return sha[1]
  })
  assert.equal(new Set(shas).size, 1, `两个工作流必须固定到同一个 SHA：${shas.join(', ')}`)
})

test('validate 的并发去重按 ref（fork 的同名分支不会互相取消）', () => {
  const source = read('.github/workflows/validate.yml')
  const block = /^concurrency:\n([\s\S]*?)(?=^\S)/m.exec(source)
  assert.ok(block !== null, 'validate.yml 必须声明 concurrency')
  assert.match(block[1], /group:\s*validate-\$\{\{\s*github\.ref\s*\}\}/,
    '同仓分支按 ref 去重；pull_request 的 ref 是 refs/pull/<N>/merge，天然按 PR 唯一')
  assert.doesNotMatch(block[1], /head_ref/,
    'head_ref 只含分支名，不同 fork 的同名分支会共享并发组并互相取消')
  assert.match(block[1], /cancel-in-progress:\s*\$\{\{\s*github\.ref\s*!=\s*'refs\/heads\/main'\s*\}\}/,
    'main 的运行记录必须保留（不取消），其他 ref 才取消进行中的旧运行')
})

test('工作流只用只读 gh api，不得出现写方法', () => {
  for (const file of WORKFLOWS) {
    const source = read(file)
    if (!source.includes('gh api')) continue
    assert.doesNotMatch(source, /gh\s+api[^\n]*--method\s+(?:POST|PUT|PATCH|DELETE)/i,
      `${file} 不得用 gh api 的写方法`)
    assert.doesNotMatch(source, /gh\s+api[^\n]*\s-X\s+(?:POST|PUT|PATCH|DELETE)/i,
      `${file} 不得用 gh api -X 的写方法`)
  }
})

test('publish-channel 在 import.meta.main 之外提供 process.argv[1] 回退', () => {
  // engines 允许 ^22.19.0 || >=24.0.0，而 import.meta.main 在 22.19 / 24.0
  // 上不存在：没有回退时门禁「什么都不做然后 exit 0」——发布通道假绿。
  const source = read('scripts/publish-channel.mjs')
  assert.match(source, /typeof meta\.main === 'boolean'/)
  assert.match(source, /meta = import\.meta/)
  assert.match(source, /process\.argv\[1\]/)
  assert.match(source, /fileURLToPath\(import\.meta\.url\)/)
})

test('发布通道复用 Task 2 的 compareVersions（不另写一套 semver）', () => {
  const source = read('scripts/publish-channel.mjs')
  assert.match(source, /import \{[^}]*\bcompareVersions\b[^}]*\} from '\.\/semver\.mjs'/,
    '必须复用 scripts/semver.mjs 的 compareVersions')
  assert.match(source, /import \{[^}]*\bparseVersion\b[^}]*\} from '\.\/semver\.mjs'/,
    '非法版本必须由同一个解析器受控失败，而不是自行截断')
})
