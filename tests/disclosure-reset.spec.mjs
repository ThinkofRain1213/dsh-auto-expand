/**
 * 外层 Turn 的 disclosure reset 在两条内层链路上的行为测试。
 *
 * 官方 `ChatNodeSeat` 在整轮被隐藏并正在收起时递增 `disclosureReset`；官方
 * `useDisclosure` 检测版本变化即重置。本插件把内层行的 disclosure 换成了
 * `useAutoDisclosure`，若不订阅这个版本，手动展开的思考/工具行在整轮折叠再
 * 展开后不会回到官方的折叠态——这次审查把它确认为真实语义缺口。
 *
 * 本文件验证两条消费链路都通过 `DisclosureResetContext` 订阅同一个
 * `SnapshotStore<number>`，并在版本变化后回到**当前** `autoOpen`：
 *   1. 思考路径 —— **真实的 `AutoReasoningRow` 组件**；
 *   2. 工具路径 —— 生产的 `useAutoToolDisclosure`。
 *
 * ## 为什么是真实组件而不是探针
 *
 * 复刻接线的探针与源码脱节后仍会通过（把 `AutoReasoningRow` 的 reset 接线
 * 删掉，探针照样绿）——那正是本次审查否定的测试有效性缺陷。这里改为在
 * `module.registerHooks` 的加载期 shim 之下**渲染生产组件本身**：
 *
 * - `@deepseek-ai/dsh-client-ui-primitives` 的 `lib/index.js` 会拉进 `clsx`、
 *   `react-dom`、shiki 等未安装的 devDependency，因此用最小替身导出本组件
 *   真正用到的三个符号（`DisclosureRow` / `TextShimmer` /
 *   `IconThinkOutlineRegular`）；
 * - CSS Modules 由 Node 测试运行器直接加载会报未知扩展名，替身导出
 *   「任意键都返回稳定类名」的 Proxy；
 * - `@deepseek-ai/dsh-client-store` 的引擎依赖 `zustand` 未安装，替身提供本
 *   插件用到的 `SnapshotStore` 四个成员。
 *
 * 思考状态从渲染出的 `DisclosureRow` 的 `open` prop 读取——这是生产组件把
 * `useAutoDisclosure().open` 交给官方行的真实出口；用户操作通过同一实例的
 * `onToggle` 触发，即生产 `toggle` 的接线。`following` 是 hook 自身的契约，
 * 由 `auto-disclosure.spec.mjs` 的 R 组直接断言，这里不重复。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import React from 'react'
import TestRenderer from 'react-test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/**
 * 官方 store 包的最小替身。
 *
 * 只实现本插件消费的四个成员；`update` 用结构化克隆模拟 immer 草稿语义
 * （测试不写它，仅保证接口完整）。
 */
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

/**
 * 官方 UI primitives 的最小替身。
 *
 * 只导出 `AutoReasoningRow` 用到的三个符号。`DisclosureRow` 把生产组件传入的
 * `open` / `onToggle` / `collapsedContent` / `children` 原样落到宿主节点上，
 * 测试因此可以从真实渲染结果读取披露状态并触发用户操作。
 */
const PRIMITIVES_DOUBLE = `import { createElement } from 'react'
export function DisclosureRow(props) {
  return createElement(
    'div',
    {
      'data-testid': 'disclosure-row',
      'data-open': props.open ? 'true' : 'false',
      onClick: props.onToggle,
    },
    props.collapsedContent,
    props.children,
  )
}
export function TextShimmer({ children }) {
  return createElement('span', null, children)
}
export function IconThinkOutlineRegular() {
  return null
}
export function JsonBlock({ label }) {
  return createElement('div', { 'data-testid': 'json-block' }, label)
}`

/** CSS Modules 的最小替身：任意键都返回稳定类名。 */
const CSS_MODULE_DOUBLE = `export default new Proxy({}, {
  get: (_, key) => (typeof key === 'string' ? 'css-' + key : undefined),
})`

registerHooks({
  /**
   * 用内联源码顶替宿主专属模块的**加载**结果；其余 URL 原样交给 Node。
   *
   * 这里拦截 `load` 而不是改写 `resolve`：替身源码需要 `import 'react'`，
   * 而 `data:` URL 不是层级式 base，裸 specifier 无法从它解析；保留真实的
   * `file:` URL 才能沿用 Node 的包解析。同一个 URL 只求值一次，生产组件与
   * 测试因此拿到**同一个**模块实例（`DisclosureRow` 才能被 `findByType` 定位）。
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
const { createSnapshotStore } = await import('@deepseek-ai/dsh-client-store')
const { DisclosureRow } = await import('@deepseek-ai/dsh-client-ui-primitives/client')
const { AutoReasoningRow } = await import('../src/client/assistant/AutoReasoningRow.tsx')
const { DisclosureResetContext, useDisclosureResetVersion } = await import(
  '../src/client/disclosure-reset-context.ts'
)
const { GroupOpenContext } = await import('../src/client/group-open-context.ts')
const { ToolRowContext } = await import('../src/client/tool/tool-row-context.ts')
const { useAutoToolDisclosure } = await import('../src/client/tool/use-tool-disclosure.ts')
const { AutoNodeSeat } = await import('../src/client/flow/AutoNodeSeat.tsx')

/** 最近一次渲染得到的工具行 disclosure。 */
let tool

/** 最近一次渲染读到的重置版本。 */
let version

/** 展示策略替身：折叠态预览可用（只影响 `data-preview`，不参与本文件断言）。 */
function usePresentation(selector) {
  return selector({ settledReasoningPreview: true })
}

/** 正文 Slot 替身：展开时渲染一个可定位的占位。 */
function renderSlot() {
  return React.createElement('div', { 'data-testid': 'reasoning-body' })
}

/** 本地化替身：直接返回 key。 */
function t(key) {
  return key
}

/**
 * 工具路径探针：直接调用生产的 `useAutoToolDisclosure`。
 * @returns {null} 不渲染任何内容。
 */
function ToolProbe() {
  tool = useAutoToolDisclosure()
  return null
}

/**
 * 只读版本探针（无 Provider 场景）。
 * @returns {null} 不渲染任何内容。
 */
function VersionProbe() {
  version = useDisclosureResetVersion()
  return null
}

/**
 * 把两条链路放进同一个外层 Turn 座位里。
 *
 * 思考路径渲染的是**生产 `AutoReasoningRow`**，没有任何接线副本。
 * @param {object} props - store、组状态、工具行状态与思考坐标。
 * @returns {object} React 元素。
 */
function Tree({ store, group, row, running, step, anchorSeq }) {
  return React.createElement(
    DisclosureResetContext.Provider,
    { value: store },
    React.createElement(
      GroupOpenContext.Provider,
      { value: group },
      React.createElement(
        ToolRowContext.Provider,
        { value: row },
        React.createElement(AutoReasoningRow, {
          step,
          anchorSeq,
          text: '思考内容',
          running,
          usePresentation,
          renderSlot,
          t,
        }),
        React.createElement(ToolProbe),
      ),
    ),
  )
}

/** 「当前轮」组状态：展开、处于自动窗口、两个坐标都指向本行。 */
const CURRENT_GROUP = {
  open: true, auto: true, latestStep: 5, latestStartedAnchorSeq: 10,
}

/** 「历史轮」组状态：被手动展开，但不在自动窗口内。 */
const HISTORY_GROUP = {
  open: true, auto: false, latestStep: 5, latestStartedAnchorSeq: 10,
}

/** 工具行的节点信号：已开始、未完成、最新。 */
const ROW = { step: 5, anchorSeq: 10, started: true, done: false }

/**
 * 挂载整棵树。
 * @param {object} store - 重置版本存储。
 * @param {object} [group] - 组状态，默认当前轮。
 * @returns {object} 渲染器。
 */
function mount(store, group = CURRENT_GROUP) {
  let renderer
  TestRenderer.act(() => {
    renderer = TestRenderer.create(React.createElement(Tree, {
      store, group, row: ROW, running: true, step: 5, anchorSeq: 10,
    }))
  })
  return renderer
}

/**
 * 用新的组状态重渲染（用于翻转 autoOpen）。
 * @param {object} renderer - `react-test-renderer` 实例。
 * @param {object} store - 重置版本存储。
 * @param {object} group - 新的组状态。
 */
function rerender(renderer, store, group) {
  TestRenderer.act(() => {
    renderer.update(React.createElement(Tree, {
      store, group, row: ROW, running: true, step: 5, anchorSeq: 10,
    }))
  })
}

/**
 * 读取真实思考行当前交给官方行的披露状态。
 * @param {object} renderer - `react-test-renderer` 实例。
 * @returns {object} `DisclosureRow` 收到的 props（含 `open` 与 `onToggle`）。
 */
function reasoningOf(renderer) {
  return renderer.root.findByType(DisclosureRow).props
}

/**
 * 模拟点击思考行的标题：调用生产组件传给 `DisclosureRow` 的 `onToggle`。
 * @param {object} renderer - `react-test-renderer` 实例。
 */
function pressReasoningToggle(renderer) {
  TestRenderer.act(() => {
    reasoningOf(renderer).onToggle()
  })
}

/**
 * 递增外层 Turn 的重置版本（模拟官方 `disclosureReset.set(...)`）。
 * @param {object} store - 重置版本存储。
 */
function bump(store) {
  TestRenderer.act(() => {
    store.set(store.getSnapshot() + 1)
  })
}

// ── 接入自检 ───────────────────────────────────────────────────────────

test('真实接入：树里渲染的是生产 AutoReasoningRow 而非探针', () => {
  const renderer = mount(createSnapshotStore(0))
  // `AutoReasoningRow` 是 `memo(...)`；`react-test-renderer` 把组件实例记在
  // 被包装的函数上，因此按 `.type` 查找。
  const component = AutoReasoningRow.type ?? AutoReasoningRow
  assert.ok(renderer.root.findByType(component), '必须挂载真实组件')
  assert.equal(reasoningOf(renderer).open, true)
})

// ── 当前轮：reset 回到展开 ─────────────────────────────────────────────

test('思考路径：手动折叠后外层 reset 回到当前自动状态（展开）', () => {
  const store = createSnapshotStore(0)
  const renderer = mount(store)
  assert.equal(reasoningOf(renderer).open, true)
  pressReasoningToggle(renderer)
  assert.equal(reasoningOf(renderer).open, false, '手动折叠应生效')
  bump(store)
  assert.equal(reasoningOf(renderer).open, true, 'reset 后按当前 autoOpen（true）派生')
})

test('工具路径：手动折叠后外层 reset 回到当前自动状态（展开）', () => {
  const store = createSnapshotStore(0)
  mount(store)
  assert.equal(tool.expanded, true)
  TestRenderer.act(() => { tool.setExpanded(false) })
  assert.equal(tool.expanded, false)
  bump(store)
  assert.equal(tool.expanded, true, 'reset 后按当前 autoOpen（true）派生')
})

test('两条路径共用同一个版本：一次递增同时重置', () => {
  const store = createSnapshotStore(0)
  const renderer = mount(store)
  pressReasoningToggle(renderer)
  TestRenderer.act(() => { tool.setExpanded(false) })
  assert.equal(reasoningOf(renderer).open, false)
  assert.equal(tool.expanded, false)
  bump(store)
  assert.equal(reasoningOf(renderer).open, true)
  assert.equal(tool.expanded, true)
})

test('连续 reset：不卸载组件也能重复响应版本变化', () => {
  const store = createSnapshotStore(0)
  const renderer = mount(store)
  pressReasoningToggle(renderer)
  bump(store)
  assert.equal(reasoningOf(renderer).open, true, '没有重挂载也会响应版本变化')
  // 再折叠一次、再重置一次，证明订阅不是一次性的。
  pressReasoningToggle(renderer)
  assert.equal(reasoningOf(renderer).open, false)
  bump(store)
  assert.equal(reasoningOf(renderer).open, true)
  renderer.unmount()
})

// ── 历史轮：reset 回到折叠 ─────────────────────────────────────────────

test('思考路径：历史自动状态（折叠）下 reset 清除手动展开', () => {
  const store = createSnapshotStore(0)
  const renderer = mount(store, HISTORY_GROUP)
  assert.equal(reasoningOf(renderer).open, false)
  pressReasoningToggle(renderer)
  assert.equal(reasoningOf(renderer).open, true, '手动展开应生效')
  bump(store)
  assert.equal(reasoningOf(renderer).open, false, 'reset 后按当前 autoOpen（false）派生')
})

test('工具路径：历史自动状态（折叠）下 reset 清除手动展开', () => {
  const store = createSnapshotStore(0)
  mount(store, HISTORY_GROUP)
  assert.equal(tool.expanded, false)
  TestRenderer.act(() => { tool.setExpanded(true) })
  assert.equal(tool.expanded, true)
  bump(store)
  assert.equal(tool.expanded, false, 'reset 后按当前 autoOpen（false）派生')
})

test('autoOpen 翻转与 reset 同时发生：按翻转后的自动状态派生', () => {
  const store = createSnapshotStore(0)
  const renderer = mount(store)
  pressReasoningToggle(renderer)
  // 组收起（autoOpen→false）与 reset 在同一轮发生。
  TestRenderer.act(() => {
    renderer.update(React.createElement(Tree, {
      store, group: HISTORY_GROUP, row: ROW, running: true, step: 5, anchorSeq: 10,
    }))
    store.set(store.getSnapshot() + 1)
  })
  assert.equal(reasoningOf(renderer).open, false)
})

// ── 版本未变：人工覆盖持续生效 ─────────────────────────────────────────

test('版本未变时人工覆盖持续生效（不误清）', () => {
  const store = createSnapshotStore(3)
  const renderer = mount(store)
  pressReasoningToggle(renderer)
  assert.equal(reasoningOf(renderer).open, false)
  rerender(renderer, store, CURRENT_GROUP)
  assert.equal(reasoningOf(renderer).open, false, '版本未变不得清空覆盖')
})

test('版本初值非零时按「变化」而非「非零」判定', () => {
  const store = createSnapshotStore(5)
  const renderer = mount(store)
  pressReasoningToggle(renderer)
  assert.equal(reasoningOf(renderer).open, false, '挂载时的非零初值不构成 reset')
  bump(store)
  assert.equal(reasoningOf(renderer).open, true, '版本递增才重置')
})

// ── 无 Provider：默认版本 0 ────────────────────────────────────────────

test('无 Provider 时重置版本为 0 且不抛错', () => {
  TestRenderer.act(() => {
    TestRenderer.create(React.createElement(VersionProbe))
  })
  assert.equal(version, 0, '没有外层座位时不应伪造版本变化')
})

// ── 补充（静态契约）：真实组件的接线不得被改回 ─────────────────────────
// 行为证明由上面的真实渲染承担；这两条只在源码层钉住「必须传参」，
// 防止未来重构把 resetVersion 参数悄悄丢掉。

test('静态契约：两条生产消费链路都订阅版本并传给生产 hook', () => {
  const reasoningSource = readFileSync(
    new URL('../src/client/assistant/AutoReasoningRow.tsx', import.meta.url), 'utf8',
  )
  assert.match(reasoningSource, /useDisclosureResetVersion\(\)/,
    'AutoReasoningRow 必须订阅外层 Turn 的 reset 版本')
  assert.match(reasoningSource, /useRegisteredAutoDisclosure\(autoOpenFor\(\{[\s\S]*?\}\), resetVersion\)/,
    'AutoReasoningRow 必须把 resetVersion 作为第二个参数传给合并后的登记 hook')

  const toolSource = readFileSync(
    new URL('../src/client/tool/use-tool-disclosure.ts', import.meta.url), 'utf8',
  )
  assert.match(toolSource, /useDisclosureResetVersion\(\)/,
    'use-tool-disclosure 必须订阅外层 Turn 的 reset 版本')
  assert.match(toolSource, /useRegisteredAutoDisclosure\(toolRowAutoOpen\(\{[\s\S]*?\}\), resetVersion\)/,
    'use-tool-disclosure 必须把 resetVersion 作为第二个参数传给合并后的登记 hook')
})

// ── 生产供给点：AutoNodeSeat 必须把既有 store 包在 renderSlot 外 ─────
// 上面的用例证明两条消费链路真的会响应版本变化，但它们各自搭了 Provider。
// 若生产 `AutoNodeSeat` 删掉或错接 `DisclosureResetContext.Provider`，消费侧
// 仍会拿到测试自建的 store，于是全部保持绿色，而真机上整轮折叠再展开时人工
// 覆盖不再被清除。这里渲染**生产 AutoNodeSeat**，从 `renderSlot` 的调用点
// 观察它实际供给的 store，并递增该 store 证明订阅真的接上。

/** 最近一次 `renderSlot` 调用观察到的供给事实。 */
let seatSupply

/**
 * 渲染在 `renderSlot` 返回值里的探针：读取 Provider 提供的 store 与版本。
 * @param {object} props - `renderSlot` 的 options（含 `hookContext`）。
 * @returns {null} 不渲染任何内容。
 */
function SeatSupplyProbe({ options }) {
  const store = React.useContext(DisclosureResetContext)
  const version = useDisclosureResetVersion()
  seatSupply = { store, version, hookContext: options.hookContext }
  return null
}

/**
 * 生产 `AutoNodeSeat` 的完整 props。
 *
 * 只保留本用例需要的分支：`processSpec` 为 `undefined`（无过程窗口），
 * `alwaysOpen` 为真（Turn 处于 open），因此座位一定会走到渲染分支。
 * @returns {object} 组件 props。
 */
function seatProps() {
  return {
    nodeKey: 'assistant-step:1:1',
    groupPart: 'reasoning',
    useChatNode: () => ({
      key: 'assistant-step:1:1',
      kind: 'assistant-step',
      anchorSeq: 1,
      groupTree: 'process',
      location: {
        kind: 'step',
        step: { step: 1 },
        turn: { turn: 1, status: 'open' },
      },
      data: { step: 1, status: 'settled', blocks: [] },
    }),
    useChatNodeProcess: () => undefined,
    usePresentation: selector => selector({
      foldCompletedTurns: true, foldedReplies: 'none', stepGrouping: 'collapsed', programCallsOpen: false,
    }),
    cwd: '/tmp',
    openFile: () => {},
    inspectCall: () => {},
    inspectRequest: () => {},
    forkAt: () => {},
    loadImage: () => {},
    useStore: selector => selector({ turnProcesses: [] }),
    actions: { setTurnProcessOpen: () => {} },
    renderSlot: (slot, _owner, options) => {
      assert.equal(slot, 'conversation.chat.node', '必须在 chat.node 槽位供给')
      return React.createElement(SeatSupplyProbe, { options })
    },
    t: key => key,
    useChatNodeBottom: () => true,
    deferCollapse: false,
    useGroupAction: () => ({ current: null }),
  }
}

test('生产供给点：AutoNodeSeat 把既有 disclosureReset 供给 renderSlot 子树', () => {
  seatSupply = undefined
  let renderer
  TestRenderer.act(() => {
    renderer = TestRenderer.create(React.createElement(AutoNodeSeat, seatProps()))
  })
  assert.ok(seatSupply, 'renderSlot 必须被调用（否则本用例没有观察面）')
  assert.equal(seatSupply.store, seatSupply.hookContext.disclosureReset,
    'Provider 必须直接供给 AutoNodeSeat 已有的 store，而不是新建或丢弃')
  assert.equal(seatSupply.version, 0)
  TestRenderer.act(() => {
    const store = seatSupply.hookContext.disclosureReset
    store.set(store.getSnapshot() + 1)
  })
  assert.equal(seatSupply.version, 1,
    '递增既有 store 必须通知 renderSlot 子树（删除或错接 Provider 会退回默认 0）')
  TestRenderer.act(() => { renderer.unmount() })
})

test('rc.4：AutoNodeSeat 把 usePresentation 送入 hookContext 并透传 inspectRequest / stepRunsGrouped', () => {
  const seen = {}
  const inspectRequest = () => {}
  const props = {
    ...seatProps(),
    inspectRequest,
    renderSlot: (slot, owner, options) => {
      seen.slot = slot
      seen.owner = owner
      seen.options = options
      return null
    },
  }
  let renderer
  TestRenderer.act(() => { renderer = TestRenderer.create(React.createElement(AutoNodeSeat, props)) })
  assert.equal(seen.slot, 'conversation.chat.node')
  assert.equal(seen.options.hookContext.usePresentation, props.usePresentation,
    'rc.4 官方 node renderer 依赖 hookContext.usePresentation，必须原样传递')
  assert.equal(seen.owner.inspectRequest, inspectRequest,
    'rc.4 Retry 行需要 inspectRequest 原样透传')
  assert.equal(seen.owner.stepRunsGrouped, true,
    'rc.4 行尺寸需要槽位计算的 stepRunsGrouped')
  TestRenderer.act(() => { renderer.unmount() })
})
