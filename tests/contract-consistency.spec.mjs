/**
 * 跨文件字符串契约的一致性检查。
 *
 * 这些值没有任何类型系统能串起来，写错时**不报错、只是不生效**——P5 排查
 * 期间在"设置卡片 key 必须是包名"上花的时间最长（写成 entry id 时整段不渲染，
 * 控制台干净得像一切正常）。
 *
 * 把每一处字符串契约固化在这里：改名字时测试会立刻指出还有哪些地方没跟上。
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { satisfiesSimple } from '../scripts/semver.mjs'
import { PROJECT_ROOT } from '../scripts/upstream-io.mjs'

/**
 * 读一个项目内文件。
 * @param relativePath - 相对项目根的路径。
 * @returns 文件文本。
 */
function read(relativePath) {
  return readFileSync(join(PROJECT_ROOT, relativePath), 'utf8')
}

/**
 * 递归列出目录下的 TypeScript 源文件（仓库相对、正斜杠路径）。
 * @param relativeDir - 相对项目根的目录。
 * @returns 源文件路径列表。
 */
function sourceFiles(relativeDir) {
  return readdirSync(join(PROJECT_ROOT, relativeDir), { recursive: true })
    .map(entry => `${relativeDir}/${String(entry)}`.split('\\').join('/'))
    .filter(path => path.endsWith('.ts') || path.endsWith('.tsx'))
}

/**
 * 剥掉注释，只留可执行代码。
 *
 * 「有没有直接调用」必须看代码：注释里解释「不要直接调用」是正常的，
 * 但不能反过来让注释豁免一次真实调用。
 * @param source - 源码文本。
 * @returns 去掉块注释与行注释的文本。
 */
function withoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

/**
 * 用正则从源码里取出第一个捕获组。
 * @param source - 文件文本。
 * @param pattern - 必须含捕获组的正则。
 * @param label - 失败时的描述。
 * @returns 捕获到的字符串。
 */
function capture(source, pattern, label) {
  assert.ok(pattern.source.includes('('), `正则缺少捕获组：${label}`)
  const match = pattern.exec(source)
  assert.ok(match !== null, `无法从源码里取出 ${label}（正则 ${pattern}）`)
  assert.ok(match[1] !== undefined, `正则没有产出捕获组：${label}（${pattern}）`)
  return match[1]
}

const manifest = JSON.parse(read('package.json'))
const hostSource = read('src/index.ts')
const clientIndex = read('src/client/index.ts')
const clientSettings = read('src/client/settings.ts')
const clientLocales = read('src/client/locales.ts')
const sharedGroupCollapse = read('src/shared/group-collapse.ts')
const patch = read('cordis.patch.yml')

test('bundle patch 文件存在且只挂载本包', () => {
  assert.equal(manifest.dsh?.bundle?.patch, './cordis.patch.yml')
  const name = capture(patch, /^\s*name:\s*(\S+)\s*$/m, 'patch 里的 name')
  assert.equal(name, manifest.name, 'patch 的 name 必须是包名，否则 Loader 找不到模块')
})

test('Loader entry id === Host 与 Client 共用的设置命名空间', () => {
  // configForms.get(ns) 的 ns 就是这个 entry id。
  const entryId = capture(patch, /^\s*(?:-\s*)?id:\s*(\S+)\s*$/m, 'patch 里的 id')
  const hostNamespace = capture(hostSource, /AUTO_EXPAND_NAMESPACE\s*=\s*'([^']+)'/, 'Host 命名空间')
  const clientNamespace = capture(clientSettings, /AUTO_EXPAND_NAMESPACE\s*=\s*'([^']+)'/, 'Client 命名空间')
  assert.equal(hostNamespace, entryId, 'Host 半边的命名空间必须等于 Loader entry id')
  assert.equal(clientNamespace, entryId, 'Client 半边读 configForms 时用的命名空间必须等于 entry id')
})

test('设置卡片的槽位 key 必须是包名（不是 entry id）', () => {
  // config-ledger.ts 用这个 key 投影 configured 标志；写错则整段不渲染且无报错。
  // 注意不能用「文件里第一个 key:」——clone 目标的 keyed slot 也会出现 key。
  const key = capture(clientIndex,
    /name:\s*'plugins\.bundle\.config',\s*key:\s*'([^']+)'/,
    '设置卡片 key')
  assert.equal(key, manifest.name,
    `设置卡片 key 必须是 "${manifest.name}"（包名），实际 "${key}"。`
    + '写成 entry id 时插件详情页不会渲染卡片，控制台也没有任何错误。')
})

test('设置卡片的槽位名与 locale 座位一致', () => {
  const slot = capture(clientIndex, /name:\s*'(plugins\.bundle\.config)'/, '设置卡片槽位')
  assert.equal(slot, 'plugins.bundle.config')
  // 注册块里必须声明 locale 座位，否则组件收不到 `t`。
  assert.match(clientIndex, /locale:\s*SETTINGS_NS/,
    '设置卡片注册时必须带 locale: SETTINGS_NS，否则组件拿不到 `t` 函数')
})

test('locale 座位与 LocaleNamespaceMap 的声明一致', () => {
  const namespace = capture(clientLocales, /SETTINGS_NS\s*=\s*'([^']+)'/, 'locale 命名空间')
  assert.equal(namespace, 'autoExpand')
  assert.match(clientLocales,
    new RegExp(`interface LocaleNamespaceMap[\\s\\S]*?${namespace}:\\s*SettingsKey`),
    `LocaleNamespaceMap 里必须声明 ${namespace}: SettingsKey，否则 t 座位不会注入`)
})

test('Host schema 字段名 === Client 字段名', () => {
  // 新增字段时**必须**把字段名加进这个清单，否则它不受本契约保护
  // ——P7 的 tool 字段最初就漏在这里（当时只有 GROUP/REASONING 两支），
  // 字段名写错也不会报错，只在运行时被静默忽略。
  //
  // ## 为什么是「一组独立正则」而不是一条带多分支的长正则
  //
  // P10 曾用一条 `A|B|C|D` 的长正则 + 一个 `valueOf(match) = match[2] ?? match[4] ?? …`
  // 的取组函数，**这是错的**：新分支 `GROUP_HEIGHT_(CUSTOM|PERCENT|HISTORY)` 自带一个
  // 捕获组，把所有后续组号推后一位，于是
  //   - 三个高度字段取到的是 `CUSTOM`／`PERCENT`／`HISTORY` 这个**修饰名**；
  //   - `INSPECT_BUTTON_HIDE_SCOPE_FIELD` 的值在第 5 组，取组函数里没有 5，恒为 `undefined`。
  // 两边因此得到**同样错**的数组，`deepEqual` 永远相等——把 Host 侧字段名改错，
  // 22 个测试依然全绿（已用突变实验证实）。
  //
  // 现在每个分支一条独立正则、自己声明取值组号，新增分支不会影响别人；
  // 末尾再断言「没有空值、没有重复」，防止同类错误换个形式复发。
  const fieldPatterns = [
    /(?:GROUP|REASONING|TOOL)_AUTO_EXPAND_FIELD\s*=\s*'([^']+)'/g,
    /(?:REASONING|TOOL)_COLLAPSE_TIMING_FIELD\s*=\s*'([^']+)'/g,
    /(?:GROUP_COLLAPSE_TIMING|GROUP_COLLAPSE_CONDITION|GROUP_MANUAL_ROW_POLICY)_FIELD\s*=\s*'([^']+)'/g,
    /INSPECT_BUTTON_HIDE_SCOPE_FIELD\s*=\s*'([^']+)'/g,
    /GROUP_HEIGHT_(?:MODE|UNLIMITED|PERCENT|HISTORY)_FIELD\s*=\s*'([^']+)'/g,
  ]
  /** 按声明顺序收集一侧源码里的全部字段名。 */
  const collectFields = (source) => fieldPatterns.flatMap(pattern =>
    [...source.matchAll(pattern)].map(match => match[1]))
  const hostFields = collectFields(hostSource)
  const clientFields = collectFields(clientSettings)
  assert.equal(hostFields.length, 13, `Host 侧应声明 13 个字段，实际 ${hostFields.length}`)
  assert.equal(clientFields.length, 13, `Client 侧应声明 13 个字段，实际 ${clientFields.length}`)
  // 自检：任何一条字段名为空或重复，都说明某条正则的取值组错了。
  for (const [side, fields] of [['Host', hostFields], ['Client', clientFields]]) {
    assert.ok(fields.every(name => typeof name === 'string' && name.length > 0),
      `${side} 侧字段清单里有空值：${JSON.stringify(fields)}`)
    assert.equal(new Set(fields).size, fields.length,
      `${side} 侧字段清单里有重复：${JSON.stringify(fields)}`)
  }
  assert.deepEqual(clientFields, hostFields,
    '两边的字段名必须逐字一致：client 按字段名写 Host 设置文档，写错时写入会被静默忽略')
})

test('设置卡片的每个写入口都用字段常量，十七个写入口按行序钉住', () => {
  // 真正决定「写到 Host 哪个键」的是写入口的实参，而不是常量声明处。
  // 只守住声明处时，写入口写错一个字仍然静默失败：
  // 设置页能拨、Host 收到一个不认识的键、值不生效、控制台无报错。
  //
  // Task 9 把卡片里的写入集中到 `applySetting(field, value)`（它 await 结果
  // 并显示可访问错误），因此这里守三层：
  //  1. 卡片里每个 `applySetting(...)` 的实参必须是 `XXX_FIELD` 常量；
  //  2. 九个写入口**按行序逐字钉住** —— 多一个、少一个、换一个都说明有人
  //     绕过了集中写入；
  //  3. `applySetting` 内部必须把字段名原样转给 `setAutoExpandSetting` ——
  //     否则「常量 → 实际写入」的链路可以再被一个字面量截断。
  const card = read('src/client/settings-card.tsx')
  const calls = [...card.matchAll(/applySetting\(\s*([A-Z_]+|'[^']*')/g)]
    .map(match => match[1])
  const literals = calls.filter(arg => arg.startsWith('\''))
  assert.deepEqual(literals, [],
    `写入口必须用字段常量而不是裸字面量，发现：${literals.join(', ')}`)
  assert.deepEqual(calls, [
    'GROUP_AUTO_EXPAND_FIELD',
    'GROUP_COLLAPSE_TIMING_FIELD',
    'GROUP_COLLAPSE_CONDITION_FIELD',
    'GROUP_MANUAL_ROW_POLICY_FIELD',
    'REASONING_AUTO_EXPAND_FIELD',
    'REASONING_COLLAPSE_TIMING_FIELD',
    'TOOL_AUTO_EXPAND_FIELD',
    'TOOL_COLLAPSE_TIMING_FIELD',
    'INSPECT_BUTTON_HIDE_SCOPE_FIELD',
    'COMMAND_AUTO_EXPAND_FIELD',
    'COMMAND_COLLAPSE_TIMING_FIELD',
    'CONTEXT_AUTO_EXPAND_FIELD',
    'CONTEXT_COLLAPSE_TIMING_FIELD',
    'TURN_NOTICE_AUTO_EXPAND_FIELD',
    'GROUP_HEIGHT_MODE_FIELD',
    'GROUP_HEIGHT_PERCENT_FIELD',
    'GROUP_HEIGHT_UNLIMITED_FIELD',
  ], '十七个写入口必须按行序逐字一致；新增/删除/换序都必须同步本契约')
  assert.match(card, /setAutoExpandSetting\(\s*field\s*,\s*value\s*\)/,
    'applySetting 必须把字段名原样转给 setAutoExpandSetting')
})

test('除 applySetting 外，客户端不得有第二个直接写入点', () => {
  // 直接调用会绕过 await 与可访问错误提示：Host 拒绝时静默停在乐观值。
  const offenders = sourceFiles('src/client')
    .filter(path => !path.endsWith('/settings.ts') && !path.endsWith('/settings-card.tsx'))
    .filter(path => /\bsetAutoExpandSetting\s*\(/.test(withoutComments(read(path))))
  assert.deepEqual(offenders, [],
    '设置写入必须统一走设置卡的 applySetting；这些文件绕过了它')

  // 定义处与唯一调用处各一个。
  // 定义可能带泛型实参（`setAutoExpandSetting<Field …>(`），调用则不带。
  const DEFINITION = /\bsetAutoExpandSetting\s*(?:<[^>]*>)?\s*\(/g
  assert.equal(
    [...withoutComments(clientSettings).matchAll(DEFINITION)].length, 1,
    'settings.ts 只应有函数定义本身',
  )
  assert.equal(
    [...withoutComments(read('src/client/settings-card.tsx'))
      .matchAll(/\bsetAutoExpandSetting\s*\(/g)].length, 1,
    '设置卡只应在 applySetting 内调用一次',
  )
})

test('两端都默认开启（默认值必须一致）', () => {
  const hostGroup = capture(hostSource, /DEFAULT_GROUP_AUTO_EXPAND\s*=\s*(true|false)/, 'Host group 默认值')
  const hostReasoning = capture(hostSource, /DEFAULT_REASONING_AUTO_EXPAND\s*=\s*(true|false)/, 'Host 思考默认值')
  const hostTool = capture(hostSource, /DEFAULT_TOOL_AUTO_EXPAND\s*=\s*(true|false)/, 'Host 工具默认值')
  const clientGroup = capture(clientSettings, /groupAutoExpand:\s*(true|false)/, 'Client group 默认值')
  const clientReasoning = capture(clientSettings, /reasoningAutoExpand:\s*(true|false)/, 'Client 思考默认值')
  const clientTool = capture(clientSettings, /toolAutoExpand:\s*(true|false)/, 'Client 工具默认值')
  assert.equal(clientGroup, hostGroup, 'group 开关的默认值不一致')
  assert.equal(clientReasoning, hostReasoning, '思考开关的默认值不一致')
  assert.equal(clientTool, hostTool, '工具开关的默认值不一致')
})

test('新增行设置：字段名两端一致，默认值按用户批准方案，Host schema 带默认并 volatile', () => {
  for (const [name, field] of [
    ['COMMAND_AUTO_EXPAND_FIELD', 'commandAutoExpand'],
    ['COMMAND_COLLAPSE_TIMING_FIELD', 'commandCollapseTiming'],
    ['CONTEXT_AUTO_EXPAND_FIELD', 'contextAutoExpand'],
    ['CONTEXT_COLLAPSE_TIMING_FIELD', 'contextCollapseTiming'],
    ['TURN_NOTICE_AUTO_EXPAND_FIELD', 'turnNoticeAutoExpand'],
  ]) {
    assert.equal(capture(hostSource, new RegExp(`${name}\\s*=\\s*'([^']+)'`), `Host ${name}`), field)
    assert.equal(capture(clientSettings, new RegExp(`${name}\\s*=\\s*'([^']+)'`), `Client ${name}`), field)
  }
  // 默认值：命令结果开、上下文与提示关、当前轮提示开。
  for (const [hostConstant, clientField, expected] of [
    ['DEFAULT_COMMAND_AUTO_EXPAND', 'commandAutoExpand', 'true'],
    ['DEFAULT_CONTEXT_AUTO_EXPAND', 'contextAutoExpand', 'false'],
    ['DEFAULT_TURN_NOTICE_AUTO_EXPAND', 'turnNoticeAutoExpand', 'true'],
  ]) {
    assert.equal(capture(hostSource, new RegExp(`${hostConstant}\\s*=\\s*(true|false)`), `Host ${hostConstant}`), expected)
    assert.equal(capture(clientSettings, new RegExp(`${clientField}:\\s*(true|false)`), `Client ${clientField}`), expected)
  }
  for (const [hostConstant, clientField] of [
    ['DEFAULT_COMMAND_COLLAPSE_TIMING', 'commandCollapseTiming'],
    ['DEFAULT_CONTEXT_COLLAPSE_TIMING', 'contextCollapseTiming'],
  ]) {
    assert.equal(capture(hostSource, new RegExp(`${hostConstant}[^=]*=\\s*'([^']+)'`), `Host ${hostConstant}`), 'next-call')
    assert.equal(capture(clientSettings, new RegExp(`${clientField}:\\s*'([^']+)'`), `Client ${clientField}`), 'next-call')
  }
  // Host schema 必须为每个新字段给默认值并声明 volatile（缺字段旧存档由默认值读出）。
  for (const [fieldConstant, defaultConstant, schema] of [
    ['COMMAND_AUTO_EXPAND_FIELD', 'DEFAULT_COMMAND_AUTO_EXPAND', 'z\\.boolean\\(\\)'],
    ['CONTEXT_AUTO_EXPAND_FIELD', 'DEFAULT_CONTEXT_AUTO_EXPAND', 'z\\.boolean\\(\\)'],
    ['TURN_NOTICE_AUTO_EXPAND_FIELD', 'DEFAULT_TURN_NOTICE_AUTO_EXPAND', 'z\\.boolean\\(\\)'],
  ]) {
    assert.match(hostSource, new RegExp(
      `\\[${fieldConstant}\\]:\\s*${schema}\\s*\\.default\\(${defaultConstant}\\)\\.volatile\\(\\)`,
    ), `${fieldConstant} 必须带默认值并 volatile`)
  }
  for (const [fieldConstant, defaultConstant] of [
    ['COMMAND_COLLAPSE_TIMING_FIELD', 'DEFAULT_COMMAND_COLLAPSE_TIMING'],
    ['CONTEXT_COLLAPSE_TIMING_FIELD', 'DEFAULT_CONTEXT_COLLAPSE_TIMING'],
  ]) {
    assert.match(hostSource, new RegExp(
      `\\[${fieldConstant}\\]:\\s*z\\.union\\(\\[\\.\\.\\.COLLAPSE_TIMINGS\\]\\)\\s*`
      + `\\.default\\(${defaultConstant}\\)\\.volatile\\(\\)`,
    ), `${fieldConstant} 必须用四时机共享枚举 + 默认值 + volatile`)
  }
})

// ── P8：收起时机枚举 ────────────────────────────────────────────────────

test('收起时机的取值列表两端一致', () => {
  // Host 写 `COLLAPSE_TIMINGS = [...] as const`；Client 写
  // `COLLAPSE_TIMINGS: readonly CollapseTiming[] = [...]`——中间有类型注解，
  // 所以不能用 `\s*=`，要允许标注段（其中含 `[]`，故排除的是 `=` 与换行）。
  /**
   * 从源码里取出某个时机的数组字面量成员。
   *
   * 用 `\b` 加左边界：否则 `COLLAPSE_TIMINGS` 会先命中带同名后缀的常量。
   * @param {string} source - 源码文本。
   * @param {string} name - 常量名（如 `COLLAPSE_TIMINGS`）。
   * @returns {string[]} 成员列表。
   */
  const membersOf = (source, name) => {
    const block = new RegExp(`\\b${name}[^=\\n]*=\\s*\\[([^\\]]*)\\]`).exec(source)
    assert.ok(block !== null, `找不到 ${name} 的定义`)
    return [...block[1].matchAll(/'([^']+)'/g)].map(match => match[1])
  }
  const clientSource = read('src/client/collapse-timing.ts')
  // 思考与工具**共用同一份列表**，两端各只有这一个常量（2026-10-23 统一）。
  assert.deepEqual(membersOf(clientSource, 'COLLAPSE_TIMINGS'), membersOf(hostSource, 'COLLAPSE_TIMINGS'),
    'COLLAPSE_TIMINGS 两端必须逐字一致，否则 Host 会拒写 Client 发来的枚举值')
  assert.deepEqual(membersOf(hostSource, 'COLLAPSE_TIMINGS'),
    ['self', 'next-call', 'next-node', 'group'], '顺序 = 收起由早到晚')
})

test('不再存在思考/工具专用时机列表（统一为一份）', () => {
  // 此前 `REASONING_COLLAPSE_TIMINGS`（3 个）与 `TOOL_COLLAPSE_TIMINGS`（4 个）
  // 分叉，理由是「一个 step 只有一段思考」。该理由不成立为裁剪依据：思考同样
  // 有 anchorSeq，next-call 在它身上真实成立。这里守住「不要再分叉」。
  for (const name of ['REASONING_COLLAPSE_TIMINGS', 'TOOL_COLLAPSE_TIMINGS']) {
    assert.equal(new RegExp(`\\b${name}\\b`).test(hostSource), false, `Host 侧不应再有 ${name}`)
    assert.equal(new RegExp(`\\b${name}\\b`).test(read('src/client/collapse-timing.ts')), false,
      `Client 侧不应再有 ${name}`)
    assert.equal(new RegExp(`\\b${name}\\b`).test(read('src/client/settings-card.tsx')), false,
      `设置卡片不应再有 ${name}`)
  }
})

test('两个时机字段的取值集合相同（思考与工具对称）', () => {
  // schema 里两个字段都必须是 `z.union([...COLLAPSE_TIMINGS])`：
  // 若某一方偷偷写回自己的窄集合，这里会抓到。
  const unions = [...hostSource.matchAll(/(REASONING|TOOL)_COLLAPSE_TIMING_FIELD\]:\s*z\.union\(\[\.\.\.(\w+)\]\)/g)]
  assert.equal(unions.length, 2, `应有 2 个时机字段，实际 ${unions.length}`)
  for (const match of unions) {
    assert.equal(match[2], 'COLLAPSE_TIMINGS', `${match[1]} 字段必须用 COLLAPSE_TIMINGS`)
  }
})

test('收起时机的默认值两端一致', () => {
  const hostReasoning = capture(hostSource,
    /DEFAULT_REASONING_COLLAPSE_TIMING:\s*\w+\s*=\s*'([^']+)'/, 'Host 思考时机默认值')
  const hostTool = capture(hostSource,
    /DEFAULT_TOOL_COLLAPSE_TIMING:\s*\w+\s*=\s*'([^']+)'/, 'Host 工具时机默认值')
  const clientReasoning = capture(clientSettings,
    /reasoningCollapseTiming:\s*'([^']+)'/, 'Client 思考时机默认值')
  const clientTool = capture(clientSettings, /toolCollapseTiming:\s*'([^']+)'/, 'Client 工具时机默认值')
  assert.equal(clientReasoning, hostReasoning, '思考时机默认值不一致')
  assert.equal(clientTool, hostTool, '工具时机默认值不一致')
  // 2026-11-21 按用户当前配置将默认改为「下一条操作出现时」。
  assert.equal(hostReasoning, 'next-call', '思考默认应为「下一条操作出现时」')
  assert.equal(hostTool, 'next-call', '工具默认应为「下一条操作出现时」')
})

test('时机下拉选项：思考/工具共用四项，新增命令/上下文共用不含 self 的三项', () => {
  // 设置卡片里两个**时机** SelectRow 的 options 必须是同一个 timingOptions。
  // 若某一方偷偷用自己的窄列表，用户就会看到两个不一样的下拉。
  const source = read('src/client/settings-card.tsx')
  assert.equal(/reasoningTimingOptions/.test(source), false, '不应再有思考专用选项列表')
  assert.equal(/toolTimingOptions/.test(source), false, '不应再有工具专用选项列表')
  // 卡片现在有七个下拉：操作组三维（时机/条件/手动行）+ 两个行级时机 +
  // 隐藏范围 + 高度应用范围。两个行级时机必须共用 timingOptions；组级三维
  // 各有自己的取值集合；高度范围用自己的三档列表。
  // 顺序即卡片里的渲染顺序：组级三行在总开关之后，行级两行在其后，
  // 隐藏范围在工具组末尾，高度范围在高度组末尾。
  const usages = [...source.matchAll(/options=\{(\w+)\}/g)].map(match => match[1])
  assert.deepEqual(usages, [
    'groupTimingOptions', 'groupConditionOptions', 'manualRowPolicyOptions',
    'timingOptions', 'timingOptions', 'scopeOptions',
    'rowTimingOptions', 'rowTimingOptions', 'heightModeOptions',
  ], '组级三维用各自列表；思考/工具共用四档 timingOptions；新增命令/上下文共用不含 self 的 rowTimingOptions；隐藏范围用 scopeOptions；高度范围用 heightModeOptions')
  // 新两组的时机选项必须排除 self，否则用户会看到一个永远无可见窗口的选项。
  assert.match(source, /const rowTimingOptions = COLLAPSE_TIMINGS[\s\S]*?\.filter\(id => id !== 'self'\)/,
    '新增两组时机必须过滤掉 self')
})

// ── 操作组三维收起（group + always + collapse）──────────────────────────

test('三维收起的字段名与设计一致', () => {
  for (const [name, value] of [
    ['GROUP_COLLAPSE_TIMING_FIELD', 'groupCollapseTiming'],
    ['GROUP_COLLAPSE_CONDITION_FIELD', 'groupCollapseCondition'],
    ['GROUP_MANUAL_ROW_POLICY_FIELD', 'groupManualRowPolicy'],
  ]) {
    for (const [side, source] of [['Host', hostSource], ['Client', clientSettings]]) {
      assert.equal(capture(source, new RegExp(`${name}\\s*=\\s*'([^']+)'`), `${side} ${name}`), value)
    }
  }
})

test('三维收起的取值列表只在共享模块里定义一次', () => {
  /**
   * 从源码里取出某个数组字面量的成员。
   * @param {string} source - 源码文本。
   * @param {string} name - 常量名。
   * @returns {string[]} 成员列表。
   */
  const membersOf = (source, name) => {
    const block = new RegExp(`\\b${name}[^=\\n]*=\\s*\\[([^\\]]*)\\]`).exec(source)
    assert.ok(block !== null, `找不到 ${name} 的定义`)
    return [...block[1].matchAll(/'([^']+)'/g)].map(match => match[1])
  }
  assert.deepEqual(membersOf(sharedGroupCollapse, 'GROUP_COLLAPSE_TIMINGS'),
    ['group', 'turn', 'never'], '顺序 = 下拉展示顺序')
  assert.deepEqual(membersOf(sharedGroupCollapse, 'GROUP_COLLAPSE_CONDITIONS'),
    ['always', 'no-manual-rows'], '顺序 = 下拉展示顺序')
  assert.deepEqual(membersOf(sharedGroupCollapse, 'GROUP_MANUAL_ROW_POLICIES'),
    ['collapse', 'preserve'], '顺序 = 下拉展示顺序')
  // Host 与 Client 都必须引用共享列表，不得复制第二份。
  for (const [side, source] of [['Host', hostSource], ['Client', clientSettings]]) {
    for (const name of [
      'GROUP_COLLAPSE_TIMINGS', 'GROUP_COLLAPSE_CONDITIONS', 'GROUP_MANUAL_ROW_POLICIES',
    ]) {
      assert.equal(new RegExp(`\\b${name}[^=\\n]*=\\s*\\[`).test(source), false,
        `${side} 侧不应复制 ${name}；取值列表必须来自 shared/group-collapse.ts`)
    }
  }
})

test('三个默认值只在共享模块定义，且为 group + always + collapse', () => {
  for (const [name, value] of [
    ['DEFAULT_GROUP_COLLAPSE_TIMING', 'group'],
    ['DEFAULT_GROUP_COLLAPSE_CONDITION', 'always'],
    ['DEFAULT_GROUP_MANUAL_ROW_POLICY', 'collapse'],
  ]) {
    assert.match(sharedGroupCollapse, new RegExp(`${name}\\s*:\\s*\\w+\\s*=\\s*'${value}'`),
      `${name} 必须在共享模块里定义为 '${value}'`)
  }
  // 两端从共享模块导入（路径各自指向它），而不是各写一份字面量。
  assert.match(hostSource, /from '\.\/shared\/group-collapse\.ts'/)
  assert.match(clientSettings, /from '\.\.\/shared\/group-collapse\.ts'/)
  for (const [side, source] of [['Host', hostSource], ['Client', clientSettings]]) {
    for (const name of [
      'DEFAULT_GROUP_COLLAPSE_TIMING', 'DEFAULT_GROUP_COLLAPSE_CONDITION',
      'DEFAULT_GROUP_MANUAL_ROW_POLICY',
    ]) {
      assert.equal(new RegExp(`${name}\\s*=\\s*'`).test(source), false,
        `${side} 侧不应重新定义 ${name}，必须复用共享默认值`)
    }
  }
})

test('Host schema 三个新字段都用共享列表 + 共享默认值 + volatile', () => {
  for (const [field, list, fallback] of [
    ['GROUP_COLLAPSE_TIMING_FIELD', 'GROUP_COLLAPSE_TIMINGS', 'DEFAULT_GROUP_COLLAPSE_TIMING'],
    ['GROUP_COLLAPSE_CONDITION_FIELD', 'GROUP_COLLAPSE_CONDITIONS', 'DEFAULT_GROUP_COLLAPSE_CONDITION'],
    ['GROUP_MANUAL_ROW_POLICY_FIELD', 'GROUP_MANUAL_ROW_POLICIES', 'DEFAULT_GROUP_MANUAL_ROW_POLICY'],
  ]) {
    assert.match(hostSource, new RegExp(
      `${field}\\]:\\s*z\\.union\\(\\[\\.\\.\\.${list}\\]\\)\\s*`
      + `\\.default\\(${fallback}\\)\\.volatile\\(\\)`,
    ), `${field} 必须用 z.union([...${list}]).default(${fallback}).volatile()`)
  }
})

test('客户端快照的读取与相等比较覆盖三个新字段', () => {
  // attachSettingsForm 的 read() 逐字段取值，漏一个字段会让该设置永远停在默认值：
  // UI 上能改、写进 Host 也成功，但渲染层读到的还是旧值——不报错、只是不生效。
  for (const field of ['groupCollapseTiming', 'groupCollapseCondition', 'groupManualRowPolicy']) {
    assert.match(clientSettings,
      new RegExp(`${field}:\\s*value\\?\\.${field}\\s*\\?\\?\\s*DEFAULT_SETTINGS\\.${field}`),
      `attachSettingsForm 的 read() 必须读取 ${field}`)
  }
  // 比较由集中的 SETTINGS_KEYS 清单完成；三个字段都必须在清单里。
  const block = /const SETTINGS_KEYS = \[([\s\S]*?)\] as const satisfies readonly \(keyof AutoExpandSettings\)\[\]/
    .exec(clientSettings)
  assert.ok(block !== null, '必须声明带 satisfies 的 SETTINGS_KEYS 清单')
  const keys = [...block[1].matchAll(/'([^']+)'/g)].map(match => match[1])
  for (const field of ['groupCollapseTiming', 'groupCollapseCondition', 'groupManualRowPolicy']) {
    assert.ok(keys.includes(field), `SETTINGS_KEYS 必须包含 ${field}，否则该字段变化不会通知订阅者`)
  }
})

test('三个新下拉的选项顺序来自共享枚举，标签键覆盖全部取值', () => {
  // 选项顺序写死在这里会与 shared 常量漂移：Host 存的是枚举值，UI 显示的是
  // 标签；两者对不上时用户选「本轮回答完成时」却存进 'group'。
  const card = read('src/client/settings-card.tsx')
  for (const list of [
    'GROUP_COLLAPSE_TIMINGS', 'GROUP_COLLAPSE_CONDITIONS', 'GROUP_MANUAL_ROW_POLICIES',
  ]) {
    assert.match(card, new RegExp(`${list}\\.map\\(`),
      `卡片必须用共享的 ${list} 生成下拉选项，不得另写一份顺序`)
  }
  // 每个取值都必须有标签键（写错只是显示空白选项，不会报错）。
  for (const [timing, key] of [
    ['group', 'groupTimingGroup'], ['turn', 'groupTimingTurn'], ['never', 'groupTimingNever'],
  ]) {
    assert.match(card, new RegExp(`\\b${timing}:\\s*'${key}'`),
      `组级时机 ${timing} 缺少标签键 ${key}`)
  }
  for (const [condition, key] of [
    ['always', 'groupConditionAlways'], ['no-manual-rows', 'groupConditionNoManualRows'],
  ]) {
    const quoted = condition.includes('-') ? `'${condition}'` : condition
    assert.match(card, new RegExp(`${quoted}:\\s*'${key}'`),
      `组级条件 ${condition} 缺少标签键 ${key}`)
  }
  for (const [policy, key] of [
    ['collapse', 'manualRowPolicyCollapse'], ['preserve', 'manualRowPolicyPreserve'],
  ]) {
    assert.match(card, new RegExp(`\\b${policy}:\\s*'${key}'`),
      `手动行策略 ${policy} 缺少标签键 ${key}`)
  }
})

test('三个新下拉的写入口使用字段常量', () => {
  // 与「每个写入口都用字段常量」同一条理由，但这里点名三个新入口：
  // 漏掉其中一个时设置页能拨、Host 收不到，控制台依旧干净。
  const card = read('src/client/settings-card.tsx')
  for (const [field, value] of [
    ['GROUP_COLLAPSE_TIMING_FIELD', 'groupCollapseTiming'],
    ['GROUP_COLLAPSE_CONDITION_FIELD', 'groupCollapseCondition'],
    ['GROUP_MANUAL_ROW_POLICY_FIELD', 'groupManualRowPolicy'],
  ]) {
    assert.match(card, new RegExp(`applySetting\\(\\s*${field}\\s*,`),
      `写入口必须用 ${field}（字段名 ${value}）`)
    assert.match(clientSettings, new RegExp(`${field}\\s*=\\s*'${value}'`))
  }
})

test('中英文 locale 的键完整且顺序一致', async () => {
  // 顺序一致不是为了美观：两套文案并排维护，键顺序一乱就很容易在某一侧
  // 漏加或加错位置，而漏掉的键只会让界面显示空白，不报任何错。
  const { zh, en } = await import('../src/client/locales.ts')
  assert.deepEqual(Object.keys(en), Object.keys(zh),
    'zh 与 en 的键必须同名同序；顺序不一致说明某一侧漏改或插错位置')
  for (const key of Object.keys(zh)) {
    assert.ok(typeof zh[key] === 'string' && zh[key].trim().length > 0, `zh.${key} 为空`)
    assert.ok(typeof en[key] === 'string' && en[key].trim().length > 0, `en.${key} 为空`)
  }
})

test('三维收起三行的标题、描述与选项文案在两套 locale 中都齐备', async () => {
  const { zh, en } = await import('../src/client/locales.ts')
  const keys = [
    'groupTimingTitle', 'groupTimingDesc',
    'groupTimingGroup', 'groupTimingTurn', 'groupTimingNever',
    'groupConditionTitle', 'groupConditionDesc',
    'groupConditionAlways', 'groupConditionNoManualRows',
    'manualRowPolicyTitle', 'manualRowPolicyDesc',
    'manualRowPolicyCollapse', 'manualRowPolicyPreserve',
    'gatedByNeverTiming', 'gatedByNoManualRows',
  ]
  for (const key of keys) {
    assert.ok(typeof zh[key] === 'string' && zh[key].trim().length > 0, `zh 缺 ${key}`)
    assert.ok(typeof en[key] === 'string' && en[key].trim().length > 0, `en 缺 ${key}`)
  }
})

test('两种新锁定原因的文案说明为什么该项无意义', async () => {
  // 锁定没有解释时，用户只会看到一个拨不动的下拉，读作坏掉的控件。
  // 文案必须点明「没有收起事件」与「真正收起时必无手动行」。
  const { zh } = await import('../src/client/locales.ts')
  assert.match(zh.gatedByNeverTiming, /没有收起事件/,
    'never 的锁定说明必须点明没有收起事件')
  assert.match(zh.gatedByNeverTiming, /无意义/)
  assert.match(zh.gatedByNoManualRows, /(必无手动行|没有手动行)/,
    'no-manual-rows 的锁定说明必须点明真正收起时没有手动行')
  assert.match(zh.gatedByNoManualRows, /无意义/)
})

// ── 文案与三个时机取值相容（Task 2 审查路由的 spec 缺口）────────────────

test('总开关与时机描述不写死「该组结束后自动收起」', async () => {
  // `workGroupDesc` 原写「该组结束后自动收起」、`groupTimingDesc` 原写
  // 「每个操作组结束后，是否收起该组」：两者都与 `turn` / `never` 矛盾，
  // 用户选「本轮回答完成时」或「不自动收起」时描述就在撒谎。
  // 文案必须与三个取值都相容——总开关只说「按下方时机收起」，时机行只说「什么时候」。
  const { zh, en } = await import('../src/client/locales.ts')
  for (const [side, text] of [['zh.workGroupDesc', zh.workGroupDesc], ['zh.groupTimingDesc', zh.groupTimingDesc]]) {
    assert.equal(/结束后自动收起/.test(text), false,
      `${side} 不得写死「结束后自动收起」，否则与 turn / never 取值矛盾：${text}`)
  }
  for (const [side, text] of [['en.workGroupDesc', en.workGroupDesc], ['en.groupTimingDesc', en.groupTimingDesc]]) {
    assert.equal(/once (?:the group|it) ends/i.test(text), false,
      `${side} 不得写死「ends」，否则与 turn / never 取值矛盾：${text}`)
  }
  // 中性表述：总开关指向下方时机行，时机行回答「什么时候」。
  assert.match(zh.workGroupDesc, /收起时机/, 'zh.workGroupDesc 必须指向下方的收起时机')
  assert.match(zh.groupTimingDesc, /什么时候自动收起/, 'zh.groupTimingDesc 必须是「什么时候」的中性问法')
  assert.match(en.workGroupDesc, /timing/i, 'en.workGroupDesc 必须指向下方的收起时机')
  assert.match(en.groupTimingDesc, /when/i, 'en.groupTimingDesc 必须是 "when" 的中性问法')
  // 时机行不得再读成「按组结束的布尔判断」（旧文案「每个操作组结束后，是否…」）。
  assert.equal(/每个操作组结束后/.test(zh.groupTimingDesc), false,
    `zh.groupTimingDesc 不得再假定「每个操作组结束后」：${zh.groupTimingDesc}`)
  assert.equal(/是否/.test(zh.groupTimingDesc), false,
    `zh.groupTimingDesc 不得写成「是否收起」式的组级布尔判断：${zh.groupTimingDesc}`)
  assert.equal(/whether/i.test(en.groupTimingDesc), false,
    `en.groupTimingDesc 不得写成 "whether ..." 式的组级布尔判断：${en.groupTimingDesc}`)
})

test('never 的锁定说明与位置无关并点名两项无意义的设置', async () => {
  // 同一段文字被「收起条件」与「手动行处理」两行共用：说「此后的两项」
  // 时，第二条理由行上会读成「此后还有两项」，与渲染顺序不符。
  const { zh, en } = await import('../src/client/locales.ts')
  for (const [side, text] of [['zh', zh.gatedByNeverTiming], ['en', en.gatedByNeverTiming]]) {
    assert.equal(/(此后|以下|下一项|下面两项|next two|the following|below)/i.test(text), false,
      `${side} 的 never 说明必须与位置无关（不点名「此后/下一项」）：${text}`)
  }
  // 必须点名两项设置本身，用户才知道灰掉的是哪两行。
  for (const phrase of ['收起条件', '手动行处理']) {
    assert.ok(zh.gatedByNeverTiming.includes(phrase),
      `zh 的 never 说明必须点名「${phrase}」：${zh.gatedByNeverTiming}`)
  }
  for (const phrase of ['collapse condition', 'manual-row']) {
    assert.ok(en.gatedByNeverTiming.includes(phrase),
      `en 的 never 说明必须点名「${phrase}」：${en.gatedByNeverTiming}`)
  }
})

test('行级 group 时机文案澄清为「所属操作组结束时」', async () => {
  // 新增组级时机后，旧的「随操作组收起」会被误读成新设置的视觉收起时机。
  // 枚举值与判据不变，只改文案（设计文档 §7.3）。
  const { zh, en } = await import('../src/client/locales.ts')
  assert.equal(zh.timingGroup, '所属操作组结束时')
  assert.match(en.timingGroup, /process group/i, '英文必须同义，且仍指操作组')
  assert.match(en.timingGroup, /end/i, '英文必须表达「结束时」')
})

// ── 高度应用范围三档（替换旧「历史轮次也应用」布尔）─────────────────────

test('高度三档下拉来自共享枚举，标签键覆盖全部取值', async () => {
  // 顺序与取值必须来自 `GROUP_HEIGHT_MODES`；另写一份顺序会与 Host 存的枚举漂移。
  const card = read('src/client/settings-card.tsx')
  assert.match(card, /GROUP_HEIGHT_MODES\.map\(/,
    '卡片必须用共享的 GROUP_HEIGHT_MODES 生成范围选项，不得另写一份顺序')
  for (const [mode, key] of [
    ['off', 'heightModeOff'],
    ['auto-expand', 'heightModeAutoExpand'],
    ['all', 'heightModeAll'],
  ]) {
    const quoted = mode.includes('-') ? `'${mode}'` : mode
    assert.match(card, new RegExp(`${quoted}:\\s*'${key}'`),
      `高度范围 ${mode} 缺少标签键 ${key}`)
  }
  const { zh, en } = await import('../src/client/locales.ts')
  for (const key of [
    'heightModeTitle', 'heightModeDesc',
    'heightModeOff', 'heightModeAutoExpand', 'heightModeAll',
    'gatedByHeightModeOff', 'gatedByHeightModeAutoExpand',
  ]) {
    assert.ok(typeof zh[key] === 'string' && zh[key].trim().length > 0, `zh 缺 ${key}`)
    assert.ok(typeof en[key] === 'string' && en[key].trim().length > 0, `en 缺 ${key}`)
  }
})

test('旧「历史轮次也应用」文案键已删除，不保留死键假绿', async () => {
  // 三档范围下拉取代了旧布尔开关；旧键留着会让「键存在」的测试继续通过，
  // 而界面上根本没有那一行。Task 1 审查路由要求同步到新键。
  const { zh, en } = await import('../src/client/locales.ts')
  for (const key of ['heightHistoryTitle', 'heightHistoryDesc', 'heightIdle']) {
    assert.equal(Object.hasOwn(zh, key), false, `zh 不应再保留死键 ${key}`)
    assert.equal(Object.hasOwn(en, key), false, `en 不应再保留死键 ${key}`)
  }
  const card = read('src/client/settings-card.tsx')
  assert.equal(/heightHistoryTitle|heightHistoryDesc|heightIdle/.test(card), false,
    '设置卡片不得再引用旧高度文案键')
})

test('设置页不再读取旧 groupHeightHistory，范围写入口用字段常量', () => {
  // 旧布尔只允许存在于 Host schema 与迁移读取层；UI 读到它就是第二数据源。
  for (const file of [
    'src/client/settings-card.tsx',
    'src/client/settings-card-state.ts',
  ]) {
    assert.equal(/groupHeightHistory/.test(read(file)), false,
      `${file} 不得再读取旧 groupHeightHistory`)
    assert.equal(/GROUP_HEIGHT_HISTORY_FIELD/.test(read(file)), false,
      `${file} 不得再使用旧字段常量`)
  }
  const card = read('src/client/settings-card.tsx')
  assert.match(card, /applySetting\(\s*GROUP_HEIGHT_MODE_FIELD\s*,/,
    '范围下拉的写入口必须是 GROUP_HEIGHT_MODE_FIELD')
  assert.match(clientSettings, /GROUP_HEIGHT_MODE_FIELD\s*=\s*'groupHeightMode'/)
})

test('无上限描述不再说「下面的百分比」（百分比已排到它上面）', async () => {
  // 顺序调整后旧文案会指错方向：百分比现在在无上限开关**之前**。
  const { zh, en } = await import('../src/client/locales.ts')
  assert.equal(/下面的百分比/.test(zh.heightUnlimitedDesc), false,
    `zh.heightUnlimitedDesc 不得再说「下面的百分比」：${zh.heightUnlimitedDesc}`)
  assert.equal(/percentage below/i.test(en.heightUnlimitedDesc), false,
    `en.heightUnlimitedDesc 不得再说 "percentage below"：${en.heightUnlimitedDesc}`)
})

// ── P9：查看按钮的隐藏范围 ──────────────────────────────────────────────

test('隐藏范围取值列表两端一致', () => {
  /**
   * 从源码里取出某个数组字面量的成员。
   *
   * 用 `\b` 加左边界：否则短名会命中长名的后缀（与 COLLAPSE_TIMINGS 同款问题）。
   * @param {string} source - 源码文本。
   * @param {string} name - 常量名。
   * @returns {string[]} 成员列表。
   */
  const membersOf = (source, name) => {
    const block = new RegExp(`\\b${name}[^=\\n]*=\\s*\\[([^\\]]*)\\]`).exec(source)
    assert.ok(block !== null, `找不到 ${name} 的定义`)
    return [...block[1].matchAll(/'([^']+)'/g)].map(match => match[1])
  }
  assert.deepEqual(
    membersOf(read('src/client/inspect-button-scope.ts'), 'INSPECT_BUTTON_HIDE_SCOPES'),
    membersOf(hostSource, 'INSPECT_BUTTON_HIDE_SCOPES'),
    '两端必须逐字一致，否则 Host 会拒写 Client 发来的枚举值',
  )
  assert.deepEqual(membersOf(hostSource, 'INSPECT_BUTTON_HIDE_SCOPES'), ['off', 'current', 'all'],
    '顺序 = 下拉展示顺序 = 从松到紧')
})

test('隐藏范围默认值三处一致且为 all', () => {
  // 2026-11-21 按用户当前配置将默认设为「全部隐藏」。
  const hostDefault = capture(hostSource,
    /DEFAULT_INSPECT_BUTTON_HIDE_SCOPE:\s*\w+\s*=\s*'([^']+)'/, 'Host 隐藏范围默认值')
  const clientDefault = capture(read('src/client/inspect-button-scope.ts'),
    /DEFAULT_INSPECT_BUTTON_HIDE_SCOPE:\s*\w+\s*=\s*'([^']+)'/, 'Client 隐藏范围默认值')
  assert.equal(hostDefault, 'all')
  assert.equal(clientDefault, hostDefault, '判据模块与 Host 的默认值不一致')
  // 客户端快照引用上面那个常量（单一数据源），避免两处字面量漂移。
  assert.match(clientSettings,
    /inspectButtonHideScope:\s*DEFAULT_INSPECT_BUTTON_HIDE_SCOPE/,
    '客户端快照的默认值必须引用 DEFAULT_INSPECT_BUTTON_HIDE_SCOPE，避免与判据模块漂移')
})

test('schema 里隐藏范围字段用取值列表做 union', () => {
  // 用 z.string() 而非 union 时 Host 会接受任意值，写入端先坏在这里。
  assert.match(hostSource,
    /INSPECT_BUTTON_HIDE_SCOPE_FIELD\]:\s*z\.union\(\[\.\.\.INSPECT_BUTTON_HIDE_SCOPES\]\)/,
    '字段必须用 z.union([...INSPECT_BUTTON_HIDE_SCOPES])，否则 Host 会接受非法值')
})

test('客户端快照接管时把隐藏范围读进设置', () => {
  // attachSettingsForm 的 read() 逐字段取值，漏一个字段会让该设置永远停在默认值：
  // UI 上能改、写进 Host 也成功，但渲染层读到的还是旧值——不报错、只是不生效。
  const source = read('src/client/settings.ts')
  assert.match(source,
    /inspectButtonHideScope:\s*\n?\s*value\?\.inspectButtonHideScope\s*\?\?\s*DEFAULT_SETTINGS\.inspectButtonHideScope/,
    'attachSettingsForm 的 read() 必须读取 inspectButtonHideScope')
  const keys = /const SETTINGS_KEYS = \[([\s\S]*?)\] as const/.exec(source)
  assert.ok(keys !== null, 'sync 必须用共享字段键清单做浅比较')
  assert.match(keys[1], /'inspectButtonHideScope'/,
    'sync 的共享键清单必须包含 inspectButtonHideScope，否则该字段变化不会通知订阅者')
})

test('「运行中隐藏」的判据必须与工具行的展开判据同源', () => {
  // 两处调用同一个 toolRowAutoOpen：use-tool-disclosure 决定行是否展开，
  // AutoToolCallTree 决定「查看」按钮是否隐藏。各算各的会出现
  // 「行已经收起了、按钮却还藏着」这种不一致——那正是 P9 第一版的错误。
  const disclosure = read('src/client/tool/use-tool-disclosure.ts')
  const wrapper = read('src/client/tool/AutoToolCallTree.tsx')
  for (const [name, source] of [['use-tool-disclosure', disclosure], ['AutoToolCallTree', wrapper]]) {
    assert.match(source, /toolRowAutoOpen\(/, `${name} 必须调用 toolRowAutoOpen`)
    // 不允许再各自拼 autoOpenFor。只匹配「代码调用」——即缩进后的语句位置，
    // 不匹配注释与行内代码引用（如 `autoOpenFor()`）。
    assert.equal(/^\s+(?:const|return)[^\n]*autoOpenFor\(/m.test(source), false,
      `${name} 不应在代码里直接调用 autoOpenFor；一律经 toolRowAutoOpen`)
  }
  // 包裹层必须把 autoOpen（行级）传给判据，而不是 group.auto（组级）。
  assert.match(wrapper, /inspectCallFor\(\{[\s\S]*?autoOpen,/,
    'AutoToolCallTree 必须用 autoOpen（行级）而不是 group.auto（组级）作为档位判据')
})

test('四个时机的文案键在思考与工具两侧都齐备', () => {
  // 文案是唯一一处"写错不报错、只是显示空白下拉项"的地方。
  const zhSource = read('src/client/locales.ts')
  for (const key of ['timingSelf', 'timingNextCall', 'timingNextNode', 'timingGroup']) {
    const zhHits = [...zhSource.matchAll(new RegExp(`\\b${key}:`, 'g'))]
    // 中文与英文各一处。
    assert.equal(zhHits.length, 2, `${key} 应在 zh 与 en 中各出现一次，实际 ${zhHits.length}`)
  }
  // TIMING_LABEL_KEYS 必须覆盖全部四个取值。
  // 注意键可能是裸标识符（`self:`）或带引号（`'next-call':`），两种都要认。
  const cardSource = read('src/client/settings-card.tsx')
  for (const [timing, key] of [
    ['self', 'timingSelf'], ['next-call', 'timingNextCall'],
    ['next-node', 'timingNextNode'], ['group', 'timingGroup'],
  ]) {
    const quoted = timing.includes('-') ? `'${timing}'` : timing
    assert.match(cardSource, new RegExp(`${quoted}:\\s*'${key}'`),
      `TIMING_LABEL_KEYS 缺少 ${timing} → ${key}`)
  }
})

test('客户端 bundle 的 inject 声明覆盖实际依赖的服务包', () => {
  const inject = manifest.dsh?.client?.inject ?? []
  // 这些包的 client bundle 必须在它之前加载，否则服务尚未就绪。
  for (const required of [
    '@deepseek-ai/dsh-client-ui-slots',
    '@deepseek-ai/dsh-client-ui-settings',
    '@deepseek-ai/dsh-client-ui-plugin-manager',
  ]) {
    assert.ok(inject.includes(required), `dsh.client.inject 缺少 ${required}`)
  }
})

test('schemastery 在 dependencies 而不是 devDependencies', () => {
  // Host 半边是运行时 import：放 devDependencies 时本地能用、用户装完就
  // ERR_MODULE_NOT_FOUND，整个插件（含核心展开）加载失败。
  assert.ok(manifest.dependencies?.['@deepseek-ai/schemastery'] !== undefined,
    'schemastery 必须声明在 dependencies')
  assert.equal(manifest.devDependencies?.['@deepseek-ai/schemastery'], undefined,
    'schemastery 不应同时出现在 devDependencies')
})

test('engines 与克隆记录的上游版本一致', () => {
  const engines = manifest.engines?.dsh ?? ''
  const record = JSON.parse(read('spec/upstream.json'))
  const chatVersion = Object.values(record.packages ?? {})
    .map(info => info.version)
    .find(version => typeof version === 'string')
  assert.ok(chatVersion !== undefined, '上游记录里没有包版本')
  // 用 semver 判据而不是「字符串里包含 minor」：后者对 `>=0.2.2-rc.1 <0.2.3`
  // 之外的写法（例如 `<0.2.3` 被写成 `<0.2.3-rc.1`）会静默放行。
  assert.ok(satisfiesSimple(chatVersion, engines),
    `engines.dsh = "${engines}" 没有覆盖克隆时的上游版本 ${chatVersion}`)
})

test('peerDependencies 范围覆盖记录的上游版本（semver 门禁）', () => {
  // 克隆已对齐、但 peer 范围还卡在旧 minor 上时，装到新 DSH 会报 peer 冲突
  // 或静默装错版本。这里用与 `pnpm drift` 相同的判据把两者绑在一起。
  const record = JSON.parse(read('spec/upstream.json'))
  const peers = manifest.peerDependencies ?? {}
  const checked = []
  for (const [name, info] of Object.entries(record.packages ?? {})) {
    const range = peers[name]
    if (range === undefined) continue
    assert.equal(typeof info.version, 'string', `${name} 的记录版本必须是字符串`)
    assert.ok(satisfiesSimple(info.version, range),
      `${name} 的 peer 范围 ${range} 不覆盖记录版本 ${info.version}`)
    checked.push(name)
  }
  // 不能退化成 `checked.length > 0`：删掉某一条 peer 范围时，剩下的任意一条
  // 仍然能让它成立 —— 门禁于是静默缩水。这里钉死「哪些上游包确实有 peer 声明」，
  // 新增/移除 peer 都必须显式更新本清单。
  assert.deepEqual(checked.sort(), [
    '@deepseek-ai/dsh-client-locale',
    '@deepseek-ai/dsh-client-ui-chat',
    '@deepseek-ai/dsh-client-ui-conversation',
    '@deepseek-ai/dsh-client-ui-plugin-manager',
    '@deepseek-ai/dsh-client-ui-primitives',
    '@deepseek-ai/dsh-client-ui-slots',
  ], '上游记录里带 peer 声明的包集合发生变化：请同步更新本清单而不是让它静默缩水')
})

// ── 滚动跟随：CSS 契约 ──────────────────────────────────────────────────

test('group body 必须关闭浏览器滚动锚定（否则自动滚动会偶发失效）', () => {
  // 这一条是"写错不报错、只在真机上偶发失效"的典型：`.body` 若保留
  // `overflow-anchor: auto`（默认），内容在上方变高时浏览器会主动改
  // scrollTop，产生原生 scroll 事件 → `ScrollFollow.sample()` 的默认判据
  // 「scrollTop 变了 = 读者滚了」→ 把 following 关掉。而 following 为 false
  // 后只有 toBottom 能恢复，它的准入条件正是 "已在跟随"，于是死锁。
  //
  // 上游对**外层**滚动容器做了同样的事（`ChatView.module.css:36-39` 的
  // `overflow-anchor: none`），这里对齐它。详见 `spec/FIX-SCROLL.md`。
  const css = read('src/client/flow/AutoGroupSeat.module.css')
  const bodyBlock = /\.body\s*\{([^}]*)\}/.exec(css)
  assert.ok(bodyBlock !== null, '找不到 .body 规则')
  assert.match(bodyBlock[1], /overflow-anchor:\s*none/,
    '.body 必须声明 overflow-anchor: none。删掉它会让自动滚动在大段思考'
    + '展开时偶发失效，且只在真机上偶发、单测与类型检查都不会报错。')
})

// ── 高度数值与设置契约（Task 10）──────────────────────────────────────

test('高度数值判据只有一份：Host 宽容解析，写入边界与渲染层消费共享判据', () => {
  // ## 为什么 Host schema **不能**校验
  //
  // 曾经用 `z.transform` + `z.ValidationError` 拒绝 NaN / ±Infinity / 1e308 /
  // 负数。那是一次回归：schema 由 Loader 在**激活期**解析用户已经存着的设置
  // 文档，旧版本（`z.number().min(0)`）本来就把 NaN / +Infinity / 1e308 写了
  // 进去。解析抛错 → Host 半边激活失败 → `apply` 不运行 → `configForms` 接管
  // 不上 → 设置页空着，用户连改成 100 的入口都没有。
  //
  // 现在的分工：
  //  1. Host schema 宽容解析（只做类型与默认值，绝不在激活期抛错）；
  //  2. `setAutoExpandSetting` 在**乐观投影之前**拒绝新的非法高度值；
  //  3. `groupHeight()` 用同一份判据兜底，存量非法值不生成无效 CSS。
  //
  // 运行时证明在 `tests/host-lifecycle.spec.mjs`；这里只守「谁消费共享判据」。
  const host = withoutComments(hostSource)
  assert.doesNotMatch(host, /z\.transform\(/,
    'Host schema 不得在激活期校验：存量非法值会让 apply 根本不运行')
  assert.doesNotMatch(host, /new z\.ValidationError\(/,
    'Host schema 不得抛 ValidationError（激活期抛错 = 插件加载失败）')
  assert.doesNotMatch(host, /\.refine\(/,
    'schemastery 没有 refine；这里不是风格问题，是运行时会 TypeError')
  assert.match(host,
    /\[GROUP_HEIGHT_PERCENT_FIELD\]:\s*z\.number\(\)\s*\.default\(DEFAULT_GROUP_HEIGHT_PERCENT\)\s*\.volatile\(\)/,
    'Host 高度字段必须退回宽容的 z.number().default(100).volatile()')
  assert.doesNotMatch(host, /\.min\(\s*0\s*\)/,
    '不得恢复 .min(0)：-1 / -Infinity 同样是存量文档可能留下的值，会阻断激活')

  // 判据只有一份：写入边界与渲染层都 import 共享模块。
  assert.match(withoutComments(clientSettings),
    /import \{ isValidGroupHeightPercent \} from '\.\.\/shared\/group-height-validation\.ts'/,
    '写入边界必须消费共享判据，而不是再写一份有限值判断')
  assert.match(withoutComments(clientSettings), /return isValidGroupHeightPercent\(value as number\)/,
    '写入边界必须用共享判据判定新的高度值')
  assert.match(withoutComments(clientSettings),
    /if \(!isWritableSettingValue\(field, value\)\) return false/,
    'setAutoExpandSetting 必须在乐观投影之前拒绝新的非法高度值')
  assert.match(withoutComments(read('src/client/group-height.ts')),
    /import \{ isValidGroupHeightPercent \} from '\.\.\/shared\/group-height-validation\.ts'/,
    '渲染层必须消费共享判据')
})

test('高度默认值与迁移契约 Host ↔ Client 一致', () => {
  // 三处默认值分属两个 bundle，没有类型系统能串起来；写错时用户会看到
  // 「Host 说 100、客户端从 0 起步」这种只在运行时才暴露的漂移。
  const hostPercent = capture(hostSource,
    /DEFAULT_GROUP_HEIGHT_PERCENT[^=]*=\s*(\d+)/, 'Host 高度默认值')
  const clientPercent = capture(read('src/client/group-height.ts'),
    /DEFAULT_GROUP_HEIGHT_PERCENT[^=]*=\s*(\d+)/, 'Client 高度默认值')
  assert.equal(hostPercent, clientPercent, '高度百分比的默认值两端必须一致')
  assert.equal(hostPercent, '100', '100 = 官方原公式，逐像素相同')

  const hostUnlimited = capture(hostSource,
    /GROUP_HEIGHT_UNLIMITED_FIELD\]:\s*z\.boolean\(\)\.default\((true|false)\)/,
    'Host「不限制高度」默认值')
  const clientUnlimited = capture(clientSettings,
    /groupHeightUnlimited:\s*(true|false)/, 'Client「不限制高度」默认值')
  assert.equal(clientUnlimited, hostUnlimited, '「不限制高度」默认值不一致')
  assert.equal(hostUnlimited, 'false', '默认必须是不限制高度关闭')

  // 旧布尔不设 Host 默认值：只有缺省为 undefined，Client 才能区分「从未设置」。
  assert.match(hostSource, /\[GROUP_HEIGHT_HISTORY_FIELD\]:\s*z\.boolean\(\)\.volatile\(\)/,
    '旧布尔必须无默认值，仅作迁移来源')
  assert.doesNotMatch(hostSource,
    /\[GROUP_HEIGHT_HISTORY_FIELD\]:\s*z\.boolean\(\)\.default\(/,
    '旧布尔不得由 Host 默认值遮蔽迁移判别')
  // 新三档同样不设 Host 默认值，由 Client 读取时迁移。
  assert.match(hostSource,
    /\[GROUP_HEIGHT_MODE_FIELD\]:\s*z\.union\(\[\.\.\.GROUP_HEIGHT_MODES\]\)\.volatile\(\)/,
    'Host 三档字段必须允许缺省')
  assert.match(clientSettings, /groupHeightMode:\s*DEFAULT_GROUP_HEIGHT_MODE/,
    'Client 默认快照必须使用共享的三档默认值')
  assert.match(read('src/client/group-height.ts'),
    /DEFAULT_GROUP_HEIGHT_MODE:\s*GroupHeightMode\s*=\s*'off'/, '新配置默认关闭自定义高度')
  // 旧 true → all、旧 false → auto-expand、完全缺失 → 新默认 off。
  assert.match(clientSettings, /value\?\.groupHeightHistory === true \? 'all'/,
    '旧 true 必须迁移为全部应用')
  assert.match(clientSettings, /value\?\.groupHeightHistory === false \? 'auto-expand'/,
    '旧 false 必须迁移为仅自动展开')
  assert.match(clientSettings, /: DEFAULT_SETTINGS\.groupHeightMode\)/,
    '完全缺失必须使用新默认 off')
})

test('zh / en 全量 key 一致，en 用 satisfies 把漂移变成编译期错误', async () => {
  const { zh, en, SETTINGS_NS } = await import('../src/client/locales.ts')
  assert.equal(SETTINGS_NS, 'autoExpand')
  // 缺 key 时 `t()` 会回落成 key 本身，界面出现 `heightPercentTooLarge`
  // 这样的英文键名——不报错，只是文案坏掉。
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort(),
    'en 与 zh 的 key 集合必须完全一致（多一个、少一个都不行）')
  for (const key of Object.keys(zh)) {
    assert.equal(typeof zh[key], 'string', `zh.${key} 必须是字符串`)
    assert.ok(zh[key].length > 0, `zh.${key} 不能为空`)
    assert.equal(typeof en[key], 'string', `en.${key} 必须是字符串`)
    assert.ok(en[key].length > 0, `en.${key} 不能为空`)
  }
  // 编译期防火墙：`en` 少写/多写 key 时 `pnpm typecheck` 直接失败。
  assert.match(clientLocales, /as const satisfies Record<SettingsKey, string>/,
    'en 必须以 `as const satisfies Record<SettingsKey, string>` 声明')
})

test('settings.sync 的共享字段键清单按顺序覆盖十七个字段', () => {
  // 等值链写成 `a === b && c === d && …` 时，新增字段忘记扩展就会静默失去
  // 通知（UI 能改、渲染层不跟随）。共享键清单把「比较哪些字段」集中到一处。
  const block = /const SETTINGS_KEYS = \[([\s\S]*?)\] as const satisfies readonly \(keyof AutoExpandSettings\)\[\]/
    .exec(clientSettings)
  assert.ok(block !== null, '必须声明带 satisfies 的 SETTINGS_KEYS 清单')
  const keys = [...block[1].matchAll(/'([^']+)'/g)].map(match => match[1])
  assert.deepEqual(keys, [
    'groupAutoExpand',
    'groupCollapseTiming',
    'groupCollapseCondition',
    'groupManualRowPolicy',
    'reasoningAutoExpand',
    'toolAutoExpand',
    'reasoningCollapseTiming',
    'toolCollapseTiming',
    'inspectButtonHideScope',
    'commandAutoExpand',
    'commandCollapseTiming',
    'contextAutoExpand',
    'contextCollapseTiming',
    'turnNoticeAutoExpand',
    'groupHeightMode',
    'groupHeightUnlimited',
    'groupHeightPercent',
  ], '浅比较必须覆盖全部十七个设置字段（顺序即 Host 文档字段顺序）')
  assert.match(clientSettings, /SETTINGS_KEYS\.every\(/,
    'sync 必须用共享键清单做 every 比较，而不是手写等值链')
})

test('configForms 使用真实设置泛型，且不再有双重断言与死契约', () => {
  const contract = read('src/client/contract/client-services.d.ts')
  assert.match(contract, /export interface ConfigForm<T> \{/,
    'ConfigForm 必须是泛型（get<T> 的返回类型）')
  assert.match(contract, /readonly value\?: Partial<T> \| undefined/,
    'Host 设置文档可能是部分字段，快照的 value 必须声明为 Partial<T>')
  assert.match(contract, /get<T>\(entryId: string\): ConfigForm<T>/,
    'configForms.get 必须用真实泛型，而不是 Record<string, boolean>')
  assert.match(contract, /inject<Name extends keyof AutoExpandServices>\(/,
    'inject 必须声明「依赖名 → 服务」的泛型，回调作用域才能自动收窄')
  assert.doesNotMatch(contract, /AutoExpandSettingsContext/,
    '死的 AutoExpandSettingsContext 契约必须删除（它已没有任何消费方）')
  assert.doesNotMatch(withoutComments(clientSettings), /as unknown as/,
    '不得再用双重断言把注入作用域收窄成 configForms/locale')
  assert.doesNotMatch(clientSettings, /export interface ConfigFormSnapshot/,
    '不得在 settings.ts 里复制一份 ConfigForm 结构契约')
  assert.match(clientSettings,
    /configForms\.get<AutoExpandSettings>\(AUTO_EXPAND_NAMESPACE\)/,
    'configForms.get 必须传真实设置类型（AutoExpandSettings）')
  assert.match(clientSettings, /ctx\.inject\(\['configForms'\], \(scope\) =>/,
    'configForms 注入必须由泛型推导作用域')
  assert.match(clientSettings, /ctx\.inject\(\['locale'\], \(scope\) =>/,
    'locale 注入必须由泛型推导作用域')
})

test('Host apply 只在 settings 就绪后注册策略（无 get 竞态、无缺服务禁用）', () => {
  // 注释里会解释「为什么不用 ctx.get('settings')」，断言前先剥掉注释。
  const code = hostSource
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
  assert.match(code, /host\.inject\(\['settings'\]/,
    'Host 必须用 inject 声明可选依赖：get 在 apply 时刻读取，晚到就永久错过')
  assert.doesNotMatch(code, /\.get\(\s*['"]settings['"]\s*\)/,
    '不得改回 ctx.get(settings) 判空（晚到竞态）')
  assert.doesNotMatch(code, /ready\s*[:=]\s*false/,
    '缺设置服务不得禁用插件（用户裁决）')
  assert.match(code, /configure\(\{ auto: false \}, host\.fiber\)/,
    '策略必须归属本插件 fiber，否则清理时无法注销')
})

// ── 发布门禁的跨文件契约（Task 3）─────────────────────────────────────
//
// 这三条把「门禁自己也要被门禁」的清单钉住：平台模块清单、内置模块判定方式
// 与受跟踪产物清单一旦分叉，检查会静默失效而不是报错。

test('check-pack 的平台模块清单与 tsdown 构建配置逐字一致', async () => {
  // PLATFORM_MODULES 决定「哪些 import 必须保持 external」。tsdown 配置里
  // 增删一个平台模块、check-pack 没跟上时，正向断言会漏掉整个模块；反过来
  // 多列一个则会产生误报。两边必须逐字相同。
  const { PLATFORM_MODULES } = await import('../scripts/check-pack.mjs')
  const block = /const PLATFORM_MODULES = \[([\s\S]*?)\]/.exec(read('tsdown.config.ts'))
  assert.ok(block !== null, 'tsdown.config.ts 必须声明 PLATFORM_MODULES')
  const configured = [...block[1].matchAll(/'([^']+)'/g)].map(match => match[1])
  assert.ok(configured.length > 0, 'tsdown.config.ts 的 PLATFORM_MODULES 不能为空')
  assert.deepEqual([...PLATFORM_MODULES], configured,
    'check-pack 的平台模块清单必须与 tsdown.config.ts 逐字一致')
})

test('check-pack 用 node:module 的 builtinModules 判定内置模块（含 node: 前缀专用名）', () => {
  // 旧实现用 `require(["']node:([a-z/]+)["']\)` 只认带 `node:` 前缀的形式，
  // `require("fs")` 与 `require("fs/promises")` 都会被静默放行。内置模块清单
  // 必须来自 Node 自己，而不是手写几个名字。
  //
  // 反向也成立：Node 26 的 `builtinModules` 里有 `node:test` / `node:sqlite`
  // 这种**只有前缀形式**的条目，先剥前缀再 `includes()` 会认不出来。
  const source = read('scripts/check-pack.mjs')
  assert.match(source, /import \{[^}]*\bbuiltinModules\b[^}]*\} from 'node:module'/,
    '必须从 node:module 导入 builtinModules')
  assert.match(source, /builtinModules\.map\(/,
    '必须把 builtinModules 归一化成裸名集合，而不是 ad hoc 名称列表')
  assert.match(source, /replace\(\/\^node:\//,
    '必须同时接受带 node: 前缀的写法（含只在 node: 下存在的模块）')
})

// ── 发布工作流的 CSS 对照物（Task 3 修复轮）────────────────────────────
//
// `pnpm verify` 里的 `verify:css-isolation` 在**没有同级已构建插件**时按设计
// 以 compared=0 非零退出。单仓库 workspace 的 CI 因此永远红，除非工作流先真实
// 构建一个固定版本的 sibling。这两条把「必须在 verify 之前」「必须固定 SHA」
// 「必须真实构建」钉住，避免有人把步骤挪走、改回浮动 main 或伪造 CSS 产物。

test('两个发布工作流都在 pnpm verify 之前构建固定 SHA 的同级插件', () => {
  const files = ['.github/workflows/validate.yml', '.github/workflows/publish.yml']
  const pinned = []
  for (const file of files) {
    const source = read(file)
    const stepIndex = source.indexOf('- name: Build pinned sibling plugin for CSS isolation')
    assert.notEqual(stepIndex, -1,
      `${file} 必须有构建固定版本 sibling 插件的步骤，否则 CSS 隔离门禁在 CI 里恒为 compared=0`)
    const verifyIndex = source.indexOf('run: pnpm verify')
    assert.notEqual(verifyIndex, -1, `${file} 必须运行 pnpm verify`)
    assert.ok(stepIndex < verifyIndex,
      `${file} 的 sibling 构建必须在 pnpm verify 之前，否则对照物还不存在`)

    // 截出该 step 的 run 块（到下一个 step 为止）。
    const rest = source.slice(stepIndex)
    const nextStep = rest.search(/\n {6}- (?:name|uses):/)
    const block = nextStep === -1 ? rest : rest.slice(0, nextStep)
    assert.match(block, /\.\.\/dsh-smooth-stream/,
      '必须克隆到 checkout 的同级目录 ../dsh-smooth-stream（GitHub 默认 workspace 布局）')
    const sha = /\b[0-9a-f]{40}\b/.exec(block)
    assert.ok(sha !== null, '必须固定到完整 40 位 commit SHA，而不是浮动 main')
    assert.doesNotMatch(block, /--branch\s+main|checkout\s+main|refs\/heads\/main/,
      '不得使用浮动 main：对照物的类名哈希必须可复现')
    assert.match(block, /pnpm install --frozen-lockfile/, '必须真实安装依赖')
    assert.match(block, /pnpm build/, '必须真实构建')
    assert.match(block, /test -f \.\.\/dsh-smooth-stream\/lib\/client\.js/,
      '必须断言真实产物存在，而不是伪造 CSS 夹具')
    pinned.push(sha[0])
  }
  assert.equal(new Set(pinned).size, 1,
    `两个工作流必须固定到同一个 SHA：${pinned.join(', ')}`)
})

test('三个门禁脚本都在 import.meta.main 之外提供 process.argv[1] 回退', () => {
  // `engines.node` 允许 ^22.19.0 || >=24.0.0，而 `import.meta.main` 在 22.19
  // 与 24.0 上不存在：没有回退时脚本「什么都不做然后 exit 0」——门禁假绿。
  // 正确的修法是加回退，而不是把 engines 抬到只有新版才有的特性上。
  for (const file of ['scripts/check-pack.mjs', 'scripts/verify-css-isolation.mjs', 'scripts/verify-release.mjs']) {
    const source = read(file)
    assert.match(source, /typeof import\.meta\.main === 'boolean'/,
      `${file} 必须优先用 import.meta.main`)
    assert.match(source, /process\.argv\[1\]/,
      `${file} 必须在旧版 Node 上用 process.argv[1] 回退，否则门禁静默 exit 0`)
    assert.match(source, /fileURLToPath\(import\.meta\.url\)/,
      `${file} 的回退必须把入口路径解析到与 import.meta.url 同一坐标系`)
  }
})

test('verify-release 的受跟踪产物清单与 lib 实际 JS/map 一致', async () => {
  // 「逐文件 tracked」的前提是清单本身完整：新增/删除产物时若忘了同步这里，
  // 门禁会再次退化成 tracked.length>0。
  //
  // 只比较 JS/map **子集**：Task 6 会把 `lib/types/**` 声明加进
  // TRACKED_ARTIFACTS，而声明不是 `.js`/`.js.map`。若要求整个清单与 JS/map
  // 完全相等，一条必然变红的自相矛盾契约会逼人删掉声明；声明由 Task 6 的
  // 独立断言守住。
  const { TRACKED_ARTIFACTS, bundleArtifactsOf } = await import('../scripts/verify-release.mjs')
  const actual = readdirSync(join(PROJECT_ROOT, 'lib'))
    .filter(name => name.endsWith('.js') || name.endsWith('.js.map'))
    .map(name => `lib/${name}`)
    .sort()
  assert.ok(actual.length > 0, 'lib/ 下必须有构建产物')
  assert.deepEqual(bundleArtifactsOf(TRACKED_ARTIFACTS), actual,
    '受跟踪产物清单的 JS/map 子集必须与 lib/ 下的实际 JS 与 map 完全一致')
})
