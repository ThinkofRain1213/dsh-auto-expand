/**
 * 三个额外工具视图克隆（`skill` / `present` / `cordis_define`）的行为测试。
 *
 * 被测对象是 `src/client/tool/toolviews/` 下的**生产组件**：用
 * `module.registerHooks` 在加载期顶替官方 primitives 模块与 CSS Modules，
 * 再用 `react-test-renderer` 驱动真实渲染。`DisclosureRow` 的替身把
 * `open` / `expandable` / `onToggle` 暴露成可断言的宿主节点，因此能验证：
 *
 *  - 三个克隆的 `useDisclosure()` 确实来自 props 注入（未传则无法渲染，
 *    且调用次数随阶段变化：preparing 分支不调用）；
 *  - `open` 按各自的上游槽位条件（`output !== null` / `details !== ''` /
 *    `hasSource || output !== null`）门控，hook 给出 `expanded=true` 时也不越权；
 *  - 点击行调用传入 hook 的 `toggle`，再点击收起；
 *  - `inspect` 按传入渲染并原样透传回调、缺省不渲染按钮；
 *  - `cordis_define` 保留 Host/Client 页签切换、默认页签、禁用页签、输出、
 *    状态读数（idle / client-pending / running / removed / error）与准备前缀行。
 *
 * 无需真实浏览器；不修改任何既有测试或全局设置。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import React from 'react'
import TestRenderer from 'react-test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/**
 * 官方 primitives 的最小替身（`@deepseek-ai/dsh-client-ui-primitives/client`）。
 *
 * 只实现三个克隆直接使用的成员。`DisclosureRow` 忠实保留上游的两条关键
 * 语义：不可展开时不渲染可点击的切换入口；`open=false` 时不挂载 children。
 */
const PRIMITIVES_DOUBLE = `
import { createElement as h } from 'react'

export function DisclosureRow(props) {
  const { title, open, expandable, onToggle, running, collapsedContent, children } = props
  return h('div', {
    'data-testid': 'disclosure',
    'data-open': String(open === true),
    'data-expandable': String(expandable === true),
    'data-running': String(running === true),
    'data-title': title,
    'data-row-class': props.rowClassName ?? '',
    'data-title-class': props.titleClassName ?? '',
  },
    h('button', {
      type: 'button',
      'data-testid': 'disclosure-toggle',
      disabled: expandable !== true,
      onClick: expandable === true ? onToggle : undefined,
    }, title),
    h('span', { 'data-testid': 'collapsed-content' }, collapsedContent),
    open === true ? h('div', { 'data-testid': 'disclosure-content' }, children) : null,
  )
}

export function InspectButton(props) {
  return h('button', {
    type: 'button',
    'data-testid': 'inspect-button',
    'data-label': props.label,
    onClick: props.onClick,
  }, props.label)
}

export function TextShimmer(props) {
  return h('span', { 'data-testid': 'text-shimmer' }, props.children)
}

function makeIcon(name) {
  return function Icon(props) {
    return h('span', { 'data-testid': 'icon', 'data-icon': name, 'data-size': String(props.size ?? '') })
  }
}

export const IconSkillOutlineRegular = makeIcon('skill')
export const IconDeliverDocRegular = makeIcon('deliver-doc')
export const IconCodeOutlineRegular = makeIcon('code')

export function CodeBlock(props) {
  return h('pre', {
    'data-testid': 'code-block',
    'data-lang': props.lang ?? '',
    'data-code': props.code,
    'data-copy-label': props.copyLabel ?? '',
  }, props.code)
}
`

/** CSS Modules 替身：任意类名键都返回稳定字符串（保留原键便于定位）。 */
const CSS_MODULE_DOUBLE = `export default new Proxy({}, {
  get: (_, key) => (typeof key === 'string' ? 'css-' + key : undefined),
})`

registerHooks({
  /**
   * 在**加载期**顶替官方 primitives 与样式表，其余 URL 原样交给 Node。
   *
   * 保留真实的 `file:` URL 作为模块身份：替身源码需要 `import 'react'`，
   * 而 data: URL 不是层级式 base，无法解析裸 specifier。同一个 URL 只求值
   * 一次，生产组件与测试因此共享同一个替身实例。
   * @param {string} url - 已解析的模块 URL。
   * @param {object} context - 加载上下文。
   * @param {Function} nextLoad - Node 默认加载器。
   * @returns {object} 加载结果。
   */
  load(url, context, nextLoad) {
    if (url.endsWith('/dsh-client-ui-primitives/lib/client.js')
      || url.endsWith('/dsh-client-ui-primitives/lib/index.js')) {
      return { format: 'module', source: PRIMITIVES_DOUBLE, shortCircuit: true }
    }
    if (url.startsWith('file:') && url.endsWith('.module.css')) {
      return { format: 'module', source: CSS_MODULE_DOUBLE, shortCircuit: true }
    }
    return nextLoad(url, context)
  },
})

// 必须在 registerHooks 之后动态导入：静态导入的整个图在求值前就完成链接。
const { AUTO_TOOLVIEW_COMPONENTS, CordisDefineRow, PresentRow, SkillRow } = await import(
  '../src/client/tool/toolviews/index.ts'
)

/** 本地化替身：直接返回 key，断言用 key 定位文案。 */
const t = key => key

// ── 通用渲染辅助 ─────────────────────────────────────────────────────────

/**
 * 构造一个受控的 `useDisclosure` 替身：用真实 React state 保存 `expanded`，
 * `toggle` 走与外层插件 hook 相同的 `setExpanded(value => !value)` 形状，
 * 并记录每次渲染调用与每次 toggle 调用。
 *
 * 它作为普通 prop 传给克隆组件——若组件没有调用传入的 hook，`calls` 会为空、
 * `expanded` 也永远不会变化，测试会立刻失败。
 * @param {boolean} [initial] - 初始展开状态。
 * @returns {Function} 可注入 props 的 hook，附 `calls` 与 `toggleCalls` 计数。
 */
function makeDisclosure(initial = false) {
  const calls = []
  function useDisclosure() {
    const [expanded, setExpanded] = React.useState(initial)
    calls.push(expanded)
    return {
      expanded,
      setExpanded,
      toggle: () => {
        useDisclosure.toggleCalls += 1
        setExpanded(value => !value)
      },
    }
  }
  useDisclosure.calls = calls
  useDisclosure.toggleCalls = 0
  return useDisclosure
}

/**
 * 挂载一个组件。
 * @param {Function} Component - 生产组件。
 * @param {object} props - 注入 props。
 * @returns {object} `react-test-renderer` 实例。
 */
function mount(Component, props) {
  let renderer
  TestRenderer.act(() => {
    renderer = TestRenderer.create(React.createElement(Component, props))
  })
  return renderer
}

/**
 * 卸载。
 * @param {object} renderer - 渲染器。
 */
function unmount(renderer) {
  TestRenderer.act(() => { renderer.unmount() })
}

/**
 * 取替身 `DisclosureRow` 渲染出的节点。
 * @param {object} renderer - 渲染器。
 * @returns {object} 测试实例。
 */
function disclosureOf(renderer) {
  return renderer.root.findByProps({ 'data-testid': 'disclosure' })
}

/**
 * 当前是否处于展开态（替身把 `open` 原样记为 data-open）。
 * @param {object} renderer - 渲染器。
 * @returns {boolean} 是否展开。
 */
function isOpen(renderer) {
  return disclosureOf(renderer).props['data-open'] === 'true'
}

/**
 * 当前是否可展开。
 * @param {object} renderer - 渲染器。
 * @returns {boolean} 是否可展开。
 */
function isExpandable(renderer) {
  return disclosureOf(renderer).props['data-expandable'] === 'true'
}

/**
 * 模拟用户点击行标题。仅对可展开的行有效（替身与上游一样，不可展开时
 * 不绑定 onToggle）。
 * @param {object} renderer - 渲染器。
 */
function toggleRow(renderer) {
  const button = renderer.root.findByProps({ 'data-testid': 'disclosure-toggle' })
  assert.equal(button.props.disabled, false, '只有可展开的行才应能点击切换')
  TestRenderer.act(() => { button.props.onClick() })
}

/**
 * 找出全部 inspect 按钮。
 * @param {object} renderer - 渲染器。
 * @returns {object[]} 按钮测试实例。
 */
function inspectButtons(renderer) {
  return renderer.root.findAllByProps({ 'data-testid': 'inspect-button' })
}

/**
 * 点击唯一一个 inspect 按钮。
 * @param {object} renderer - 渲染器。
 */
function clickInspect(renderer) {
  const buttons = inspectButtons(renderer)
  assert.equal(buttons.length, 1, '应当恰好渲染一个 inspect 按钮')
  TestRenderer.act(() => { buttons[0].props.onClick() })
}

/**
 * 把渲染 JSON 树拼成纯文本，便于断言可见文案。
 * @param {unknown} json - `renderer.toJSON()` 的节点或子树。
 * @returns {string} 拼接文本。
 */
function textOf(json) {
  if (json === null || json === undefined) return ''
  if (typeof json === 'string' || typeof json === 'number') return String(json)
  if (Array.isArray(json)) return json.map(textOf).join('')
  return textOf(json.children)
}

/**
 * 当前渲染树里的全部文本。
 * @param {object} renderer - 渲染器。
 * @returns {string} 文本。
 */
function renderedText(renderer) {
  return textOf(renderer.toJSON())
}

// ── 夹具 ──────────────────────────────────────────────────────────────────

/**
 * `skill` 的 start 阶段块。
 * @param {object} [overrides] - 覆盖字段。
 * @returns {object} Prepared/Started 形状的块。
 */
function skillStartedBlock(overrides = {}) {
  return {
    phase: 'start',
    callId: 'call-skill',
    name: 'skill',
    turn: 1,
    step: 1,
    time: 1,
    subCalls: [],
    args: {},
    argsRaw: JSON.stringify({ name: 'demo-skill' }),
    ...overrides,
  }
}

/**
 * `skill` 的 result 阶段块。
 * @param {object} [overrides] - 覆盖字段。
 * @returns {object} ToolResultNode 形状的块。
 */
function skillResultBlock(overrides = {}) {
  return {
    kind: 'tool-result',
    seq: 2,
    time: 2,
    callId: 'call-skill',
    name: 'skill',
    args: {},
    call: { name: 'skill', argsRaw: JSON.stringify({ name: 'demo-skill' }) },
    callTime: 1,
    content: [{ type: 'text', text: '技能说明正文' }],
    isError: false,
    subCalls: [],
    ...overrides,
  }
}

/**
 * `present` 的 start 阶段块。
 * @param {object} [overrides] - 覆盖字段。
 * @returns {object} Started 形状的块。
 */
function presentStartedBlock(overrides = {}) {
  return {
    phase: 'start',
    callId: 'call-present',
    name: 'present',
    turn: 1,
    step: 1,
    time: 1,
    subCalls: [],
    args: {},
    argsRaw: JSON.stringify({ files: [{ path: 'docs/a.md' }, { path: 'docs/b.md' }] }),
    ...overrides,
  }
}

/**
 * `present` 的 result 阶段块。
 * @param {object} [overrides] - 覆盖字段。
 * @returns {object} ToolResultNode 形状的块。
 */
function presentResultBlock(overrides = {}) {
  return {
    kind: 'tool-result',
    seq: 2,
    time: 2,
    callId: 'call-present',
    name: 'present',
    args: {},
    call: { name: 'present', argsRaw: JSON.stringify({ files: [{ path: 'docs/a.md' }, { path: 'docs/b.md' }] }) },
    callTime: 1,
    content: [{ type: 'text', text: '已交付 2 个文件' }],
    isError: false,
    subCalls: [],
    ...overrides,
  }
}

/** `cordis_define` 一次完整的源码 + 用途参数。 */
const CORDIS_ARGS = {
  name: 'demo-plugin',
  purpose: '演示插件',
  code: { host: 'export const host = 1', client: 'export const client = 1' },
}

/**
 * `cordis_define` 的 start 阶段块。
 * @param {object} [overrides] - 覆盖字段。
 * @returns {object} Started 形状的块。
 */
function cordisStartedBlock(overrides = {}) {
  return {
    phase: 'start',
    callId: 'call-cordis',
    name: 'cordis_define',
    turn: 1,
    step: 1,
    time: 1,
    subCalls: [],
    args: {},
    argsRaw: JSON.stringify(CORDIS_ARGS),
    ...overrides,
  }
}

/**
 * `cordis_define` 的 result 阶段块（带满配置的 meta，供状态读数使用）。
 * @param {object} [overrides] - 覆盖字段。
 * @returns {object} ToolResultNode 形状的块。
 */
function cordisResultBlock(overrides = {}) {
  return {
    kind: 'tool-result',
    seq: 2,
    time: 2,
    callId: 'call-cordis',
    name: 'cordis_define',
    args: {},
    call: { name: 'cordis_define', argsRaw: JSON.stringify(CORDIS_ARGS) },
    callTime: 1,
    content: [{ type: 'text', text: '插件已注册' }],
    isError: false,
    meta: { pluginId: 'plugin-1', packageId: 'pkg-1' },
    subCalls: [],
    ...overrides,
  }
}

/** 一份包含 demo-plugin / pkg-1 的官方 inventory 快照（形态与上游一致）。 */
const INVENTORY = {
  rows: [{
    pluginId: 'plugin-1',
    agentId: 'session-1',
    packages: [{
      packageId: 'pkg-1',
      name: 'demo-plugin',
      purpose: '演示插件',
      hasHostHalf: true,
      hasClientHalf: true,
    }],
    activeRun: { pluginRunId: 'run-1', packageId: 'pkg-1' },
  }],
  removed: new Set(),
  read: true,
}

/** 本页已加载的 Client 半包：与 INVENTORY.activeRun 对齐 → 状态 running。 */
const LOADED = [{ pluginId: 'plugin-1', packageId: 'pkg-1', pluginRunId: 'run-1', name: 'demo-plugin', slots: [], styleCount: 0 }]

/**
 * 构造官方框架绑定的 selector hook 替身（`useInventory(selector)` 形状）。
 * @param {unknown} snapshot - 固定快照。
 * @returns {Function} 选择器 hook。
 */
function selectorHook(snapshot) {
  return selector => selector(snapshot)
}

// ── 1. 导出映射与源码契约 ────────────────────────────────────────────────

test('导出映射：三个克隆按 key 对齐，且与命名导出是同一组件引用', () => {
  assert.equal(Object.isFrozen(AUTO_TOOLVIEW_COMPONENTS), true, '导出映射应只读')
  assert.deepEqual(AUTO_TOOLVIEW_COMPONENTS.map(entry => entry.key), ['skill', 'present', 'cordis_define'])
  assert.equal(AUTO_TOOLVIEW_COMPONENTS[0].component, SkillRow)
  assert.equal(AUTO_TOOLVIEW_COMPONENTS[1].component, PresentRow)
  assert.equal(AUTO_TOOLVIEW_COMPONENTS[2].component, CordisDefineRow)
  for (const entry of AUTO_TOOLVIEW_COMPONENTS) {
    assert.equal(typeof entry.component, 'function', `${entry.key} 的 component 必须是组件函数`)
  }
})

test('源码契约：三个克隆只从 props 调用 useDisclosure，skill/present 不再持有本地展开 state', () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  const withoutComments = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  const files = [
    'src/client/tool/toolviews/SkillRow.tsx',
    'src/client/tool/toolviews/PresentRow.tsx',
    'src/client/tool/toolviews/CordisDefineRow.tsx',
  ]
  for (const file of files) {
    const source = withoutComments(read(file))
    assert.match(source, /useDisclosure\(\)/, `${file} 必须调用 props 注入的 useDisclosure()`)
    assert.doesNotMatch(source, /\buseAutoToolDisclosure\b/, `${file} 不应直接依赖插件内部 hook`)
    assert.doesNotMatch(source, /from\s+['"]@deepseek-ai\/dsh-client-ui-tool/, `${file} 不得值导入 ui-tool`)
    assert.doesNotMatch(source, /from\s+['"]@deepseek-ai\/dsh-client-ui-cordis/, `${file} 不得值导入 ui-cordis`)
  }
  for (const file of files.filter(path => !path.endsWith('CordisDefineRow.tsx'))) {
    const source = withoutComments(read(file))
    assert.doesNotMatch(source, /\buseState\s*\(/, `${file} 不得再持有本地展开 state`)
    assert.doesNotMatch(source, /\buseCallback\s*\(/, `${file} 不再需要本地 toggle 回调`)
  }
  // cordis_define 的 selectedSource 页签状态仍是组件本地 state。
  assert.match(withoutComments(read('src/client/tool/toolviews/CordisDefineRow.tsx')), /useState<SourceTab>\(/)
})

// ── 2. SkillRow ──────────────────────────────────────────────────────────

test('skill preparing：不调用展开 hook、不可展开、不渲染 inspect、保留准备文案', () => {
  const useDisclosure = makeDisclosure(true)
  let inspected = 0
  const renderer = mount(SkillRow, {
    phase: 'preparing',
    block: { phase: 'preparing', callId: 'call-skill', name: 'skill', turn: 1, step: 1, time: 1, subCalls: [], args: {} },
    callId: 'call-skill',
    toolName: 'skill',
    useDisclosure,
    inspect: () => { inspected += 1 },
    t,
  })
  assert.equal(useDisclosure.calls.length, 0, 'preparing 分支不应调用 useDisclosure')
  const root = renderer.root.findByProps({ 'data-tool': 'skill' })
  assert.equal(root.props['data-state'], 'preparing')
  assert.equal(isOpen(renderer), false)
  assert.equal(isExpandable(renderer), false)
  assert.equal(disclosureOf(renderer).props['data-running'], 'true')
  assert.equal(renderer.root.findByProps({ 'data-testid': 'disclosure-toggle' }).props.disabled, true)
  assert.match(renderedText(renderer), /row\.preparing/)
  assert.match(renderedText(renderer), /row\.title/)
  assert.equal(inspectButtons(renderer).length, 0, 'preparing 不渲染 inspect 按钮')
  assert.equal(inspected, 0)
  unmount(renderer)
})

test('skill start：无 output → hook 即使 expanded=true 也不展开（槽位门控）', () => {
  const useDisclosure = makeDisclosure(true)
  const renderer = mount(SkillRow, {
    phase: 'start',
    block: skillStartedBlock(),
    callId: 'call-skill',
    toolName: 'skill',
    useDisclosure,
    inspect: () => {},
    t,
  })
  assert.equal(useDisclosure.calls.at(-1), true, '传入 hook 已被调用且返回 expanded=true')
  assert.equal(isExpandable(renderer), false, '无 output 时 expandable=false')
  assert.equal(isOpen(renderer), false, 'open = expanded && expandable 必须被门控')
  assert.equal(renderer.root.findByProps({ 'data-testid': 'disclosure-toggle' }).props.disabled, true)
  assert.equal(inspectButtons(renderer).length, 0)
  assert.match(renderedText(renderer), /row\.running/, 'running 状态文案保留')
  unmount(renderer)
})

test('skill result：初始折叠 → 点击调用传入 hook 的 toggle → 展开显示说明与 inspect → 再点收起', () => {
  const useDisclosure = makeDisclosure(false)
  let inspected = 0
  const renderer = mount(SkillRow, {
    phase: 'result',
    block: skillResultBlock(),
    callId: 'call-skill',
    toolName: 'skill',
    useDisclosure,
    inspect: () => { inspected += 1 },
    t,
  })
  assert.equal(useDisclosure.calls.at(-1), false, '初始 expanded 来自传入 hook')
  assert.equal(isExpandable(renderer), true)
  assert.equal(isOpen(renderer), false)
  assert.match(renderedText(renderer), /demo-skill/)
  assert.doesNotMatch(renderedText(renderer), /技能说明正文/, '折叠时不挂载展开内容')
  assert.equal(inspectButtons(renderer).length, 0)

  toggleRow(renderer)
  assert.equal(useDisclosure.toggleCalls, 1, '点击行必须调用传入 hook 的 toggle')
  assert.equal(useDisclosure.calls.at(-1), true, '重渲染后 hook 返回 expanded=true')
  assert.equal(isOpen(renderer), true)
  assert.match(renderedText(renderer), /技能说明正文/)
  assert.equal(inspectButtons(renderer).length, 1)
  assert.equal(inspectButtons(renderer)[0].props['data-label'], 'row.inspect')
  clickInspect(renderer)
  assert.equal(inspected, 1, 'inspect 回调必须原样透传')

  toggleRow(renderer)
  assert.equal(useDisclosure.toggleCalls, 2)
  assert.equal(isOpen(renderer), false)
  assert.equal(inspectButtons(renderer).length, 0)
  unmount(renderer)
})

test('skill result：hook 初始 expanded=true 时直接打开；缺省 inspect 不渲染按钮；空结果不可展开', () => {
  const openHook = makeDisclosure(true)
  const openRenderer = mount(SkillRow, {
    phase: 'result',
    block: skillResultBlock(),
    callId: 'call-skill',
    toolName: 'skill',
    useDisclosure: openHook,
    t,
  })
  assert.equal(isOpen(openRenderer), true, 'expanded=true 且有 output → 初始即展开')
  assert.equal(isExpandable(openRenderer), true)
  assert.match(renderedText(openRenderer), /技能说明正文/)
  assert.equal(inspectButtons(openRenderer).length, 0, 'inspect 缺省时不渲染按钮')
  unmount(openRenderer)

  const emptyHook = makeDisclosure(true)
  const emptyRenderer = mount(SkillRow, {
    phase: 'result',
    block: skillResultBlock({ content: [] }),
    callId: 'call-skill',
    toolName: 'skill',
    useDisclosure: emptyHook,
    t,
  })
  assert.equal(emptyHook.calls.at(-1), true)
  assert.equal(isExpandable(emptyRenderer), false, '空结果 output === null')
  assert.equal(isOpen(emptyRenderer), false, 'empty 且 expanded=true 也不打开')
  unmount(emptyRenderer)
})

test('skill：error / stopped 状态文案与首行错误摘要保持上游行为', () => {
  const errorHook = makeDisclosure(true)
  const errorRenderer = mount(SkillRow, {
    phase: 'result',
    block: skillResultBlock({ content: [{ type: 'text', text: '第一行错误\n第二行详情' }], isError: true }),
    callId: 'call-skill',
    toolName: 'skill',
    useDisclosure: errorHook,
    t,
  })
  assert.match(renderedText(errorRenderer), /row\.failed/)
  assert.match(renderedText(errorRenderer), /第二行详情/)
  assert.equal(isOpen(errorRenderer), true)
  unmount(errorRenderer)

  const stoppedHook = makeDisclosure(false)
  const stoppedRenderer = mount(SkillRow, {
    phase: 'result',
    block: skillResultBlock({ content: [], isError: true, error: { name: 'SkillError', code: 'interrupted' } }),
    callId: 'call-skill',
    toolName: 'skill',
    useDisclosure: stoppedHook,
    t,
  })
  assert.match(renderedText(stoppedRenderer), /row\.stopped/, 'stopped 摘要用专用文案')
  assert.equal(isExpandable(stoppedRenderer), true, '空 content 但有 error → 仍回退到 error code 文本')
  assert.equal(isOpen(stoppedRenderer), false)
  assert.doesNotMatch(renderedText(stoppedRenderer), /SkillError: interrupted/, '折叠时不挂载错误回退文本')
  toggleRow(stoppedRenderer)
  assert.equal(isOpen(stoppedRenderer), true)
  assert.match(renderedText(stoppedRenderer), /SkillError: interrupted/, '展开后显示 error code 回退文本')
  unmount(stoppedRenderer)
})

// ── 3. PresentRow ────────────────────────────────────────────────────────

test('present preparing：不调用展开 hook、不可展开、不渲染 inspect、保留准备文案', () => {
  const useDisclosure = makeDisclosure(true)
  let inspected = 0
  const renderer = mount(PresentRow, {
    phase: 'preparing',
    block: { phase: 'preparing', callId: 'call-present', name: 'present', turn: 1, step: 1, time: 1, subCalls: [], args: {} },
    callId: 'call-present',
    toolName: 'present',
    useDisclosure,
    inspect: () => { inspected += 1 },
    t,
  })
  assert.equal(useDisclosure.calls.length, 0, 'preparing 分支不应调用 useDisclosure')
  const root = renderer.root.findByProps({ 'data-tool': 'present' })
  assert.equal(root.props['data-state'], 'preparing')
  assert.equal(root.props['aria-label'], 'row.preparing')
  assert.equal(isOpen(renderer), false)
  assert.equal(isExpandable(renderer), false)
  assert.equal(disclosureOf(renderer).props['data-running'], 'true')
  assert.equal(renderer.root.findByProps({ 'data-testid': 'disclosure-toggle' }).props.disabled, true)
  assert.equal(inspectButtons(renderer).length, 0)
  assert.equal(inspected, 0)
  unmount(renderer)
})

test('present start：无 details → hook 即使 expanded=true 也不展开；摘要展示状态与文件路径', () => {
  const useDisclosure = makeDisclosure(true)
  const renderer = mount(PresentRow, {
    phase: 'start',
    block: presentStartedBlock(),
    callId: 'call-present',
    toolName: 'present',
    useDisclosure,
    inspect: () => {},
    t,
  })
  assert.equal(useDisclosure.calls.at(-1), true, '传入 hook 已被调用且返回 expanded=true')
  assert.equal(isExpandable(renderer), false, 'start 阶段 details 为空 → 不可展开')
  assert.equal(isOpen(renderer), false, 'open = expanded && details !== "" 必须被门控')
  assert.equal(renderer.root.findByProps({ 'data-testid': 'disclosure-toggle' }).props.disabled, true)
  assert.match(renderedText(renderer), /row\.running/)
  assert.match(renderedText(renderer), /docs\/a\.md, docs\/b\.md/)
  assert.equal(inspectButtons(renderer).length, 0)
  unmount(renderer)
})

test('present result：初始折叠 → 点击调用传入 hook 的 toggle → 展开显示输出与 inspect → 再点收起', () => {
  const useDisclosure = makeDisclosure(false)
  let inspected = 0
  const renderer = mount(PresentRow, {
    phase: 'result',
    block: presentResultBlock(),
    callId: 'call-present',
    toolName: 'present',
    useDisclosure,
    inspect: () => { inspected += 1 },
    t,
  })
  assert.equal(useDisclosure.calls.at(-1), false, '初始 expanded 来自传入 hook')
  assert.equal(isExpandable(renderer), true)
  assert.equal(isOpen(renderer), false)
  assert.match(renderedText(renderer), /row\.ok/)
  assert.match(renderedText(renderer), /docs\/a\.md, docs\/b\.md/)
  assert.doesNotMatch(renderedText(renderer), /已交付 2 个文件/, '折叠时不挂载输出正文')
  assert.equal(inspectButtons(renderer).length, 0)

  toggleRow(renderer)
  assert.equal(useDisclosure.toggleCalls, 1, '点击行必须调用传入 hook 的 toggle')
  assert.equal(useDisclosure.calls.at(-1), true)
  assert.equal(isOpen(renderer), true)
  assert.match(renderedText(renderer), /已交付 2 个文件/)
  assert.equal(inspectButtons(renderer).length, 1)
  assert.equal(inspectButtons(renderer)[0].props['data-label'], 'row.inspect')
  clickInspect(renderer)
  assert.equal(inspected, 1, 'inspect 回调必须原样透传')

  toggleRow(renderer)
  assert.equal(useDisclosure.toggleCalls, 2)
  assert.equal(isOpen(renderer), false)
  assert.doesNotMatch(renderedText(renderer), /已交付 2 个文件/)
  unmount(renderer)
})

test('present result：hook 初始展开直接打开；inspect 缺省不渲染；error / stopped 文案与错误回退保留', () => {
  const openHook = makeDisclosure(true)
  const openRenderer = mount(PresentRow, {
    phase: 'result',
    block: presentResultBlock(),
    callId: 'call-present',
    toolName: 'present',
    useDisclosure: openHook,
    t,
  })
  assert.equal(isOpen(openRenderer), true, 'expanded=true 且有 details → 初始即展开')
  assert.match(renderedText(openRenderer), /已交付 2 个文件/)
  assert.equal(inspectButtons(openRenderer).length, 0, 'inspect 缺省时不渲染按钮')
  unmount(openRenderer)

  const errorHook = makeDisclosure(true)
  const errorRenderer = mount(PresentRow, {
    phase: 'result',
    block: presentResultBlock({ content: [], isError: true, error: { name: 'DeliverError', code: 'E_DENIED' } }),
    callId: 'call-present',
    toolName: 'present',
    useDisclosure: errorHook,
    t,
  })
  assert.equal(isExpandable(errorRenderer), true, '失败时 details 回退到 name: code，仍可展开')
  assert.equal(isOpen(errorRenderer), true)
  assert.match(renderedText(errorRenderer), /DeliverError: E_DENIED/)
  assert.doesNotMatch(renderedText(errorRenderer), /已交付 2 个文件/)
  unmount(errorRenderer)

  const stoppedHook = makeDisclosure(false)
  const stoppedRenderer = mount(PresentRow, {
    phase: 'result',
    block: presentResultBlock({ content: [], isError: true, error: { name: 'DeliverError', code: 'interrupted' } }),
    callId: 'call-present',
    toolName: 'present',
    useDisclosure: stoppedHook,
    t,
  })
  assert.match(renderedText(stoppedRenderer), /row\.stopped/, 'interrupted 用 stopped 文案')
  assert.equal(isExpandable(stoppedRenderer), true, 'interrupted 回退文本仍可展开')
  assert.equal(isOpen(stoppedRenderer), false, '未展开时 open 跟随 hook')
  unmount(stoppedRenderer)
})

// ── 4. CordisDefineRow ───────────────────────────────────────────────────

/**
 * 构造 `cordis_define` 的注入 props。
 * @param {'preparing'|'start'|'result'} phase - 阶段。
 * @param {object} block - 调用块。
 * @param {object} [overrides] - 覆盖字段。
 * @returns {object} props。
 */
function cordisProps(phase, block, overrides = {}) {
  return {
    phase,
    block,
    callId: block.callId,
    toolName: 'cordis_define',
    useDisclosure: makeDisclosure(),
    useInventory: selectorHook(INVENTORY),
    useLoaded: selectorHook(LOADED),
    inspect: undefined,
    t,
    ...overrides,
  }
}

test('cordis_define preparing：保留准备前缀行，不调用 disclosure、不可展开、无 inspect', () => {
  const useDisclosure = makeDisclosure(true)
  let inspected = 0
  const renderer = mount(CordisDefineRow, cordisProps(
    'preparing',
    { phase: 'preparing', callId: 'call-cordis', name: 'cordis_define', turn: 1, step: 1, time: 1, subCalls: [], args: {} },
    { useDisclosure, inspect: () => { inspected += 1 } },
  ))
  assert.equal(useDisclosure.calls.length, 0, 'preparing 分支不应调用 useDisclosure')
  const root = renderer.root.findByProps({ 'data-tool': 'cordis_define' })
  assert.equal(root.props['data-state'], 'preparing')
  assert.equal(root.props['aria-label'], 'a11y.preparing')
  const row = disclosureOf(renderer)
  assert.equal(row.props['data-title'], 'row.defineTitle')
  assert.equal(row.props['data-open'], 'false')
  assert.equal(row.props['data-expandable'], 'false')
  assert.equal(row.props['data-running'], 'true')
  assert.equal(renderer.root.findByProps({ 'data-testid': 'disclosure-toggle' }).props.disabled, true)
  assert.equal(inspectButtons(renderer).length, 0)
  assert.equal(inspected, 0)
  unmount(renderer)
})

test('cordis_define：hook 初始展开 → 默认 Client 页签、源码/输出/inspect 可见；Host 页签可切换且跨收起保留', () => {
  const useDisclosure = makeDisclosure(true)
  let inspected = 0
  const renderer = mount(CordisDefineRow, cordisProps('result', cordisResultBlock(), {
    useDisclosure,
    inspect: () => { inspected += 1 },
  }))
  assert.equal(useDisclosure.calls.at(-1), true, '初始 expanded 来自传入 hook')
  const root = renderer.root.findByProps({ 'data-tool': 'cordis_define' })
  assert.equal(root.props['data-state'], 'ok')
  assert.equal(root.props['data-cordis-plugin-id'], 'plugin-1')
  assert.equal(root.props['data-cordis-package-id'], 'pkg-1')
  assert.equal(root.props['data-cordis-status'], 'running')
  assert.equal(root.props['data-terminal'], undefined)
  assert.equal(isOpen(renderer), true)

  const collapsedText = renderedText(renderer)
  assert.match(collapsedText, /demo-plugin/)
  assert.match(collapsedText, /演示插件/)
  assert.match(collapsedText, /status\.running/)
  assert.match(collapsedText, /插件已注册/)
  assert.match(collapsedText, /panel\.hint/, '带 pluginId 时展示面板提示')

  let tabs = renderer.root.findAllByProps({ role: 'tab' })
  assert.equal(tabs.length, 2)
  assert.equal(tabs[0].props['aria-selected'], true, 'Client 有源码时默认选 Client')
  assert.equal(tabs[1].props['aria-selected'], false)
  assert.equal(renderer.root.findAllByProps({ 'data-testid': 'code-block' })[0].props['data-code'], 'export const client = 1')

  TestRenderer.act(() => { tabs[1].props.onClick() })
  tabs = renderer.root.findAllByProps({ role: 'tab' })
  assert.equal(tabs[0].props['aria-selected'], false)
  assert.equal(tabs[1].props['aria-selected'], true, '点击 Host 页签后切到 Host')
  assert.equal(renderer.root.findAllByProps({ 'data-testid': 'code-block' })[0].props['data-code'], 'export const host = 1')
  assert.equal(isOpen(renderer), true, '切换页签不影响展开状态')

  assert.equal(inspectButtons(renderer).length, 1)
  assert.equal(inspectButtons(renderer)[0].props['data-label'], 'action.inspect')
  clickInspect(renderer)
  assert.equal(inspected, 1, 'inspect 回调必须原样透传')

  toggleRow(renderer)
  assert.equal(useDisclosure.toggleCalls, 1)
  assert.equal(isOpen(renderer), false, '点击行调用传入 hook 的 toggle 后收起')
  assert.equal(renderer.root.findAllByProps({ role: 'tab' }).length, 0, '收起后不渲染展开内容')
  assert.equal(inspectButtons(renderer).length, 0)

  toggleRow(renderer)
  assert.equal(isOpen(renderer), true)
  tabs = renderer.root.findAllByProps({ role: 'tab' })
  assert.equal(tabs[1].props['aria-selected'], true, '再次展开保留本地 Host 页签选择')
  assert.equal(renderer.root.findAllByProps({ 'data-testid': 'code-block' })[0].props['data-code'], 'export const host = 1')
  unmount(renderer)
})

test('cordis_define：无源码/无输出时 expandable=false，hook 已展开也不打开；保留名称与缺省用途文案', () => {
  const useDisclosure = makeDisclosure(true)
  const renderer = mount(CordisDefineRow, cordisProps(
    'start',
    cordisStartedBlock({ argsRaw: JSON.stringify({ name: 'no-code' }) }),
    { useDisclosure, inspect: () => {} },
  ))
  assert.equal(useDisclosure.calls.at(-1), true, '传入 hook 已被调用且返回 expanded=true')
  assert.equal(isExpandable(renderer), false, '无源码且无输出 → expandable=false')
  assert.equal(isOpen(renderer), false, 'expanded=true 也不能越过 expandable 门控')
  assert.equal(renderer.root.findByProps({ 'data-testid': 'disclosure-toggle' }).props.disabled, true)
  assert.match(renderedText(renderer), /no-code/)
  assert.match(renderedText(renderer), /purpose\.missing/)
  assert.match(renderedText(renderer), /a11y\.defining/, 'running 状态的隐藏播报保留')
  assert.equal(inspectButtons(renderer).length, 0)
  unmount(renderer)
})

test('cordis_define：仅 Host 源码时默认 Host 且 Client 页签禁用；仅输出也可展开且不渲染源码页签', () => {
  const hostHook = makeDisclosure(false)
  const hostRenderer = mount(CordisDefineRow, cordisProps(
    'start',
    cordisStartedBlock({ argsRaw: JSON.stringify({ name: 'host-only', purpose: '只有 Host', code: { host: 'const h = 1' } }) }),
    { useDisclosure: hostHook },
  ))
  assert.equal(isExpandable(hostRenderer), true)
  assert.equal(isOpen(hostRenderer), false)
  assert.equal(hostRenderer.root.findAllByProps({ role: 'tab' }).length, 0, '折叠时不渲染页签')
  toggleRow(hostRenderer)
  assert.equal(hostHook.toggleCalls, 1, '点击行必须调用传入 hook 的 toggle')
  assert.equal(isOpen(hostRenderer), true)
  const tabs = hostRenderer.root.findAllByProps({ role: 'tab' })
  assert.equal(tabs.length, 2)
  assert.equal(tabs[0].props.disabled, true, 'Client 无源码 → 页签禁用')
  assert.equal(tabs[0].props['aria-selected'], false)
  assert.equal(tabs[1].props.disabled, false)
  assert.equal(tabs[1].props['aria-selected'], true, 'Client 不可用时默认选 Host')
  assert.equal(hostRenderer.root.findAllByProps({ 'data-testid': 'code-block' })[0].props['data-code'], 'const h = 1')
  assert.match(renderedText(hostRenderer), /a11y\.defining/)
  unmount(hostRenderer)

  const outputHook = makeDisclosure(true)
  const outputRenderer = mount(CordisDefineRow, cordisProps(
    'result',
    cordisResultBlock({
      call: { name: 'cordis_define', argsRaw: JSON.stringify({ name: 'only-output' }) },
      content: [{ type: 'text', text: '定义输出正文' }],
    }),
    { useDisclosure: outputHook },
  ))
  assert.equal(isExpandable(outputRenderer), true, '无源码但有 output → 可展开')
  assert.equal(isOpen(outputRenderer), true, 'hook 初始展开直接生效')
  assert.match(renderedText(outputRenderer), /定义输出正文/)
  assert.match(renderedText(outputRenderer), /body\.output/)
  assert.equal(outputRenderer.root.findAllByProps({ role: 'tab' }).length, 0, '无源码时不渲染源码页签')
  assert.equal(inspectButtons(outputRenderer).length, 0, 'inspect 缺省不渲染按钮')
  unmount(outputRenderer)
})

test('cordis_define：保留 removed / client-pending / error 状态读数与错误摘要', () => {
  const removedInventory = { rows: [], removed: new Set(['plugin-1']), read: true }
  const removedRenderer = mount(CordisDefineRow, cordisProps('result', cordisResultBlock(), {
    useDisclosure: makeDisclosure(false),
    useInventory: selectorHook(removedInventory),
  }))
  let root = removedRenderer.root.findByProps({ 'data-tool': 'cordis_define' })
  assert.equal(root.props['data-cordis-status'], 'removed')
  assert.equal(root.props['data-terminal'], true, 'removed 标记为 terminal（灰显）')
  assert.match(renderedText(removedRenderer), /status\.removed/)
  unmount(removedRenderer)

  const pendingRenderer = mount(CordisDefineRow, cordisProps('result', cordisResultBlock(), {
    useDisclosure: makeDisclosure(false),
    useLoaded: selectorHook([]),
  }))
  root = pendingRenderer.root.findByProps({ 'data-tool': 'cordis_define' })
  assert.equal(root.props['data-cordis-status'], 'client-pending', 'Host 运行中但本页未加载 Client 半包')
  assert.match(renderedText(pendingRenderer), /status\.clientPending/)
  unmount(pendingRenderer)

  const errorHook = makeDisclosure(false)
  const errorRenderer = mount(CordisDefineRow, cordisProps('result', cordisResultBlock({
    content: [{ type: 'text', text: '第一行错误\n第二行详情' }],
    isError: true,
  }), {
    useDisclosure: errorHook,
    inspect: () => {},
  }))
  root = errorRenderer.root.findByProps({ 'data-tool': 'cordis_define' })
  assert.equal(root.props['data-state'], 'error')
  assert.match(renderedText(errorRenderer), /a11y\.failed/, '失败状态保留隐藏播报')
  assert.match(renderedText(errorRenderer), /第一行错误/)
  assert.equal(isExpandable(errorRenderer), true, '失败且有输出 → 可展开')
  assert.equal(isOpen(errorRenderer), false, '未展开时内容（含第二行）不挂载')
  assert.doesNotMatch(renderedText(errorRenderer), /第二行详情/)
  toggleRow(errorRenderer)
  assert.equal(errorHook.toggleCalls, 1)
  assert.equal(isOpen(errorRenderer), true)
  assert.match(renderedText(errorRenderer), /第二行详情/)
  assert.equal(inspectButtons(errorRenderer).length, 1, '传入 inspect 时错误行也保留按钮')
  unmount(errorRenderer)
})
