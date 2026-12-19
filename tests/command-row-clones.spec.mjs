/**
 * 命令/压缩受控克隆组件的行为测试（`src/client/command/`）。
 *
 * 走真实生产组件 + `registerHooks` 加载期替身（与 assistant-composition 相同）：
 *   - ui-primitives：最小 `DisclosureRow` / `TextShimmer` / 两个图标；
 *   - ui-store：`settings.ts` 模块加载期要用的 `createSnapshotStore`；
 *   - CSS Modules：任意键返回稳定类名的 Proxy。
 *
 * 覆盖：
 *   1. `AutoCommandStatusRow` / `AutoGenericCommandCard` 的自动展开判据、手动
 *      override、reset、`body === null` 不可展开、文案与错误/ARIA 保留；
 *   2. `makeAutoCompactionNodeView` 对非 progress 委托官方 inner、progress
 *      四个状态的受控状态行，以及外层节点坐标经 Provider 传入；
 *   3. `makeAutoManualCompactionNodeView` 有结构化压缩时委托 inner、null 时
 *      运行中/已结算 fallback 与切换分支时的 Hook 稳定性；
 *   4. `AutoTeamCommandRow` 的 running/done、单行/多行/failed 展开门控、
 *      手动 toggle 与四时机；
 *   5. `AutoCommandNodeView` 的 owner/entryKey/fallback/callRow 与
 *      `RowCoordinatesContext.Provider`（含 fallback 与 team 行端到端坐标）。
 */
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { afterEach, test } from 'node:test'
import React from 'react'
import TestRenderer from 'react-test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/** 官方 store 包的最小替身（settings.ts 模块加载期消费 createSnapshotStore）。 */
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

/** UI primitives 的最小替身：DisclosureRow 把披露 props 落到宿主节点上，便于断言。 */
const PRIMITIVES_DOUBLE = `import { createElement } from 'react'
export function DisclosureRow(props) {
  return createElement(
    'div',
    {
      'data-testid': 'disclosure-row',
      'data-open': props.open ? 'true' : 'false',
      'data-expandable': props.expandable ? 'true' : 'false',
      'data-running': props.running ? 'true' : 'false',
      'data-title': props.title,
      onClick: props.onToggle,
    },
    props.collapsedContent,
    props.children,
  )
}
export function TextShimmer({ children }) {
  return createElement('span', { 'data-testid': 'shimmer' }, children)
}
export function IconApiOutlineRegular() { return null }
export function IconAgentsOutlineRegular() { return null }`

/** CSS Modules 最小替身。 */
const CSS_MODULE_DOUBLE = `export default new Proxy({}, {
  get: (_, key) => (typeof key === 'string' ? 'css-' + key : undefined),
})`

registerHooks({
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

const { settingsSource, DEFAULT_SETTINGS } = await import('../src/client/settings.ts')
const { GroupOpenContext } = await import('../src/client/group-open-context.ts')
const { RowCoordinatesContext } = await import('../src/client/row-disclosure.ts')
const { AutoCommandStatusRow } = await import('../src/client/command/AutoCommandStatusRow.tsx')
const { AutoGenericCommandCard } = await import('../src/client/command/AutoGenericCommandCard.tsx')
const { AutoCommandNodeView } = await import('../src/client/command/AutoCommandNodeView.tsx')
const {
  availableCompactionOpener,
  makeAutoCompactionNodeView,
  makeAutoManualCompactionNodeView,
} = await import('../src/client/command/AutoCompactionNodeViews.tsx')
const { AutoTeamCommandRow } = await import('../src/client/command/AutoTeamCommandRow.tsx')

const { act } = TestRenderer

/** 默认操作组上下文：当前轮自动展开窗口、两个最新坐标与 10 对齐。 */
const DEFAULT_GROUP = {
  open: true,
  auto: true,
  latestStep: 5,
  latestStartedAnchorSeq: 10,
  rowResetVersion: 0,
}

/** 所有 mount 出来的树，afterEach 统一卸载，避免设置更新触发已结束测试的订阅。 */
const mounted = new Set()

/**
 * 挂载一个树到 GroupOpenContext.Provider 内。
 * @param {object} element - 待渲染元素。
 * @param {object} [group] - 覆盖默认组状态。
 * @returns {{ renderer: object, update: Function, unmount: Function }} 句柄。
 */
function mountGroup(element, group = {}) {
  let currentElement = element
  let currentGroup = group
  let renderer
  let alive = true
  const tree = () => React.createElement(
    GroupOpenContext.Provider,
    { value: { ...DEFAULT_GROUP, ...currentGroup } },
    currentElement,
  )
  act(() => { renderer = TestRenderer.create(tree()) })
  const api = {
    renderer,
    update(nextElement = currentElement, nextGroup = currentGroup) {
      currentElement = nextElement
      currentGroup = nextGroup
      act(() => { renderer.update(tree()) })
    },
    unmount() {
      if (!alive) return
      alive = false
      mounted.delete(api)
      act(() => { renderer.unmount() })
    },
  }
  mounted.add(api)
  return api
}

afterEach(() => {
  for (const api of [...mounted]) api.unmount()
  act(() => { settingsSource.set(DEFAULT_SETTINGS) })
})

/**
 * 以默认设置为底覆盖若干设置字段。
 * @param {object} patch - 设置覆盖。
 */
function setSettings(patch) {
  act(() => { settingsSource.set({ ...DEFAULT_SETTINGS, ...patch }) })
}

/**
 * 构造记录调用的聊天 locale 替身，默认返回 key 本身。
 * @param {Record<string, string>} [overrides] - 指定 key 的返回值。
 * @returns {{ t: Function, calls: object[] }} 翻译函数与调用记录。
 */
function makeChatT(overrides = {}) {
  const calls = []
  const t = (key, params) => {
    calls.push(params === undefined ? { key } : { key, params })
    return overrides[key] ?? key
  }
  return { t, calls }
}

/**
 * 构造 ui-agent-team locale 替身（带 `{reason}` 插值）。
 * @returns {{ t: Function, calls: object[] }} 翻译函数与调用记录。
 */
function makeTeamT() {
  const calls = []
  const dict = {
    'command.title': '智能体团队协作',
    'command.running': '执行中',
    'command.done': '已完成',
    'command.failed': '执行失败',
  }
  const t = (key, params) => {
    calls.push(params === undefined ? { key } : { key, params })
    if (key === 'command.failedReason') return `执行失败：${params.reason}`
    return dict[key] ?? key
  }
  return { t, calls }
}

/**
 * 读取 react-test-renderer 节点/字符串的纯文本。
 * @param {unknown} node - TestInstance、字符串或空值。
 * @returns {string} 拼接后的文本。
 */
function textOf(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  return node.children.map(textOf).join('')
}

/** @param {object} renderer - 渲染器。 @returns {object} DisclosureRow 宿主节点。 */
function disclosure(renderer) {
  return renderer.root.findByProps({ 'data-testid': 'disclosure-row' })
}

/** @param {object} renderer - 渲染器。 @returns {boolean} 行是否展开。 */
function isOpen(renderer) {
  return disclosure(renderer).props['data-open'] === 'true'
}

/** @param {object} renderer - 渲染器。 @returns {boolean} 行是否可展开。 */
function isExpandable(renderer) {
  return disclosure(renderer).props['data-expandable'] === 'true'
}

/** @param {object} renderer - 渲染器。 */
function clickRow(renderer) {
  act(() => { disclosure(renderer).props.onClick() })
}

/** @param {object} renderer - 渲染器。 @returns {string} 摘要文本。 */
function shimmerText(renderer) {
  return renderer.root.findAllByProps({ 'data-testid': 'shimmer' }).map(textOf).join('|')
}

/** @param {object} renderer - 渲染器。 @returns {unknown} 摘要 span 上的 data-error 值。 */
function summaryError(renderer) {
  return renderer.root.findByProps({ className: 'css-summary' }).props['data-error']
}

/** @param {object} renderer - 渲染器。 @returns {string} 展开正文 pre 的文本。 */
function preText(renderer) {
  return renderer.root.findAllByType('pre').map(textOf).join('|')
}

/** @param {object} renderer - 渲染器。 @returns {string[]} 视觉隐藏播报的文本。 */
function hiddenTexts(renderer) {
  return renderer.root.findAllByType('span')
    .filter(node => node.props.className === 'css-visuallyHidden')
    .map(textOf)
}

/**
 * 构造 `AutoCommandStatusRow` 的宿主元素（组内坐标 Provider + 组件）。
 * @param {object} [options] - props、坐标与 t 覆盖。
 * @returns {object} React 元素。
 */
function rowElement({ props = {}, coords = { step: 5, anchorSeq: 10 }, t } = {}) {
  const locale = t ?? makeChatT().t
  return React.createElement(
    RowCoordinatesContext.Provider,
    { value: coords },
    React.createElement(AutoCommandStatusRow, {
      title: 'cmd',
      state: 'ok',
      summary: 'done',
      body: 'line1\nline2',
      t: locale,
      ...props,
    }),
  )
}

// ── 1. AutoCommandStatusRow ──────────────────────────────────────────────

test('AutoCommandStatusRow：当前轮自动展开、手动 toggle 覆盖自动变化、reset 后恢复自动', () => {
  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'next-call' })
  const options = {
    group: { ...DEFAULT_GROUP },
    coords: { step: 5, anchorSeq: 10 },
  }
  const view = mountGroup(rowElement(options), options.group)
  assert.equal(isExpandable(view.renderer), true, '多行正文可展开')
  assert.equal(isOpen(view.renderer), true, '当前轮最新命令行自动展开')
  assert.equal(preText(view.renderer), 'line1\nline2', '展开后渲染完整正文 pre')

  clickRow(view.renderer)
  assert.equal(isOpen(view.renderer), false, '手动收起生效')
  clickRow(view.renderer)
  assert.equal(isOpen(view.renderer), true, '手动重新展开生效')
  clickRow(view.renderer)
  assert.equal(isOpen(view.renderer), false)

  // 自动判据翻转不清除手动 override。
  const newerGroup = { ...options.group, latestStartedAnchorSeq: 11 }
  view.update(rowElement({ ...options, group: newerGroup }), newerGroup)
  assert.equal(isOpen(view.renderer), false)
  view.update(rowElement(options), options.group)
  assert.equal(isOpen(view.renderer), false, '即使回到自动窗口，手动收起意图仍保留')

  // 组级 reset 代次变化清除 override，重新按当前自动判据派生。
  const resetGroup = { ...options.group, rowResetVersion: 1 }
  view.update(rowElement({ ...options, group: resetGroup }), resetGroup)
  assert.equal(isOpen(view.renderer), true, 'reset 后恢复自动展开')
})

test('AutoCommandStatusRow：commandAutoExpand 关闭或组不在自动窗口时不自动展开，手动仍可展开', () => {
  const scenarios = [
    {
      name: 'commandAutoExpand=false',
      settings: { commandAutoExpand: false, commandCollapseTiming: 'group' },
      group: {},
    },
    {
      name: 'group.open=false',
      settings: { commandAutoExpand: true, commandCollapseTiming: 'group' },
      group: { open: false },
    },
    {
      name: 'group.auto=false（历史组手动展开）',
      settings: { commandAutoExpand: true, commandCollapseTiming: 'group' },
      group: { auto: false },
    },
  ]
  for (const scenario of scenarios) {
    setSettings(scenario.settings)
    const group = { ...DEFAULT_GROUP, ...scenario.group }
    const view = mountGroup(rowElement({ group }), group)
    assert.equal(isExpandable(view.renderer), true, scenario.name)
    assert.equal(isOpen(view.renderer), false, `${scenario.name} 不得自动展开`)
    clickRow(view.renderer)
    assert.equal(isOpen(view.renderer), true, `${scenario.name}：手动 toggle 仍可打开`)
    view.unmount()
  }
})

test('AutoCommandStatusRow：四个时机依据 done（state !== running）与坐标/组最新值', () => {
  const openWith = (timing, state, groupPatch = {}, coords = { step: 5, anchorSeq: 10 }) => {
    setSettings({ commandAutoExpand: true, commandCollapseTiming: timing })
    const group = { ...DEFAULT_GROUP, ...groupPatch }
    const view = mountGroup(rowElement({ props: { state }, group, coords }), group)
    const open = isOpen(view.renderer)
    view.unmount()
    return open
  }

  // self：运行中（done=false）展开，已结算（done=true）收起。
  assert.equal(openWith('self', 'running'), true)
  assert.equal(openWith('self', 'ok'), false)
  assert.equal(openWith('self', 'error'), false)

  // next-call：只看自己是否最新一条已开始的操作；运行中/已结算同规则。
  assert.equal(openWith('next-call', 'running'), true)
  assert.equal(openWith('next-call', 'ok'), true)
  assert.equal(openWith('next-call', 'ok', { latestStartedAnchorSeq: 11 }), false)
  assert.equal(openWith('next-call', 'running', { latestStartedAnchorSeq: 11 }), false)

  // next-node：看批次坐标 step 与组最新 step。
  assert.equal(openWith('next-node', 'ok'), true)
  assert.equal(openWith('next-node', 'ok', { latestStep: 6 }), false)

  // group：只要组仍在自动窗口就保持展开。
  assert.equal(openWith('group', 'ok', { latestStep: 9, latestStartedAnchorSeq: 99 }), true)
  assert.equal(openWith('group', 'running', { latestStep: 9, latestStartedAnchorSeq: 99 }), true)

  // 坐标缺失时 fail-open，不误收新出现的行。
  assert.equal(openWith('next-call', 'ok', { latestStartedAnchorSeq: 99 }, { step: 5, anchorSeq: undefined }), true)
  assert.equal(openWith('next-node', 'ok', { latestStep: 99 }, { step: undefined, anchorSeq: 10 }), true)
})

test('AutoCommandStatusRow：body=null 不可展开；运行/错误文案、错误样式、ARIA 与 data-* 保留', () => {
  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'group' })
  const { t } = makeChatT({ 'row.running': '运行中', 'row.failed': '失败' })

  const runningView = mountGroup(rowElement({
    props: { state: 'running', summary: '正在执行', body: null, title: '/ls' },
    t,
  }), DEFAULT_GROUP)
  assert.equal(isExpandable(runningView.renderer), false, 'body=null 时 expandable=false')
  assert.equal(isOpen(runningView.renderer), false, '自动判据为真也不能越过 body=null 门控')
  assert.equal(preText(runningView.renderer), '')
  clickRow(runningView.renderer)
  assert.equal(isOpen(runningView.renderer), false, '手动 toggle 同样不能越过 body=null 门控')
  assert.equal(runningView.renderer.root.findByProps({ 'data-variant': 'others' }).props['data-state'], 'running')
  assert.equal(disclosure(runningView.renderer).props['data-running'], 'true')
  assert.equal(disclosure(runningView.renderer).props['data-title'], '/ls')
  assert.deepEqual(hiddenTexts(runningView.renderer), ['运行中'])
  runningView.unmount()

  const errorView = mountGroup(rowElement({
    props: { state: 'error', summary: '失败摘要', body: '错误\n堆栈', title: '/fail' },
    t,
  }), DEFAULT_GROUP)
  assert.equal(isExpandable(errorView.renderer), true)
  assert.equal(isOpen(errorView.renderer), true)
  assert.equal(preText(errorView.renderer), '错误\n堆栈')
  assert.equal(errorView.renderer.root.findByProps({ 'data-variant': 'others' }).props['data-state'], 'error')
  assert.equal(disclosure(errorView.renderer).props['data-running'], 'false')
  assert.equal(disclosure(errorView.renderer).props['data-title'], '/fail')
  assert.deepEqual(hiddenTexts(errorView.renderer), ['失败'])
  assert.equal(summaryError(errorView.renderer), true, '错误摘要带 data-error')
  const pre = errorView.renderer.root.findByType('pre')
  assert.equal(pre.props['data-error'], true, '错误正文带 data-error')
  assert.equal(pre.props.className, 'css-body', '正文复用克隆的 CSS Module 类名')
})

// ── 2. AutoGenericCommandCard ────────────────────────────────────────────

/**
 * 构造命令节点数据。
 * @param {object} [overrides] - CommandNode 字段覆盖。
 * @returns {object} CommandNode。
 */
function commandNode(overrides = {}) {
  return {
    kind: 'command',
    seq: 1,
    time: 0,
    commandId: 'command-1',
    name: '/demo',
    args: null,
    outcome: null,
    ...overrides,
  }
}

/**
 * 构造 generic 卡的宿主元素。
 * @param {object} props - 卡片 props。
 * @param {object} [coords] - 行坐标。
 * @returns {object} React 元素。
 */
function cardElement(props, coords = { step: 5, anchorSeq: 10 }) {
  return React.createElement(
    RowCoordinatesContext.Provider,
    { value: coords },
    React.createElement(AutoGenericCommandCard, props),
  )
}

test('AutoGenericCommandCard：运行中/已结算的 title、summary、state 推导与 runningSummary 保留', () => {
  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'group' })
  const { t, calls } = makeChatT()

  const running = mountGroup(cardElement({ node: commandNode({ name: null }), t }), DEFAULT_GROUP)
  assert.equal(shimmerText(running.renderer), 'command.running')
  assert.equal(disclosure(running.renderer).props['data-title'], 'command.title')
  assert.equal(running.renderer.root.findByProps({ 'data-variant': 'others' }).props['data-state'], 'running')
  assert.equal(isExpandable(running.renderer), false, '运行中 outcome 为 null，没有正文')
  assert.equal(isOpen(running.renderer), false)
  running.unmount()

  const runningCustom = mountGroup(cardElement({
    node: commandNode(),
    t,
    runningSummary: '正在压缩…',
  }), DEFAULT_GROUP)
  assert.equal(shimmerText(runningCustom.renderer), '正在压缩…', 'runningSummary 覆盖通用运行中文案')
  runningCustom.unmount()

  const emptyText = mountGroup(cardElement({ node: commandNode({ outcome: { kind: 'success', text: '' } }), t }), DEFAULT_GROUP)
  assert.equal(shimmerText(emptyText.renderer), '', '空串文本按官方 `text ?? ...` 原样保留')
  emptyText.unmount()

  const done = mountGroup(cardElement({ node: commandNode({ outcome: { kind: 'success' } }), t }), DEFAULT_GROUP)
  assert.equal(shimmerText(done.renderer), 'command.done', '成功但无文本回落 command.done')
  assert.equal(done.renderer.root.findByProps({ 'data-variant': 'others' }).props['data-state'], 'ok')
  done.unmount()

  const failed = mountGroup(cardElement({ node: commandNode({ outcome: { kind: 'error' } }), t }), DEFAULT_GROUP)
  assert.equal(shimmerText(failed.renderer), 'command.failed')
  assert.equal(failed.renderer.root.findByProps({ 'data-variant': 'others' }).props['data-state'], 'error')
  assert.ok(calls.some(call => call.key === 'row.failed'), '错误状态播报 row.failed')
})

test('AutoGenericCommandCard：多行文本才可展开，单行文本不可展开；卡片 done 由 outcome !== null 派生', () => {
  const { t } = makeChatT()

  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'next-call' })
  const multiline = mountGroup(cardElement({
    node: commandNode({ outcome: { kind: 'success', text: '第一行\n第二行' } }),
    t,
  }), DEFAULT_GROUP)
  assert.equal(shimmerText(multiline.renderer), '第一行\n第二行', '摘要承载完整结算文本')
  assert.equal(isExpandable(multiline.renderer), true)
  assert.equal(isOpen(multiline.renderer), true, 'next-call 且当前最新 → 自动展开')
  assert.equal(preText(multiline.renderer), '第一行\n第二行')
  assert.equal(disclosure(multiline.renderer).props['data-title'], '/demo')
  // 已结算 error 走 done=true：self 时机下不自动展开。
  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'self' })
  assert.equal(isOpen(multiline.renderer), false, 'state !== running → done=true → self 收起')
  multiline.unmount()

  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'group' })
  const single = mountGroup(cardElement({
    node: commandNode({ outcome: { kind: 'success', text: '单行输出' } }),
    t,
  }), DEFAULT_GROUP)
  assert.equal(shimmerText(single.renderer), '单行输出')
  assert.equal(isExpandable(single.renderer), false, '单行文本不提供展开正文')
  assert.equal(isOpen(single.renderer), false)
})

// ── 3. makeAutoCompactionNodeView ────────────────────────────────────────

/**
 * 构造记录 props 的官方 inner 桩。
 * @param {string} [testId] - 渲染节点的 data-testid。
 * @returns {{ Inner: Function, calls: object[] }} 桩组件与调用记录。
 */
function makeInner(testId = 'official-inner') {
  const calls = []
  function Inner(props) {
    calls.push(props)
    return React.createElement('div', { 'data-testid': testId })
  }
  return { Inner, calls }
}

/**
 * 构造自动压缩节点的外层 ChatNode 形状。
 * @param {object} data - CompactionSummaryNode 或 CompactionProgress。
 * @param {object} [overrides] - anchorSeq/location 覆盖。
 * @returns {object} ChatNode。
 */
function compactionChatNode(data, overrides = {}) {
  return {
    kind: 'compaction',
    anchorSeq: 10,
    location: { kind: 'step', step: { step: 5 } },
    data,
    ...overrides,
  }
}

test('makeAutoCompactionNodeView：非 progress（结构化摘要）原样委托 inner；progress 按官方逻辑渲染受控状态行', () => {
  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'next-call' })
  const { Inner, calls } = makeInner()
  const Wrapped = makeAutoCompactionNodeView(Inner)
  const { t, calls: tCalls } = makeChatT()
  const opener = async () => null
  const preview = selector => selector(true)

  // 非 progress：结构化摘要节点 → inner，且 props 完整透传。
  const summaryNode = compactionChatNode({
    kind: 'compaction',
    seq: 4,
    time: 0,
    summaryEventSeq: 3,
    shadowedItemCount: 2,
    shadowedTokenCount: 30,
  })
  const baseProps = { node: summaryNode, openCompaction: opener, useCompactionPreview: preview, t, extra: 'passthrough' }
  const summaryView = mountGroup(React.createElement(Wrapped, baseProps), DEFAULT_GROUP)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].node, summaryNode)
  assert.equal(calls[0].openCompaction, opener)
  assert.equal(calls[0].useCompactionPreview, preview)
  assert.equal(calls[0].t, t)
  assert.equal(calls[0].extra, 'passthrough', '其余 props 原样透传')
  assert.equal(summaryView.renderer.root.findAllByProps({ 'data-testid': 'official-inner' }).length, 1)
  assert.equal(summaryView.renderer.root.findAllByProps({ 'data-variant': 'others' }).length, 0, '不得渲染受控状态行')
  summaryView.unmount()
  calls.length = 0

  // progress running
  const runningView = mountGroup(React.createElement(Wrapped, {
    ...baseProps,
    node: compactionChatNode({ kind: 'compaction-progress', status: 'running' }),
  }), DEFAULT_GROUP)
  assert.equal(calls.length, 0, 'progress 不调用 inner')
  assert.equal(runningView.renderer.root.findByProps({ 'data-variant': 'others' }).props['data-state'], 'running')
  assert.equal(disclosure(runningView.renderer).props['data-title'], 'message.compaction.commandTitle')
  assert.equal(disclosure(runningView.renderer).props['data-running'], 'true')
  assert.equal(shimmerText(runningView.renderer), 'message.compaction.running')
  assert.equal(isExpandable(runningView.renderer), false)
  assert.equal(isOpen(runningView.renderer), false)
  runningView.unmount()

  // progress ended 无 error → ok + command.done，body=null
  const okView = mountGroup(React.createElement(Wrapped, {
    ...baseProps,
    node: compactionChatNode({ kind: 'compaction-progress', status: 'ended' }),
  }), DEFAULT_GROUP)
  assert.equal(calls.length, 0)
  assert.equal(okView.renderer.root.findByProps({ 'data-variant': 'others' }).props['data-state'], 'ok')
  assert.equal(shimmerText(okView.renderer), 'command.done')
  assert.equal(isExpandable(okView.renderer), false)
  assert.equal(isOpen(okView.renderer), false)
  okView.unmount()

  // progress ended 单行 error → error + 原错误文案，body=null（不可展开）
  const errorView = mountGroup(React.createElement(Wrapped, {
    ...baseProps,
    node: compactionChatNode({ kind: 'compaction-progress', status: 'ended', error: '压缩失败' }),
  }), DEFAULT_GROUP)
  assert.equal(calls.length, 0)
  assert.equal(errorView.renderer.root.findByProps({ 'data-variant': 'others' }).props['data-state'], 'error')
  assert.equal(shimmerText(errorView.renderer), '压缩失败')
  assert.equal(isExpandable(errorView.renderer), false, '单行错误不提供正文')
  assert.equal(isOpen(errorView.renderer), false)
  assert.equal(summaryError(errorView.renderer), true)
  assert.ok(hiddenTexts(errorView.renderer).includes('row.failed'))
  errorView.unmount()

  // progress interrupted → message.taskStopped 作为 error
  const interruptedView = mountGroup(React.createElement(Wrapped, {
    ...baseProps,
    node: compactionChatNode({ kind: 'compaction-progress', status: 'interrupted' }),
  }), DEFAULT_GROUP)
  assert.equal(interruptedView.renderer.root.findByProps({ 'data-variant': 'others' }).props['data-state'], 'error')
  assert.equal(shimmerText(interruptedView.renderer), 'message.taskStopped')
  assert.equal(isExpandable(interruptedView.renderer), false)
  interruptedView.unmount()

  // 多行 error：body 为完整 error；坐标来自外层 ChatNode 的 Provider。
  const multiNode = compactionChatNode({ kind: 'compaction-progress', status: 'ended', error: '第一行\n第二行' })
  const multiView = mountGroup(React.createElement(Wrapped, { ...baseProps, node: multiNode }), DEFAULT_GROUP)
  assert.equal(isExpandable(multiView.renderer), true)
  assert.equal(isOpen(multiView.renderer), true, 'next-call 且 anchorSeq=10 与组最新 10 对齐 → 自动展开')
  assert.equal(preText(multiView.renderer), '第一行\n第二行')
  assert.equal(multiView.renderer.root.findByProps({ 'data-variant': 'others' }).props['data-state'], 'error')
  multiView.update(
    React.createElement(Wrapped, { ...baseProps, node: multiNode }),
    { ...DEFAULT_GROUP, latestStartedAnchorSeq: 11 },
  )
  assert.equal(isOpen(multiView.renderer), false, '组内出现更新操作后收起（证明 Provider 传入了 anchorSeq）')
  multiView.update(
    React.createElement(Wrapped, { ...baseProps, node: multiNode }),
    { ...DEFAULT_GROUP, latestStartedAnchorSeq: 10 },
  )
  assert.equal(isOpen(multiView.renderer), true)
  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'self' })
  assert.equal(isOpen(multiView.renderer), false, '已结算 error → done=true → self 时机收起')
  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'next-call' })
  assert.equal(isOpen(multiView.renderer), true)
  setSettings({ commandAutoExpand: false, commandCollapseTiming: 'next-call' })
  assert.equal(isOpen(multiView.renderer), false, 'commandAutoExpand=false 关闭自动展开')
  assert.ok(tCalls.some(call => call.key === 'message.compaction.commandTitle'))
})

test('makeAutoCompactionNodeView：progress ↔ 结构化摘要切换时委托关系正确且不抛 Hook 错误', () => {
  const { Inner, calls } = makeInner()
  const Wrapped = makeAutoCompactionNodeView(Inner)
  const { t } = makeChatT()
  const progressProps = {
    node: compactionChatNode({ kind: 'compaction-progress', status: 'running' }),
    openCompaction: undefined,
    useCompactionPreview: selector => selector(true),
    t,
  }
  const summaryProps = {
    ...progressProps,
    node: compactionChatNode({
      kind: 'compaction',
      seq: 4,
      time: 0,
      summaryEventSeq: null,
      shadowedItemCount: null,
      shadowedTokenCount: null,
    }),
  }
  const view = mountGroup(React.createElement(Wrapped, progressProps), DEFAULT_GROUP)
  assert.equal(calls.length, 0)
  assert.equal(view.renderer.root.findAllByProps({ 'data-variant': 'others' }).length, 1)
  view.update(React.createElement(Wrapped, summaryProps), DEFAULT_GROUP)
  assert.equal(calls.length, 1, '切到结构化摘要时委托 inner')
  assert.equal(view.renderer.root.findAllByProps({ 'data-variant': 'others' }).length, 0)
  assert.equal(view.renderer.root.findAllByProps({ 'data-testid': 'official-inner' }).length, 1)
  view.update(React.createElement(Wrapped, progressProps), DEFAULT_GROUP)
  assert.equal(calls.length, 1, '切回 progress 不再次调用 inner')
  assert.equal(view.renderer.root.findAllByProps({ 'data-variant': 'others' }).length, 1)
})

// ── 4. makeAutoManualCompactionNodeView ──────────────────────────────────

/**
 * 构造 manual-compaction 外层 ChatNode。
 * @param {object} data - `{ command, compaction }`。
 * @param {object} [overrides] - anchorSeq/location 覆盖。
 * @returns {object} ChatNode。
 */
function manualChatNode(data, overrides = {}) {
  return {
    kind: 'manual-compaction',
    anchorSeq: 10,
    location: { kind: 'step', step: { step: 5 } },
    data,
    ...overrides,
  }
}

test('makeAutoManualCompactionNodeView：compaction 非 null 时原样委托 inner（保留 CompactionItem 侧栏导航）', () => {
  const { Inner, calls } = makeInner()
  const Wrapped = makeAutoManualCompactionNodeView(Inner)
  let previewCalls = 0
  const preview = selector => { previewCalls += 1; return selector(true) }
  const opener = async () => null
  const { t } = makeChatT()
  const node = manualChatNode({
    command: commandNode({ outcome: { kind: 'success', text: '压缩完成' } }),
    compaction: {
      kind: 'compaction',
      seq: 2,
      time: 0,
      summaryEventSeq: 3,
      shadowedItemCount: 5,
      shadowedTokenCount: 50,
    },
  })
  const props = { node, openCompaction: opener, useCompactionPreview: preview, t, extra: 'passthrough' }
  const view = mountGroup(React.createElement(Wrapped, props), DEFAULT_GROUP)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].node, node)
  assert.equal(calls[0].openCompaction, opener)
  assert.equal(calls[0].useCompactionPreview, preview)
  assert.equal(calls[0].t, t)
  assert.equal(calls[0].extra, 'passthrough')
  assert.equal(previewCalls, 0, 'wrapper 不为委托路径额外调用注入 hook')
  assert.equal(view.renderer.root.findAllByProps({ 'data-testid': 'official-inner' }).length, 1)
  assert.equal(view.renderer.root.findAllByProps({ 'data-variant': 'others' }).length, 0)
})

test('makeAutoManualCompactionNodeView：compaction=null 走 generic fallback（运行中/已结算/错误）', () => {
  const { Inner, calls } = makeInner()
  const Wrapped = makeAutoManualCompactionNodeView(Inner)
  const { t } = makeChatT()
  const opener = async () => null
  const makePreview = (available, log = []) => {
    const preview = (selector) => {
      log.push(selector)
      return selector(available)
    }
    return { preview, log }
  }

  // 运行中：message.compaction.running 作为 runningSummary。
  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'group' })
  const runningLog = []
  const runningPreview = makePreview(true, runningLog).preview
  const runningView = mountGroup(React.createElement(Wrapped, {
    node: manualChatNode({ command: commandNode({ name: '/compact', outcome: null }), compaction: null }),
    openCompaction: opener,
    useCompactionPreview: runningPreview,
    t,
  }), DEFAULT_GROUP)
  assert.equal(calls.length, 0, 'fallback 不调用 inner')
  assert.equal(runningLog.length, 1, '无条件调用一次 useCompactionPreview')
  assert.equal(runningLog[0](true), true)
  assert.equal(runningLog[0](false), false)
  assert.equal(runningView.renderer.root.findByProps({ 'data-variant': 'others' }).props['data-state'], 'running')
  assert.equal(disclosure(runningView.renderer).props['data-title'], '/compact')
  assert.equal(shimmerText(runningView.renderer), 'message.compaction.running')
  assert.equal(isExpandable(runningView.renderer), false)
  runningView.unmount()

  // 已结算成功 + 多行：走 generic 卡，坐标由外层 manual-compaction 节点 Provider 提供。
  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'next-call' })
  const doneLog = []
  const donePreview = makePreview(false, doneLog).preview
  const settledView = mountGroup(React.createElement(Wrapped, {
    node: manualChatNode({
      command: commandNode({ name: '/compact', outcome: { kind: 'success', text: '已压缩\n详细结果' } }),
      compaction: null,
    }),
    openCompaction: opener,
    useCompactionPreview: donePreview,
    t,
  }), DEFAULT_GROUP)
  assert.equal(calls.length, 0)
  assert.equal(doneLog.length, 1)
  assert.equal(settledView.renderer.root.findByProps({ 'data-variant': 'others' }).props['data-state'], 'ok')
  assert.equal(shimmerText(settledView.renderer), '已压缩\n详细结果')
  assert.equal(isExpandable(settledView.renderer), true)
  assert.equal(isOpen(settledView.renderer), true)
  assert.equal(preText(settledView.renderer), '已压缩\n详细结果')
  settledView.update(
    React.createElement(Wrapped, {
      node: manualChatNode({
        command: commandNode({ name: '/compact', outcome: { kind: 'success', text: '已压缩\n详细结果' } }),
        compaction: null,
      }),
      openCompaction: opener,
      useCompactionPreview: donePreview,
      t,
    }),
    { ...DEFAULT_GROUP, latestStartedAnchorSeq: 11 },
  )
  assert.equal(isOpen(settledView.renderer), false, 'Provider 传入了外层节点 anchorSeq=10')
  settledView.unmount()

  // 已结算错误单行：state error、失败摘要与 a11y 保留；无换行则不可展开。
  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'group' })
  const errorView = mountGroup(React.createElement(Wrapped, {
    node: manualChatNode({
      command: commandNode({ name: '/compact', outcome: { kind: 'error', text: '失败原因' } }),
      compaction: null,
    }),
    openCompaction: opener,
    useCompactionPreview: makePreview(true).preview,
    t,
  }), DEFAULT_GROUP)
  assert.equal(errorView.renderer.root.findByProps({ 'data-variant': 'others' }).props['data-state'], 'error')
  assert.equal(shimmerText(errorView.renderer), '失败原因')
  assert.equal(isExpandable(errorView.renderer), false)
  assert.equal(isOpen(errorView.renderer), false)
  assert.ok(hiddenTexts(errorView.renderer).includes('row.failed'))
})

test('makeAutoManualCompactionNodeView：null ↔ 结构化压缩切换不抛 Hook 错误；fallback 侧栏打开器有可用性门控', () => {
  const { Inner, calls } = makeInner()
  const Wrapped = makeAutoManualCompactionNodeView(Inner)
  let previewCalls = 0
  const preview = selector => { previewCalls += 1; return selector(true) }
  const { t } = makeChatT()
  const command = commandNode({ name: '/compact', outcome: null })
  const fallbackProps = {
    node: manualChatNode({ command, compaction: null }),
    openCompaction: async () => null,
    useCompactionPreview: preview,
    t,
  }
  const structuredProps = {
    ...fallbackProps,
    node: manualChatNode({
      command,
      compaction: {
        kind: 'compaction',
        seq: 4,
        time: 0,
        summaryEventSeq: 3,
        shadowedItemCount: 1,
        shadowedTokenCount: 10,
      },
    }),
  }
  const view = mountGroup(React.createElement(Wrapped, fallbackProps), DEFAULT_GROUP)
  assert.equal(calls.length, 0)
  assert.equal(previewCalls, 1)
  assert.equal(view.renderer.root.findAllByProps({ 'data-variant': 'others' }).length, 1)
  view.update(React.createElement(Wrapped, structuredProps), DEFAULT_GROUP)
  assert.equal(calls.length, 1, '结构化压缩委托 inner')
  assert.equal(view.renderer.root.findAllByProps({ 'data-testid': 'official-inner' }).length, 1)
  assert.equal(view.renderer.root.findAllByProps({ 'data-variant': 'others' }).length, 0)
  view.update(React.createElement(Wrapped, fallbackProps), DEFAULT_GROUP)
  assert.equal(calls.length, 1)
  assert.equal(previewCalls, 2, '切回 fallback 重新挂载并再次调用 hook')
  assert.equal(view.renderer.root.findAllByProps({ 'data-variant': 'others' }).length, 1)

  const opener = async () => null
  assert.equal(availableCompactionOpener(true, opener), opener)
  assert.equal(availableCompactionOpener(false, opener), undefined)
  assert.equal(availableCompactionOpener(true, undefined), undefined)
})

// ── 5. AutoTeamCommandRow ────────────────────────────────────────────────

/**
 * 构造团队命令行宿主元素。
 * @param {object} node - CommandNode。
 * @param {Function} t - ui-agent-team 翻译函数。
 * @param {object} [coords] - 行坐标。
 * @returns {object} React 元素。
 */
function teamElement(node, t, coords = { step: 5, anchorSeq: 10 }) {
  return React.createElement(
    RowCoordinatesContext.Provider,
    { value: coords },
    React.createElement(AutoTeamCommandRow, { node, t }),
  )
}

test('AutoTeamCommandRow：running/done、单行/多行/failed 的 expandable 门控与 data-*/aria 保留', () => {
  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'group' })
  const { t, calls } = makeTeamT()

  // running：outcome=null，无正文，不可展开，aria-busy。
  const runningView = mountGroup(teamElement(commandNode({ name: 'team', outcome: null }), t), DEFAULT_GROUP)
  const runningRoot = runningView.renderer.root.findByProps({ 'data-team-command': true })
  assert.equal(runningRoot.props['data-state'], 'running')
  assert.equal(runningRoot.props['aria-busy'], true)
  assert.equal(disclosure(runningView.renderer).props['data-title'], '智能体团队协作')
  assert.equal(disclosure(runningView.renderer).props['data-running'], 'true')
  assert.equal(shimmerText(runningView.renderer), '执行中')
  assert.equal(isExpandable(runningView.renderer), false)
  assert.equal(isOpen(runningView.renderer), false)
  clickRow(runningView.renderer)
  assert.equal(isOpen(runningView.renderer), false, 'running 行即使点击也不展开')
  runningView.unmount()

  // done 成功单行：非失败且无换行 → 不可展开。
  const singleView = mountGroup(teamElement(commandNode({
    name: 'team',
    outcome: { kind: 'success', text: '已完成输出' },
  }), t), DEFAULT_GROUP)
  const singleRoot = singleView.renderer.root.findByProps({ 'data-team-command': true })
  assert.equal(singleRoot.props['data-state'], 'ok')
  assert.equal(singleRoot.props['aria-busy'], undefined)
  assert.equal(shimmerText(singleView.renderer), '已完成输出')
  assert.equal(isExpandable(singleView.renderer), false, '成功单行文本不可展开')
  assert.equal(isOpen(singleView.renderer), false)
  clickRow(singleView.renderer)
  assert.equal(isOpen(singleView.renderer), false)
  singleView.unmount()

  // done 成功空文本：摘要回落 command.done，不可展开。
  const emptyView = mountGroup(teamElement(commandNode({
    name: 'team',
    outcome: { kind: 'success', text: '' },
  }), t), DEFAULT_GROUP)
  assert.equal(shimmerText(emptyView.renderer), '已完成')
  assert.equal(isExpandable(emptyView.renderer), false)
  emptyView.unmount()

  // 失败单行：failed 使单行也可展开；摘要使用 failedReason + 首个非空行。
  const failedView = mountGroup(teamElement(commandNode({
    name: 'team',
    outcome: { kind: 'error', text: '权限不足' },
  }), t), DEFAULT_GROUP)
  const failedRoot = failedView.renderer.root.findByProps({ 'data-team-command': true })
  assert.equal(failedRoot.props['data-state'], 'error')
  assert.equal(failedRoot.props['aria-busy'], undefined)
  assert.equal(shimmerText(failedView.renderer), '执行失败：权限不足')
  assert.equal(summaryError(failedView.renderer), true)
  const failedPre = failedView.renderer.root.findByType('pre')
  assert.equal(failedPre.props['data-error'], true)
  assert.equal(isExpandable(failedView.renderer), true, '失败文本即使单行也可展开')
  assert.equal(isOpen(failedView.renderer), true, '当前轮组自动展开窗口内 → 展开')
  assert.equal(preText(failedView.renderer), '权限不足')
  assert.ok(calls.some(call => call.key === 'command.failedReason'
    && call.params?.reason === '权限不足'), 'failedReason 收到首行 reason')
  failedView.unmount()

  // 失败多行：摘要只取首行，正文保留完整多行。
  const multiErrorView = mountGroup(teamElement(commandNode({
    name: 'team',
    outcome: { kind: 'error', text: '第一行错误\n第二行详情' },
  }), t), DEFAULT_GROUP)
  assert.equal(shimmerText(multiErrorView.renderer), '执行失败：第一行错误')
  assert.equal(isExpandable(multiErrorView.renderer), true)
  assert.equal(isOpen(multiErrorView.renderer), true)
  assert.equal(preText(multiErrorView.renderer), '第一行错误\n第二行详情')
  multiErrorView.unmount()

  // 失败但无文本：摘要是 command.failed，body undefined → 不可展开。
  const bareErrorView = mountGroup(teamElement(commandNode({
    name: 'team',
    outcome: { kind: 'error' },
  }), t), DEFAULT_GROUP)
  assert.equal(shimmerText(bareErrorView.renderer), '执行失败')
  assert.equal(isExpandable(bareErrorView.renderer), false)
  assert.equal(isOpen(bareErrorView.renderer), false)
})

test('AutoTeamCommandRow：自动展开跟随 commandAutoExpand/组状态/四个时机，手动 toggle 生效', () => {
  const { t } = makeTeamT()
  const multiline = commandNode({ name: 'team', outcome: { kind: 'success', text: '第一行\n第二行' } })

  // 正向：next-call 且自己最新 → 展开；更新操作出现 → 收起；next-node 按 step；group 恒展开。
  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'next-call' })
  const positive = mountGroup(teamElement(multiline, t), DEFAULT_GROUP)
  assert.equal(isExpandable(positive.renderer), true)
  assert.equal(isOpen(positive.renderer), true)
  assert.equal(preText(positive.renderer), '第一行\n第二行')
  positive.update(teamElement(multiline, t), { ...DEFAULT_GROUP, latestStartedAnchorSeq: 11 })
  assert.equal(isOpen(positive.renderer), false, '下一条操作出现时 next-call 收起')
  positive.unmount()

  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'next-node' })
  const byStep = mountGroup(teamElement(multiline, t), DEFAULT_GROUP)
  assert.equal(isOpen(byStep.renderer), true, '同批 step 保持展开')
  byStep.update(teamElement(multiline, t), { ...DEFAULT_GROUP, latestStep: 6 })
  assert.equal(isOpen(byStep.renderer), false, '下一批出现时 next-node 收起')
  byStep.unmount()

  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'group' })
  const byGroup = mountGroup(teamElement(multiline, t), {
    ...DEFAULT_GROUP,
    latestStep: 9,
    latestStartedAnchorSeq: 99,
  })
  assert.equal(isOpen(byGroup.renderer), true, 'group 时机留到组收起')
  byGroup.unmount()

  // 各门控场景：都不自动展开，但手动 toggle 仍可打开。
  const closedScenarios = [
    {
      name: 'commandAutoExpand=false',
      settings: { commandAutoExpand: false, commandCollapseTiming: 'group' },
      group: {},
    },
    {
      name: 'group.open=false',
      settings: { commandAutoExpand: true, commandCollapseTiming: 'group' },
      group: { open: false },
    },
    {
      name: 'group.auto=false',
      settings: { commandAutoExpand: true, commandCollapseTiming: 'group' },
      group: { auto: false },
    },
    {
      name: 'next-call 非最新',
      settings: { commandAutoExpand: true, commandCollapseTiming: 'next-call' },
      group: { latestStartedAnchorSeq: 11 },
    },
    {
      name: 'next-node 非最新一批',
      settings: { commandAutoExpand: true, commandCollapseTiming: 'next-node' },
      group: { latestStep: 6 },
    },
    {
      name: 'self 且已结算（done=true）',
      settings: { commandAutoExpand: true, commandCollapseTiming: 'self' },
      group: {},
    },
  ]
  for (const scenario of closedScenarios) {
    setSettings(scenario.settings)
    const group = { ...DEFAULT_GROUP, ...scenario.group }
    const view = mountGroup(teamElement(multiline, t, { step: 5, anchorSeq: 10 }), group)
    assert.equal(isExpandable(view.renderer), true, scenario.name)
    assert.equal(isOpen(view.renderer), false, `${scenario.name} 不得自动展开`)
    clickRow(view.renderer)
    assert.equal(isOpen(view.renderer), true, `${scenario.name}：手动 toggle 仍可打开`)
    clickRow(view.renderer)
    assert.equal(isOpen(view.renderer), false, `${scenario.name}：手动再次 toggle 可收起`)
    view.unmount()
  }
})

// ── 6. AutoCommandNodeView 与坐标 Provider ───────────────────────────────

/**
 * 读取 `RowCoordinatesContext` 的探针组件。
 * @returns {object} 显示 step/anchorSeq 的 span。
 */
function CoordinatesProbe() {
  const coords = React.useContext(RowCoordinatesContext)
  return React.createElement(
    'span',
    { 'data-testid': 'coords' },
    `${coords?.step ?? 'none'}/${coords?.anchorSeq ?? 'none'}`,
  )
}

/**
 * 构造外层 command ChatNode。
 * @param {object} [options] - name/outcome/anchorSeq/step 覆盖。
 * @returns {object} ChatNode。
 */
function commandChatNode({ name = 'team', outcome = null, anchorSeq = 10, step = 5 } = {}) {
  return {
    kind: 'command',
    anchorSeq,
    location: { kind: 'step', step: { step } },
    data: commandNode({ name, outcome }),
  }
}

test('AutoCommandNodeView：owner/entryKey/fallback/callRow 保留，Provider 为 commandview 提供外层坐标', () => {
  const renderCalls = []
  function renderSlot(key, owner, opts) {
    renderCalls.push({ key, owner, opts })
    return React.createElement(CoordinatesProbe)
  }
  const { t } = makeChatT()
  const node = commandChatNode({ name: 'team' })
  const view = mountGroup(React.createElement(AutoCommandNodeView, { node, renderSlot, t }), DEFAULT_GROUP)

  assert.equal(renderCalls.length, 1)
  assert.equal(renderCalls[0].key, 'conversation.chat.commandview')
  assert.deepEqual(renderCalls[0].owner, { node: node.data }, 'owner 仍是官方 { node: data }，不混入坐标')
  assert.equal(renderCalls[0].opts.entryKey, 'team', 'entryKey 保留命令名')
  const fallback = renderCalls[0].opts.fallback
  assert.equal(fallback.type, AutoGenericCommandCard)
  assert.equal(fallback.props.node, node.data)
  assert.equal(fallback.props.t, t)
  assert.equal(textOf(view.renderer.root.findByProps({ 'data-testid': 'coords' })), '5/10',
    'Provider 值来自外层 ChatNode 的 location.step.step 与 anchorSeq')
  assert.equal(view.renderer.root.findAllByProps({ className: 'css-callRow' }).length, 1,
    '保留 css.callRow 外层容器')
  assert.deepEqual(renderCalls[0].owner, { node: node.data }, 'owner 不携带坐标字段')

  // 命令名缺失：entryKey 为空串（官方 command.name ?? ''）。
  renderCalls.length = 0
  const nameless = commandChatNode({ name: null })
  view.update(React.createElement(AutoCommandNodeView, { node: nameless, renderSlot, t }), DEFAULT_GROUP)
  assert.equal(renderCalls[0].opts.entryKey, '')
})

test('AutoCommandNodeView：fallback 里的 AutoGenericCommandCard 使用 Provider 坐标受控自动展开', () => {
  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'next-call' })
  const { t } = makeChatT()
  const node = commandChatNode({
    name: 'unregistered',
    outcome: { kind: 'success', text: '第一行\n第二行' },
    anchorSeq: 10,
    step: 5,
  })
  // 未注册 key → 官方 renderSlot 渲染 fallback；这里用桩直接返回 opts.fallback。
  const renderSlot = (_key, _owner, opts) => opts.fallback
  const view = mountGroup(React.createElement(AutoCommandNodeView, { node, renderSlot, t }), DEFAULT_GROUP)
  assert.equal(isExpandable(view.renderer), true)
  assert.equal(isOpen(view.renderer), true, 'fallback 在 Provider 内读取坐标并自动展开')
  assert.equal(preText(view.renderer), '第一行\n第二行')
  view.update(
    React.createElement(AutoCommandNodeView, { node, renderSlot, t }),
    { ...DEFAULT_GROUP, latestStartedAnchorSeq: 11 },
  )
  assert.equal(isOpen(view.renderer), false, '出现更新操作后 fallback 收起（坐标来自外层命令节点）')
  view.update(
    React.createElement(AutoCommandNodeView, { node, renderSlot, t }),
    { ...DEFAULT_GROUP, latestStep: 6 },
  )
  setSettings({ commandAutoExpand: false, commandCollapseTiming: 'next-call' })
  assert.equal(isOpen(view.renderer), false)
})

test('AutoCommandNodeView：commandview:team 的 AutoTeamCommandRow 通过 Provider 获得坐标并受控展开', () => {
  setSettings({ commandAutoExpand: true, commandCollapseTiming: 'next-call' })
  const { t: teamT } = makeTeamT()
  const { t: chatT } = makeChatT()
  const node = commandChatNode({
    name: 'team',
    outcome: { kind: 'success', text: '任务一\n任务二' },
    anchorSeq: 10,
    step: 5,
  })
  const renderSlot = (key, owner, opts) => {
    assert.equal(key, 'conversation.chat.commandview')
    assert.equal(opts.entryKey, 'team')
    return React.createElement(AutoTeamCommandRow, { node: owner.node, t: teamT })
  }
  const view = mountGroup(React.createElement(AutoCommandNodeView, { node, renderSlot, t: chatT }), DEFAULT_GROUP)
  assert.equal(view.renderer.root.findAllByProps({ 'data-team-command': true }).length, 1)
  assert.equal(isOpen(view.renderer), true, 'team 行在 Provider 内自动展开')
  assert.equal(preText(view.renderer), '任务一\n任务二')
  view.update(
    React.createElement(AutoCommandNodeView, { node, renderSlot, t: chatT }),
    { ...DEFAULT_GROUP, latestStartedAnchorSeq: 11 },
  )
  assert.equal(isOpen(view.renderer), false, 'next-call 下更新操作出现后 team 行收起')
})
