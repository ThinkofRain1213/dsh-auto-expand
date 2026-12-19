/**
 * 4 个行级披露克隆（context / system-prompt / turn-trigger / model-retry）的行为测试。
 *
 * 走**真实组件 + 真实 row-disclosure hook**，只替换宿主专属模块（与
 * `disclosure-reset.spec.mjs` / `assistant-composition.spec.mjs` 相同的
 * `module.registerHooks` 加载期桩）：
 *   - `@deepseek-ai/dsh-client-ui-primitives/client`：DisclosureRow 把生产组件
 *     传入的 `open` / `onToggle` / `collapsedContent` / `children` 原样落到宿主
 *     节点上；图标、JsonBlock、InspectButton 用最小替身；
 *   - `@deepseek-ai/dsh-client-store`：`settings.ts` 在模块加载期要用的
 *     `createSnapshotStore`；
 *   - CSS Modules：任意键返回稳定类名的 Proxy。
 *
 * 自动展开的判据全部由生产组件内部真实的
 * `useAutoGroupRowDisclosure` / `useAutoTurnNoticeDisclosure` 计算，
 * 测试只提供最小 `GroupOpenContext` / `TurnAutoOpenContext` Provider 并读写
 * 生产 `settingsSource`。因此若克隆组件没有调用 hook、或没有把 hook 的结果
 * 接到 `DisclosureRow.open` / 按钮 `aria-expanded`，这些测试会直接失败。
 *
 * 覆盖：
 *   - context：默认关、开启后随活跃组展开、历史组/组收起/无 Provider 折叠、
 *     下一条操作出现（anchor 前移）收起、切到 group 时机保持展开、
 *     single tool-block 不可展开（open/expandable 均为 false）、手动 toggle 覆盖、
 *     opaque/notice 正文与未知块 fallback、producer 摘要；
 *   - system-prompt：默认关、开启后活跃组展开、历史组/无 Provider 折叠、
 *     手动 toggle 覆盖、opaque 与 section 正文/标题/来源摘要；
 *   - turn-trigger：当前轮自动展开、按钮 aria-expanded/aria-controls 与正文联动、
 *     历史轮/无 Provider/关闭开关折叠、手动点击仍可覆盖、compact 分支不可展开；
 *   - model-retry：当前轮自动展开、历史轮/无 Provider/关闭开关折叠、手动 toggle
 *     覆盖并显示详情、inspectRequest 透传与 InspectButton 显隐、
 *     inFlight/failed/grouped/running 派生、倒计时 effect 仅 active 时启动与清理。
 */
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { after, afterEach, test } from 'node:test'
import React from 'react'
import TestRenderer from 'react-test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/**
 * 倒计时 effect 的 `window` 替身。
 *
 * Node 没有 `window`；`ModelRetryItem` 的 effect 在 `active`（retryState ===
 * 'scheduled'）时会调用 `window.setInterval` / `window.clearInterval`。这里
 * 用不会真正触发回调的假句柄记录调度与清理，既覆盖 effect 的接线，又不会
 * 留下真实定时器拖住测试进程。
 */
const scheduledIntervals = []
const clearedIntervals = []
const previousWindow = globalThis.window
globalThis.window = {
  setInterval(handler, ms) {
    const handle = { handler, ms }
    scheduledIntervals.push(handle)
    return handle
  },
  clearInterval(handle) {
    clearedIntervals.push(handle)
  },
}

after(() => {
  if (previousWindow === undefined) delete globalThis.window
  else globalThis.window = previousWindow
})

/** 官方 store 包的最小替身（与 disclosure-reset.spec.mjs 一致）。 */
const STORE_DOUBLE = `export function createSnapshotStore(init) {
  let value = init
  const listeners = new Set()
  const notify = () => { for (const listener of [...listeners]) listener() }
  return {
    getSnapshot: () => value,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    set: (next) => { value = next; notify() },
    update: (mutator) => { const draft = structuredClone(value); mutator(draft); value = draft; notify() },
  }
}`

/** 官方 UI primitives 的最小替身：只导出克隆组件真正用到的符号。 */
const PRIMITIVES_DOUBLE = `import { createElement } from 'react'
export function DisclosureRow(props) {
  return createElement(
    'div',
    {
      'data-testid': 'disclosure-row',
      'data-open': props.open ? 'true' : 'false',
      onClick: props.onToggle,
    },
    props.icon,
    props.collapsedContent,
    // 与官方一致：只有 open 时才渲染 children（open && children）。
    props.open ? props.children : null,
  )
}
export function InspectButton({ label, onClick }) {
  return createElement('button', { 'data-testid': 'inspect-button', onClick }, label)
}
export function JsonBlock(props) {
  return createElement('pre', { 'data-testid': 'json-block' }, props.label)
}
export function ReferenceIconRegular(props) {
  return createElement('span', { 'data-testid': 'reference-icon', 'data-kind': props.kind })
}
function icon(name) {
  return function Icon() { return createElement('span', { 'data-icon': name }) }
}
export const IconWarningOutlineRegular = icon('warning')
export const IconWifiOffOutlineRegular = icon('wifi-off')
export const IconWifiOutlineRegular = icon('wifi')
export const IconBrowseOutlineRegular = icon('browse')
export const IconContextInjectionOutlineRegular = icon('context')
export const IconPlayOutlineRegular = icon('play')
export const IconGoalOutlineRegular = icon('goal')
export const IconPaperPlaneOutlineRegular = icon('paper-plane')
export const IconAgentsOutlineRegular = icon('agents')
export const IconBranchOutlineRegular = icon('branch')
export const IconGlobeOutlineRegular = icon('globe')
export const IconClockOutlineRegular = icon('clock')
export const IconTerminalOutlineRegular = icon('terminal')
export const IconCordisPluginOutlineRegular = icon('plugin')
export const IconChevronDownOutlineRegular = icon('chevron')
`

/** CSS Modules 的最小替身：任意键都返回稳定类名。 */
const CSS_MODULE_DOUBLE = `export default new Proxy({}, {
  get: (_, key) => (typeof key === 'string' ? 'css-' + key : undefined),
})`

registerHooks({
  /**
   * 用内联源码顶替宿主专属模块的加载结果；其余 URL 原样交给 Node。
   * @param {string} url - 已完成解析的模块 URL。
   * @param {object} context - 加载上下文。
   * @param {Function} nextLoad - Node 的默认加载器。
   * @returns {object} 加载结果。
   */
  load(url, context, nextLoad) {
    if (url.endsWith('/dsh-client-ui-primitives/lib/client.js')
      || url.endsWith('/dsh-client-ui-primitives/lib/index.js')) {
      return { format: 'module', source: PRIMITIVES_DOUBLE, shortCircuit: true }
    }
    if (url.endsWith('/dsh-client-store/lib/index.js')) {
      return { format: 'module', source: STORE_DOUBLE, shortCircuit: true }
    }
    if (url.startsWith('file:') && url.endsWith('.module.css')) {
      return { format: 'module', source: CSS_MODULE_DOUBLE, shortCircuit: true }
    }
    return nextLoad(url, context)
  },
})

// 必须在 `registerHooks` 之后动态导入：静态导入的整个图在求值前就完成链接。
const { DisclosureRow } = await import('@deepseek-ai/dsh-client-ui-primitives/client')
const { settingsSource, DEFAULT_SETTINGS } = await import('../src/client/settings.ts')
const { GroupOpenContext } = await import('../src/client/group-open-context.ts')
const { TurnAutoOpenContext } = await import('../src/client/turn-auto-open-context.ts')
const { AutoContextNodeView } = await import('../src/client/rows/AutoContextNodeView.tsx')
const { AutoSystemPromptNodeView } = await import('../src/client/rows/AutoSystemPromptNodeView.tsx')
const { AutoTurnTriggerNodeView } = await import('../src/client/rows/AutoTurnTriggerNodeView.tsx')
const { AutoRetryNodeView } = await import('../src/client/rows/AutoRetryNodeView.tsx')

/** 本地化替身：直接返回 key。 */
function t(key) {
  return key
}

/** 带调用记录的本地化替身（只用于校验倒计时文案的参数）。 */
const translateCalls = []
function recordT(key, params) {
  translateCalls.push({ key, params })
  return key
}

/** 本测试文件挂载过的渲染器；afterEach 统一卸载。 */
const mounted = new Set()

/**
 * 挂载一棵 React 元素树。
 * @param {object} element - React 元素。
 * @returns {object} `react-test-renderer` 实例。
 */
function mount(element) {
  let renderer
  TestRenderer.act(() => { renderer = TestRenderer.create(element) })
  mounted.add(renderer)
  return renderer
}

/**
 * 卸载渲染器。
 * @param {object} renderer - `react-test-renderer` 实例。
 */
function unmount(renderer) {
  mounted.delete(renderer)
  TestRenderer.act(() => { renderer.unmount() })
}

/**
 * 修改生产设置快照（会通知已挂载组件的 useSyncExternalStore 订阅）。
 * @param {object} patch - 要覆盖的设置字段。
 */
function patchSettings(patch) {
  TestRenderer.act(() => {
    settingsSource.set({ ...settingsSource.getSnapshot(), ...patch })
  })
}

afterEach(() => {
  for (const renderer of [...mounted]) unmount(renderer)
  TestRenderer.act(() => { settingsSource.set({ ...DEFAULT_SETTINGS }) })
  translateCalls.length = 0
  scheduledIntervals.length = 0
  clearedIntervals.length = 0
})

/**
 * 读取当前渲染树中唯一一个 `DisclosureRow` 收到的生产 props。
 * @param {object} renderer - `react-test-renderer` 实例。
 * @returns {object} DisclosureRow 的 props。
 */
function disclosureOf(renderer) {
  return renderer.root.findByType(DisclosureRow).props
}

/**
 * 触发生产组件交给 DisclosureRow 的 `onToggle`（等价于官方行点击）。
 * @param {object} renderer - `react-test-renderer` 实例。
 */
function pressToggle(renderer) {
  const onToggle = disclosureOf(renderer).onToggle
  assert.equal(typeof onToggle, 'function', 'DisclosureRow 必须收到 onToggle')
  TestRenderer.act(() => { onToggle() })
}

/**
 * 当前/历史操作组状态。
 * @param {object} [overrides] - 覆盖字段。
 * @returns {object} GroupOpenContext 值。
 */
function groupState(overrides = {}) {
  return {
    open: true,
    auto: true,
    latestStep: 5,
    latestStartedAnchorSeq: 10,
    rowResetVersion: 0,
    ...overrides,
  }
}

/** 活跃组：展开、处于当前轮自动窗口、坐标指向 fixture 的 step=5/anchorSeq=10。 */
const ACTIVE_GROUP = groupState()

/**
 * 用 GroupOpenContext 包装一个元素。
 * @param {object} group - 组状态。
 * @param {object} child - 子元素。
 * @returns {object} React 元素。
 */
function withGroup(group, child) {
  return React.createElement(GroupOpenContext.Provider, { value: group }, child)
}

/**
 * 用 TurnAutoOpenContext 包装一个元素。
 * @param {boolean} turnOpen - 当前节点所属 Turn 是否打开。
 * @param {object} child - 子元素。
 * @returns {object} React 元素。
 */
function withTurn(turnOpen, child) {
  return React.createElement(TurnAutoOpenContext.Provider, { value: turnOpen }, child)
}

/**
 * 构造 context 节点 fixture。
 * @param {object} [options] - data 与其他字段的覆盖。
 * @returns {object} ChatNode<'context'> 形状的普通对象。
 */
function contextNode({ data = {}, ...overrides } = {}) {
  return {
    key: 'context:fixture',
    kind: 'context',
    anchorSeq: 10,
    location: { kind: 'step', step: { step: 5 }, turn: { status: 'open' } },
    data: {
      content: [{ type: 'text', text: 'CONTEXT_BODY_TEXT' }],
      source: { kind: 'fixture', alpha: 'SOURCE_ALPHA' },
      producer: { role: 'system', label: 'PRODUCER_LABEL' },
      form: null,
      ...data,
    },
    ...overrides,
  }
}

/**
 * 构造 system-prompt 节点 fixture。
 * @param {object} [options] - data 与其他字段的覆盖。
 * @returns {object} ChatNode<'system-prompt'> 形状的普通对象。
 */
function systemPromptNode({ data = {}, ...overrides } = {}) {
  return {
    key: 'system-prompt:fixture',
    kind: 'system-prompt',
    anchorSeq: 10,
    location: { kind: 'step', step: { step: 5 }, turn: { status: 'open' } },
    data: {
      text: 'PROMPT_FULL_TEXT',
      update: false,
      ...data,
    },
    ...overrides,
  }
}

/**
 * 构造 turn-trigger 节点 fixture（默认 goal 来源，非 compact）。
 * @param {object} [options] - data 与其他字段的覆盖。
 * @returns {object} ChatNode<'turn-trigger'> 形状的普通对象。
 */
function turnTriggerNode({ data = {}, ...overrides } = {}) {
  return {
    key: 'turn-trigger:fixture',
    kind: 'turn-trigger',
    anchorSeq: 1,
    location: { kind: 'turn', turn: { status: 'open' } },
    data: {
      seq: 1,
      time: Date.now(),
      content: [{ type: 'text', text: 'TRIGGER_BODY_TEXT' }],
      source: { kind: 'goal' },
      producer: { role: 'system', label: null },
      form: null,
      ...data,
    },
    ...overrides,
  }
}

/**
 * 构造 model-retry 节点 fixture。
 * @param {object} [options] - current 与 data 的覆盖。
 * @returns {object} ChatNode<'model-retry'> 形状的普通对象。
 */
function retryNode({ current = {}, data = {} } = {}) {
  const attempt = {
    kind: 'model-retry',
    retryId: 'retry-fixture',
    seq: 5,
    time: 10_000,
    retryState: 'scheduled',
    turn: 3,
    step: 7,
    provider: 'mock',
    mode: 'normal',
    policyKey: 'mock-normal',
    retry: 2,
    maxRetries: 4,
    delayMs: 5_000,
    failure: { code: 'AUTH', message: 'UPSTREAM_AUTH_MESSAGE' },
    ...current,
  }
  return {
    key: 'model-retry:fixture',
    kind: 'model-retry',
    anchorSeq: 30,
    location: { kind: 'step', step: { step: 7 }, turn: { status: 'open' } },
    data: { attempts: [attempt], current: attempt, inFlight: false, failed: false, ...data },
  }
}

/**
 * 把对象序列化为字符串，便于断言渲染树里出现的文本 / data-* 属性。
 * @param {object} renderer - `react-test-renderer` 实例。
 * @returns {string} JSON 字符串。
 */
function textOf(renderer) {
  return JSON.stringify(renderer.toJSON())
}

// ── context ─────────────────────────────────────────────────────────────

test('context：默认关闭，活跃组不自动展开；开启开关后自动展开且可手动覆盖', () => {
  assert.equal(settingsSource.getSnapshot().contextAutoExpand, false, 'contextAutoExpand 默认应为 false')
  const node = contextNode()
  const renderer = mount(withGroup(ACTIVE_GROUP, React.createElement(AutoContextNodeView, { node, t })))
  assert.equal(disclosureOf(renderer).open, false, '默认关闭时即使组活跃也保持官方折叠')
  assert.equal(disclosureOf(renderer).expandable, true)
  assert.equal(disclosureOf(renderer).keepContentWhenOpen, true)
  assert.equal(disclosureOf(renderer).title, 'message.contextInjection')

  patchSettings({ contextAutoExpand: true })
  assert.equal(disclosureOf(renderer).open, true, '开启后活跃组内自动展开（无需重挂载）')

  pressToggle(renderer)
  assert.equal(disclosureOf(renderer).open, false, '手动折叠覆盖自动展开')
  pressToggle(renderer)
  assert.equal(disclosureOf(renderer).open, true, '再次手动展开')

  // 关闭开关后回到自动判据：之前的手动 override 仍在？手动 override 的语义是
  // 保留用户选择；这里用一个新的挂载验证「关闭开关 → 不自动展开」。
  const fresh = mount(withGroup(ACTIVE_GROUP, React.createElement(AutoContextNodeView, { node, t })))
  patchSettings({ contextAutoExpand: false })
  assert.equal(disclosureOf(fresh).open, false, '关闭开关后不自动展开')
})

test('context：开启开关后，无 Provider / 历史组(auto=false) / 组收起(open=false) 都不展开', () => {
  patchSettings({ contextAutoExpand: true })
  const node = contextNode()

  const bare = mount(React.createElement(AutoContextNodeView, { node, t }))
  assert.equal(disclosureOf(bare).open, false, '没有 GroupOpenContext 时默认 auto=false')

  const history = mount(withGroup(groupState({ auto: false }), React.createElement(AutoContextNodeView, { node, t })))
  assert.equal(disclosureOf(history).open, false, '历史组手动展开时行仍折叠（组 auto=false）')

  const closed = mount(withGroup(groupState({ open: false }), React.createElement(AutoContextNodeView, { node, t })))
  assert.equal(disclosureOf(closed).open, false, '组 body 收起时不展开')
})

test('context：默认 next-call 在下一条操作出现后收起；切到 group 时机保持展开', () => {
  patchSettings({ contextAutoExpand: true })
  const node = contextNode()
  // 组内最新已开始操作的 anchorSeq 已前进到 20：本行（10）不再是最新一条。
  const renderer = mount(withGroup(
    groupState({ latestStartedAnchorSeq: 20 }),
    React.createElement(AutoContextNodeView, { node, t }),
  ))
  assert.equal(disclosureOf(renderer).open, false, 'next-call：后续操作出现后收起')

  patchSettings({ contextCollapseTiming: 'group' })
  assert.equal(disclosureOf(renderer).open, true, 'group 时机：仍随组保持展开')
})

test('context：single tool-block 不可展开（即使自动判据为真），多条工具变更仍可展开', () => {
  patchSettings({ contextAutoExpand: true })
  const single = contextNode({ data: { content: [{ type: 'tool-addition', toolName: 'mcp__demo' }] } })
  const singleRenderer = mount(withGroup(ACTIVE_GROUP, React.createElement(AutoContextNodeView, { node: single, t })))
  const singleRow = disclosureOf(singleRenderer)
  assert.equal(singleRow.open, false, 'single tool-block 时 DisclosureRow.open 必须为 false')
  assert.equal(singleRow.expandable, false, 'single tool-block 不可展开')
  assert.equal(singleRow.title, 'message.toolAdded')
  // 即使外部直接调用 onToggle（绕过官方 expandable 的点击门），open 仍被
  // `open && single === undefined` 压住。
  pressToggle(singleRenderer)
  assert.equal(disclosureOf(singleRenderer).open, false, 'single tool-block 手动 toggle 也不能展开')

  const multiple = contextNode({
    data: {
      content: [
        { type: 'tool-addition', toolName: 'mcp__a' },
        { type: 'tool-removal', toolName: 'mcp__b' },
      ],
    },
  })
  const multiRenderer = mount(withGroup(ACTIVE_GROUP, React.createElement(AutoContextNodeView, { node: multiple, t })))
  const multiRow = disclosureOf(multiRenderer)
  assert.equal(multiRow.open, true, '多条工具变更不是 single，应可自动展开')
  assert.equal(multiRow.expandable, true)
  assert.equal(multiRow.title, 'message.toolsUpdated')
})

test('context：展开正文沿用 opaque/notice 与未知块 fallback、producer 摘要', () => {
  patchSettings({ contextAutoExpand: true })

  const opaque = contextNode({
    data: {
      content: [{ type: 'text', text: 'KNOWN_TEXT' }, { type: 'mystery-block', value: 1 }],
      form: null,
    },
  })
  const opaqueRenderer = mount(withGroup(ACTIVE_GROUP, React.createElement(AutoContextNodeView, { node: opaque, t })))
  assert.equal(disclosureOf(opaqueRenderer).open, true)
  let json = textOf(opaqueRenderer)
  assert.match(json, /KNOWN_TEXT/, '模型可见文本应渲染')
  assert.match(json, /message\.unknownBlock/, '未知内容块应回退为 JsonBlock 标签')
  assert.match(json, /PRODUCER_LABEL/, '折叠行应保留 producer 名')
  assert.match(json, /SOURCE_ALPHA/, 'opaque 正文应保留 source 字段')
  assert.match(json, /data-context-injection-body/, '保留 data-context-injection-body')

  const notice = contextNode({
    data: {
      form: 'notice',
      source: { kind: 'fixture', summary: 'NOTICE_SUMMARY' },
    },
  })
  const noticeRenderer = mount(withGroup(ACTIVE_GROUP, React.createElement(AutoContextNodeView, { node: notice, t })))
  json = textOf(noticeRenderer)
  assert.match(json, /NOTICE_SUMMARY/, 'notice 的一行摘要应出现在折叠行')
  assert.equal(disclosureOf(noticeRenderer).open, true)
})

// ── system-prompt ───────────────────────────────────────────────────────

test('system-prompt：默认不自动展开；开启 contextAutoExpand 后活跃组展开，历史组与无 Provider 折叠', () => {
  const node = systemPromptNode()
  const renderer = mount(withGroup(ACTIVE_GROUP, React.createElement(AutoSystemPromptNodeView, { node, t })))
  assert.equal(disclosureOf(renderer).open, false, '默认 contextAutoExpand=false：system-prompt 保持折叠')
  assert.equal(disclosureOf(renderer).expandable, true)
  assert.equal(disclosureOf(renderer).expandOnRowClick, true)
  assert.equal(disclosureOf(renderer).keepContentWhenOpen, true)
  assert.equal(disclosureOf(renderer).title, 'message.systemPrompt')

  patchSettings({ contextAutoExpand: true })
  assert.equal(disclosureOf(renderer).open, true, '开启后活跃组内 system-prompt 自动展开')

  const history = mount(withGroup(groupState({ auto: false }), React.createElement(AutoSystemPromptNodeView, { node, t })))
  assert.equal(disclosureOf(history).open, false, '历史组不自动展开')

  const bare = mount(React.createElement(AutoSystemPromptNodeView, { node, t }))
  assert.equal(disclosureOf(bare).open, false, '无 Provider 不自动展开')
})

test('system-prompt：手动 toggle 可覆盖自动状态', () => {
  const node = systemPromptNode()
  // 默认关闭：手动展开、收起。
  const closed = mount(withGroup(ACTIVE_GROUP, React.createElement(AutoSystemPromptNodeView, { node, t })))
  assert.equal(disclosureOf(closed).open, false)
  pressToggle(closed)
  assert.equal(disclosureOf(closed).open, true, '自动折叠时可手动展开')
  pressToggle(closed)
  assert.equal(disclosureOf(closed).open, false, '再次点击收起')

  // 自动展开：手动折叠、再展开。
  patchSettings({ contextAutoExpand: true })
  const opened = mount(withGroup(ACTIVE_GROUP, React.createElement(AutoSystemPromptNodeView, { node, t })))
  assert.equal(disclosureOf(opened).open, true)
  pressToggle(opened)
  assert.equal(disclosureOf(opened).open, false, '自动展开时可手动折叠')
  pressToggle(opened)
  assert.equal(disclosureOf(opened).open, true)
})

test('system-prompt：opaque 正文与 section 正文/标题/来源摘要均保留', () => {
  patchSettings({ contextAutoExpand: true })
  const opaque = systemPromptNode()
  const opaqueRenderer = mount(withGroup(ACTIVE_GROUP, React.createElement(AutoSystemPromptNodeView, { node: opaque, t })))
  assert.equal(disclosureOf(opaqueRenderer).open, true)
  let json = textOf(opaqueRenderer)
  assert.match(json, /PROMPT_FULL_TEXT/, '无 section 时正文应为完整 prompt 文本')
  assert.match(json, /data-system-prompt-body/)

  const sections = systemPromptNode({
    data: {
      text: 'SHOULD_NOT_RENDER_RAW',
      update: true,
      message: {
        reset: false,
        notices: ['UPDATE_NOTICE_LINE'],
        changes: [
          { name: 'SOURCE_NAME', change: 'added', notices: ['SECTION_NOTICE'], text: 'SECTION_TEXT' },
        ],
      },
    },
  })
  const sectionRenderer = mount(withGroup(
    ACTIVE_GROUP,
    React.createElement(AutoSystemPromptNodeView, { node: sections, t }),
  ))
  const row = disclosureOf(sectionRenderer)
  assert.equal(row.open, true)
  assert.equal(row.title, 'message.systemPromptUpdate', 'update=true 应使用更新标题')
  json = textOf(sectionRenderer)
  assert.match(json, /SOURCE_NAME/, '来源名应出现在折叠行摘要')
  assert.match(json, /data-system-sources/)
  assert.match(json, /SECTION_TEXT/, 'section 正文应渲染')
  assert.match(json, /SECTION_NOTICE/, 'section notice 应渲染')
  assert.match(json, /UPDATE_NOTICE_LINE/, 'message notice 应渲染')
  assert.doesNotMatch(json, /SHOULD_NOT_RENDER_RAW/, '带 section 元数据时正文来自 sections 而非原始 text')
})

// ── turn-trigger ────────────────────────────────────────────────────────

test('turn-trigger：当前轮默认自动展开，自绘按钮 aria-expanded/aria-controls 与正文联动', () => {
  const node = turnTriggerNode()
  const renderer = mount(withTurn(true, React.createElement(AutoTurnTriggerNodeView, { node, t })))
  let button = renderer.root.findByType('button')
  assert.equal(button.props['aria-expanded'], true, '当前轮应自动展开')
  const bodyId = button.props['aria-controls']
  assert.equal(typeof bodyId, 'string')
  assert.ok(bodyId.length > 0)
  assert.equal(renderer.root.findAllByProps({ id: bodyId }).length, 1, '展开时正文节点应存在且 id 对应 aria-controls')
  assert.equal(renderer.root.findByType('time').props.dateTime, new Date(node.data.time).toISOString())
  let json = textOf(renderer)
  assert.match(json, /message\.trigger\.goal/, 'goal 来源应使用对应标题')
  assert.match(json, /message\.trigger\.explanation/)
  assert.match(json, /TRIGGER_BODY_TEXT/)

  TestRenderer.act(() => { button.props.onClick() })
  button = renderer.root.findByType('button')
  assert.equal(button.props['aria-expanded'], false, '点击后应折叠')
  assert.equal(renderer.root.findAllByProps({ id: bodyId }).length, 0, '折叠时不渲染正文（open && body）')
  assert.doesNotMatch(textOf(renderer), /TRIGGER_BODY_TEXT/)

  TestRenderer.act(() => { button.props.onClick() })
  button = renderer.root.findByType('button')
  assert.equal(button.props['aria-expanded'], true, '再次点击重新展开')
  assert.equal(renderer.root.findAllByProps({ id: bodyId }).length, 1)
})

test('turn-trigger：历史轮与无 Provider 折叠，手动点击仍可覆盖展开', () => {
  const node = turnTriggerNode()
  const history = mount(withTurn(false, React.createElement(AutoTurnTriggerNodeView, { node, t })))
  let button = history.root.findByType('button')
  assert.equal(button.props['aria-expanded'], false, '历史轮不自动展开')
  assert.equal(history.root.findAllByProps({ id: button.props['aria-controls'] }).length, 0)
  assert.doesNotMatch(textOf(history), /TRIGGER_BODY_TEXT/)

  TestRenderer.act(() => { button.props.onClick() })
  button = history.root.findByType('button')
  assert.equal(button.props['aria-expanded'], true, '历史轮手动点击可展开（override）')
  assert.equal(history.root.findAllByProps({ id: button.props['aria-controls'] }).length, 1)
  assert.match(textOf(history), /TRIGGER_BODY_TEXT/)

  TestRenderer.act(() => { button.props.onClick() })
  assert.equal(history.root.findByType('button').props['aria-expanded'], false, '再次点击收起')

  const bare = mount(React.createElement(AutoTurnTriggerNodeView, { node, t }))
  assert.equal(bare.root.findByType('button').props['aria-expanded'], false, '无 Provider 默认 turnOpen=false')
})

test('turn-trigger：关闭 turnNoticeAutoExpand 后当前轮也不自动展开，手动点击仍可展开', () => {
  patchSettings({ turnNoticeAutoExpand: false })
  const node = turnTriggerNode()
  const renderer = mount(withTurn(true, React.createElement(AutoTurnTriggerNodeView, { node, t })))
  const button = renderer.root.findByType('button')
  assert.equal(button.props['aria-expanded'], false, '开关关闭时不自动展开')
  TestRenderer.act(() => { button.props.onClick() })
  assert.equal(renderer.root.findByType('button').props['aria-expanded'], true, '手动点击仍可展开')
})

test('turn-trigger：compact 分支（手动续写收据）不渲染按钮与正文，不可展开', () => {
  const node = turnTriggerNode({ data: { content: [], source: { kind: 'retry' } } })
  const renderer = mount(withTurn(true, React.createElement(AutoTurnTriggerNodeView, { node, t })))
  assert.equal(renderer.root.findAllByType('button').length, 0, 'compact 分支没有披露按钮')
  assert.equal(renderer.root.findAllByType('section').length, 0, 'compact 分支不是披露 section')
  const json = textOf(renderer)
  assert.match(json, /data-generation-continuation/)
  assert.match(json, /message\.continuation\.requested/)
  assert.doesNotMatch(json, /TRIGGER_BODY_TEXT/)
  assert.doesNotMatch(json, /message\.trigger\.explanation/)
})

// ── model-retry ─────────────────────────────────────────────────────────

test('model-retry：当前轮默认自动展开；历史轮与无 Provider 折叠；关闭开关后当前轮也折叠', () => {
  assert.equal(settingsSource.getSnapshot().turnNoticeAutoExpand, true, 'turnNoticeAutoExpand 默认应为 true')
  const node = retryNode()

  const current = mount(withTurn(true, React.createElement(AutoRetryNodeView, { node, t })))
  const row = disclosureOf(current)
  assert.equal(row.open, true, '当前轮 model-retry 默认自动展开')
  assert.equal(row.expandable, true)
  assert.equal(row.expandOnRowClick, true)
  assert.equal(row.keepContentWhenOpen, true)
  assert.equal(row.running, true, 'scheduled 时 running=true')
  assert.equal(row.title, 'message.retry.title')

  const history = mount(withTurn(false, React.createElement(AutoRetryNodeView, { node, t })))
  assert.equal(disclosureOf(history).open, false, '历史轮不自动展开')

  const bare = mount(React.createElement(AutoRetryNodeView, { node, t }))
  assert.equal(disclosureOf(bare).open, false, '无 Provider 默认 turnOpen=false')

  patchSettings({ turnNoticeAutoExpand: false })
  assert.equal(disclosureOf(current).open, false, '关闭开关后当前轮也不自动展开')
  // 新挂载同样折叠。
  const disabled = mount(withTurn(true, React.createElement(AutoRetryNodeView, { node, t })))
  assert.equal(disclosureOf(disabled).open, false)
})

test('model-retry：手动 toggle 覆盖自动状态；展开后显示详情、失败映射与 InspectButton', () => {
  const node = retryNode()
  const inspectCalls = []
  const inspectRequest = (turn, step) => { inspectCalls.push([turn, step]) }
  const renderer = mount(withTurn(
    false,
    React.createElement(AutoRetryNodeView, { node, inspectRequest, t }),
  ))
  assert.equal(disclosureOf(renderer).open, false, '历史轮初始折叠')
  assert.doesNotMatch(textOf(renderer), /message\.retry\.delay/, '折叠态不渲染详情')

  pressToggle(renderer)
  assert.equal(disclosureOf(renderer).open, true, '手动展开覆盖自动折叠')
  const json = textOf(renderer)
  assert.match(json, /message\.retry\.delay/, '展开后显示重试延迟标签')
  assert.match(json, /message\.retry\.failure/, '展开后显示失败标签')
  assert.match(json, /duration\.milliseconds/, '延迟值走既有 duration.milliseconds 文案')
  assert.match(json, /message\.failure\.auth/, 'AUTH 失败码沿用 failureMessage 映射')
  assert.doesNotMatch(json, /UPSTREAM_AUTH_MESSAGE/, '已映射的失败码不直接显示原始 message')

  const inspectButton = renderer.root.findByProps({ 'data-testid': 'inspect-button' })
  assert.equal(inspectButton.props.children, 'message.retry.inspect')
  TestRenderer.act(() => { inspectButton.props.onClick() })
  assert.deepEqual(inspectCalls, [[3, 7]], 'inspectRequest 应以 current.turn / current.step 调用')

  // 再次点击行本身收起。
  pressToggle(renderer)
  assert.equal(disclosureOf(renderer).open, false, '再次 toggle 收起')
  assert.equal(renderer.root.findAllByProps({ 'data-testid': 'inspect-button' }).length, 0, '收起后不渲染 InspectButton')

  // 没有 inspectRequest 时不渲染 InspectButton。
  const noInspect = mount(withTurn(true, React.createElement(AutoRetryNodeView, { node, t })))
  assert.equal(disclosureOf(noInspect).open, true)
  assert.equal(noInspect.root.findAllByProps({ 'data-testid': 'inspect-button' }).length, 0,
    'inspectRequest 缺失时不渲染 InspectButton')
})

test('model-retry：自动展开时也可手动折叠和再展开', () => {
  const node = retryNode()
  const renderer = mount(withTurn(true, React.createElement(AutoRetryNodeView, { node, t })))
  assert.equal(disclosureOf(renderer).open, true)
  pressToggle(renderer)
  assert.equal(disclosureOf(renderer).open, false, '手动折叠覆盖自动展开')
  pressToggle(renderer)
  assert.equal(disclosureOf(renderer).open, true, '再次手动展开')
})

test('model-retry：inFlight / failed / grouped / 非 scheduled 的派生保持', () => {
  // inFlight=true（retryState === 'started'）：active=false 但 retrying=true；failed 与 grouped 打开。
  const inFlightNode = retryNode({
    current: { retryState: 'started' },
    data: { inFlight: true, failed: true },
  })
  const inFlight = mount(withTurn(
    true,
    React.createElement(AutoRetryNodeView, { node: inFlightNode, stepRunsGrouped: true, t }),
  ))
  const row = disclosureOf(inFlight)
  assert.equal(row.open, true)
  assert.equal(row.running, true, 'inFlight 时仍读作重试中（running=true）')
  const json = textOf(inFlight)
  assert.match(json, /"data-active":true/, 'retrying 时 data-active 为真')
  assert.match(json, /"data-failed":true/, 'failed 时 data-failed 为真')
  assert.match(json, /css-retryBesideGroups/, 'grouped=true 时使用 retryBesideGroups 类')

  // cancelled 且未 inFlight：不处于重试中，data-active 不出现，标签走 cancelled 文案。
  const cancelledNode = retryNode({
    current: { retryState: 'cancelled' },
    data: { inFlight: false, failed: false },
  })
  const cancelled = mount(withTurn(
    true,
    React.createElement(AutoRetryNodeView, { node: cancelledNode, t: recordT }),
  ))
  const cancelledRow = disclosureOf(cancelled)
  assert.equal(cancelledRow.running, false, 'cancelled 且非 inFlight 时 running=false')
  assert.doesNotMatch(textOf(cancelled), /"data-active":true/)
  assert.doesNotMatch(textOf(cancelled), /"data-failed":true/)
  const titleCall = translateCalls.find(call => call.key === 'message.retry.title')
  assert.ok(titleCall, '应通过 message.retry.title 生成本地化标题')
  assert.equal(titleCall.params.label, 'message.retry.cancelled', 'cancelled 状态标签走 cancelled 文案')
  assert.equal(titleCall.params.retry, 2)
  assert.equal(titleCall.params.maximum, 4)

  // 图标：EMPTY_RESPONSE 走 warning；failed 时非 EMPTY_RESPONSE 走 wifi-off；否则 wifi。
  const warning = mount(withTurn(true, React.createElement(AutoRetryNodeView, {
    node: retryNode({ current: { failure: { code: 'EMPTY_RESPONSE', message: 'empty' } } }),
    t,
  })))
  assert.match(textOf(warning), /data-icon":"warning"/, 'EMPTY_RESPONSE 应使用图标 warning')
  assert.match(textOf(inFlight), /data-icon":"wifi-off"/, 'failed 的普通失败应使用断网图标')
  const healthy = mount(withTurn(true, React.createElement(AutoRetryNodeView, { node: retryNode(), t })))
  assert.match(textOf(healthy), /data-icon":"wifi"/, '未失败的普通失败应使用联网图标')
})

test('model-retry：倒计时 effect 仅在 active（scheduled）时启动 250ms interval，卸载时清理', () => {
  // scheduled：active=true 且 delayMs=5000 -> retrySeconds=5 > 1，应启动 interval。
  const scheduled = mount(withTurn(true, React.createElement(AutoRetryNodeView, { node: retryNode(), t: recordT })))
  assert.equal(scheduledIntervals.length, 1, 'scheduled 且剩余秒数大于 1 时应启动倒计时 interval')
  assert.equal(scheduledIntervals[0].ms, 250, '倒计时轮询间隔保持 250ms')
  const countdownCall = translateCalls.find(call => call.key === 'message.retry.countdown')
  assert.ok(countdownCall, '折叠行应显示 message.retry.countdown')
  assert.equal(countdownCall.params.seconds, 5, '倒计时初始秒数由 delayMs 派生（ceil(5000/1000)=5）')
  const handle = scheduledIntervals[0]
  unmount(scheduled)
  assert.ok(clearedIntervals.includes(handle), '卸载时应 clearInterval 清理倒计时定时器')

  scheduledIntervals.length = 0
  clearedIntervals.length = 0
  // cancelled：active=false，effect 直接返回，不调度 interval。
  const cancelledNode = retryNode({ current: { retryState: 'cancelled' } })
  const cancelled = mount(withTurn(true, React.createElement(AutoRetryNodeView, { node: cancelledNode, t })))
  assert.equal(scheduledIntervals.length, 0, '非 active 状态不应启动倒计时 interval')
  unmount(cancelled)

  // started：active=false（但 inFlight 可能为真），同样不调度 interval。
  const started = mount(withTurn(true, React.createElement(AutoRetryNodeView, {
    node: retryNode({ current: { retryState: 'started' }, data: { inFlight: true } }),
    t,
  })))
  assert.equal(scheduledIntervals.length, 0, 'started 状态不应启动倒计时 interval')
  unmount(started)
})
