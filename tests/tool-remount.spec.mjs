/**
 * 工具行坐标的**重挂载**行为测试（真实包裹层）。
 *
 * ## 为什么需要这个文件
 *
 * 「下一条操作出现时 / 下一批操作出现时」这两个时机依赖工具行的 `step`
 * （批次坐标）。上游的 `ToolResultNode`（`ui-conversation/src/client/contract/records.ts:161-183`）
 * **没有 `step` 字段**，所以工具一进入 `result` 阶段，`data.root.step` 就消失。
 *
 * 旧实现用「渲染期写 ref」（`useStableToolStep`）把它记下来，但 ref 只在
 * **同一个组件实例**里活着：分页、虚拟滚动、整轮折叠再展开都会卸载并重建
 * 组件，于是 ref 归零，坐标被写坏成 `0`。后果是两条：
 *
 * | 时刻 | 错误表现 |
 * |---|---|
 * | 单个工具完成 | step 变 0 → 被判「非最新」→ 行错误收起 |
 * | 重挂载后 | 所有行都是 0 → 全部被判最新 → 行错误展开 |
 *
 * 正确的稳定来源是节点的 `location`（引擎给的 step 坐标，`result` 阶段
 * 依然存在），其次才是 `start` 阶段的 `data.root.step`，两者都没有时保持
 * **未知**（fail-open 展开）。本文件用**生产包裹层** `makeAutoToolCallTree`
 * 渲染真实组件，断言这三层顺序在「同一实例」与「卸载重挂载」下都成立。
 *
 * ## 为什么能渲染
 *
 * `AutoToolCallTree` 只依赖 React 与设置源；设置源在模块加载时就用
 * `@deepseek-ai/dsh-client-store` 的 `createSnapshotStore` 建快照，而该包的
 * 引擎依赖（`zustand`）只在宿主侧可用。这里按 `tests/disclosure-reset.spec.mjs`
 * 的既有做法，用 `module.registerHooks` 在加载期顶替四个成员。
 */
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import React from 'react'
import TestRenderer from 'react-test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/**
 * 官方 store 包的最小替身（与 `tests/disclosure-reset.spec.mjs` 同源）。
 *
 * 只实现本插件消费的四个成员；`update` 用结构化克隆模拟 immer 草稿语义。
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

registerHooks({
  /**
   * 顶替官方 store 包的**加载**结果，其余 URL 原样交给 Node。
   * @param {string} url - 已完成解析的模块 URL。
   * @param {object} context - 加载上下文。
   * @param {Function} nextLoad - Node 的默认加载器。
   * @returns {object} 加载结果。
   */
  load(url, context, nextLoad) {
    if (url.endsWith('/dsh-client-store/lib/index.js')) {
      return { format: 'module', source: STORE_DOUBLE, shortCircuit: true }
    }
    return nextLoad(url, context)
  },
})

// 必须在 `registerHooks` 之后动态导入：静态导入的整个图在求值前就完成链接。
const { makeAutoToolCallTree } = await import('../src/client/tool/AutoToolCallTree.tsx')
const { ToolRowContext } = await import('../src/client/tool/tool-row-context.ts')
const { GroupOpenContext } = await import('../src/client/group-open-context.ts')
const { DEFAULT_SETTINGS, settingsSource } = await import('../src/client/settings.ts')

/** 最近一次渲染捕获到的真实信号。 */
let captured

/**
 * 官方 `ToolCallTree` 的替身：把生产包裹层交给它的三个信号原样记录下来。
 *
 * 它渲染在包裹层的 `ToolRowContext.Provider` 内部，因此读到的是**生产**
 * 行状态；`useDisclosure` 是生产 hook（`useAutoToolDisclosure`），因此
 * `expanded` 就是这一行真正的自动展开结果。
 * @param {object} props - 官方 props（含被覆盖的 `useDisclosure` / `inspectCall`）。
 * @returns {null} 不渲染任何内容。
 */
function Inner(props) {
  const row = React.useContext(ToolRowContext)
  const disclosure = props.useDisclosure()
  captured = { row, expanded: disclosure.expanded, inspectCall: props.inspectCall }
  return null
}

/** 生产包裹组件（与 `index.ts` 登记的是同一个工厂）。 */
const Wrapped = makeAutoToolCallTree(Inner)

/** 「当前轮」组状态：展开、处于自动窗口、两个坐标都指向本行。 */
const CURRENT_GROUP = { open: true, auto: true, latestStep: 5, latestStartedAnchorSeq: 10773 }

/** 本行的节点序号（操作坐标，全阶段稳定）。 */
const ANCHOR = 10773

/**
 * 构造引擎给的 step location。
 * @param {number} step - 所属 step。
 * @returns {object} `ConversationLocation`（kind 为 step）。
 */
function location(step) {
  return { kind: 'step', turn: { turn: 1 }, step: { step } }
}

/**
 * `start` 阶段的工具节点（`data.root.step` 可用）。
 * @param {number} [step] - 批次坐标。
 * @returns {object} Chat 节点。
 */
function startNode(step = 5) {
  return {
    kind: 'tool-call',
    anchorSeq: ANCHOR,
    location: location(step),
    data: { root: { phase: 'start', step } },
  }
}

/**
 * `result` 阶段的工具节点（`ToolResultNode` 没有 step 字段）。
 * @param {number} [step] - location 里记录的批次坐标。
 * @returns {object} Chat 节点。
 */
function resultNode(step = 5) {
  return {
    kind: 'tool-call',
    anchorSeq: ANCHOR,
    location: location(step),
    data: { root: { kind: 'tool-result', seq: 20 } },
  }
}

/**
 * `result` 阶段且 location 无法解析（会话级 / unresolved）的节点。
 * @returns {object} Chat 节点。
 */
function resultNodeWithoutLocation() {
  return {
    kind: 'tool-call',
    anchorSeq: ANCHOR,
    data: { root: { kind: 'tool-result', seq: 20 } },
  }
}

/**
 * `preparing` 阶段的节点（参数还在流式，尚未开始）。
 * @returns {object} Chat 节点。
 */
function preparingNode() {
  return {
    kind: 'tool-call',
    anchorSeq: ANCHOR,
    location: location(5),
    data: { root: { phase: 'preparing', step: 5 } },
  }
}

/**
 * 树：组状态 Provider + 生产包裹层。
 * @param {object} props - 节点、组状态与原始 `inspectCall`。
 * @returns {object} React 元素。
 */
function Tree({ node, group, inspectCall }) {
  return React.createElement(
    GroupOpenContext.Provider,
    { value: group },
    React.createElement(Wrapped, { node, ...inspectCall === undefined ? {} : { inspectCall } }),
  )
}

/**
 * 挂载一棵新树。
 * @param {object} node - 工具节点。
 * @param {object} [group] - 组状态，默认当前轮。
 * @param {Function} [inspectCall] - 官方原始回调。
 * @returns {object} 渲染器。
 */
function mount(node, group = CURRENT_GROUP, inspectCall) {
  let renderer
  TestRenderer.act(() => {
    renderer = TestRenderer.create(React.createElement(Tree, { node, group, inspectCall }))
  })
  return renderer
}

/**
 * 用新的节点重渲染（模拟 start → result 同一实例）。
 * @param {object} renderer - `react-test-renderer` 实例。
 * @param {object} node - 新节点。
 * @param {object} [group] - 组状态。
 */
function rerender(renderer, node, group = CURRENT_GROUP) {
  TestRenderer.act(() => {
    renderer.update(React.createElement(Tree, { node, group }))
  })
}

/**
 * 切换工具收起时机（真实设置源，生产组件订阅的就是它）。
 * @param {string} timing - 收起时机。
 * @param {string} [inspectScope] - 查看按钮隐藏范围。
 */
function useTiming(timing, inspectScope = DEFAULT_SETTINGS.inspectButtonHideScope) {
  TestRenderer.act(() => {
    settingsSource.set({ ...DEFAULT_SETTINGS, toolCollapseTiming: timing, inspectButtonHideScope: inspectScope })
  })
}

// ── 同一实例：start → result ────────────────────────────────────────────

test('start→result 同一实例：step 保持 5，行保持展开', () => {
  const renderer = mount(startNode())
  assert.equal(captured.row.step, 5, 'start 阶段取 data.root.step')
  assert.equal(captured.row.started, true)
  assert.equal(captured.expanded, true)

  rerender(renderer, resultNode())
  assert.equal(captured.row.step, 5, 'result 阶段从 location 恢复同一坐标')
  assert.equal(captured.row.started, true, 'result 说明执行过')
  assert.equal(captured.expanded, true, '仍是最新一批 → 保持展开')
})

// ── 卸载 → 重挂载：坐标必须由 location 恢复 ──────────────────────────────

test('result 重挂载：step 仍是 5（旧实现会写坏成 0）', () => {
  const first = mount(startNode())
  assert.equal(captured.row.step, 5)
  TestRenderer.act(() => { first.unmount() })

  // 新实例 = 真正的卸载/重挂载（分页、虚拟滚动、整轮折叠再展开）。
  mount(resultNode())
  assert.equal(captured.row.step, 5, '重挂载后坐标必须由 location 恢复，不能是 0')
  assert.equal(captured.expanded, true, 'step=5 且最新一批 → 行保持展开')
})

test('result 重挂载且坐标未知：step 为 undefined（绝不写 0）', () => {
  const first = mount(startNode())
  assert.equal(captured.row.step, 5)
  TestRenderer.act(() => { first.unmount() })

  mount(resultNodeWithoutLocation())
  assert.equal(captured.row.step, undefined,
    '既没有 location 也没有 start 字段时必须保持未知（0 会被误判为非最新）')
  assert.equal(captured.expanded, true, '未知坐标 fail-open：宁可展开，不误收起')
})

test('重挂载不虚构历史：新的 step 与新的组坐标各自独立', () => {
  // 组已经推进到 step 6 时，重挂载的 step 5 行必须收起——不能因为
  // 「记不住历史」而凭 fail-open 常开。
  // 主线默认时机已改为 next-call（按最新操作判），这里显式验证 next-node 的批次坐标。
  useTiming('next-node')
  mount(resultNode(5), { ...CURRENT_GROUP, latestStep: 6 })
  assert.equal(captured.row.step, 5, '坐标仍从本节点的 location 读出')
  assert.equal(captured.expanded, false, '不是最新一批 → 收起')
})

// ── 未开始 / 未知阶段：统一否决门 ────────────────────────────────────────

test('preparing（未开始）行：四个时机都不展开', () => {
  for (const timing of ['self', 'next-call', 'next-node', 'group']) {
    useTiming(timing)
    const renderer = mount(preparingNode())
    assert.equal(captured.row.started, false, `timing=${timing}：preparing 不算已开始`)
    assert.equal(captured.expanded, false, `timing=${timing}：未开始的行一律不展开`)
    TestRenderer.act(() => { renderer.unmount() })
  }
})

test('未知 phase：按未开始处理，行不展开', () => {
  useTiming('next-node')
  mount({
    kind: 'tool-call',
    anchorSeq: ANCHOR,
    location: location(5),
    data: { root: { phase: 'mystery', step: 5 } },
  })
  assert.equal(captured.row.started, false, '未知 phase 不得 fail-open 为已开始')
  assert.equal(captured.expanded, false, '未开始的行不展开')
})

// ── M-3：查看按钮判据不变（上游只在 open 内容分支渲染）─────────────────
//
// 上游 `ui-tool/src/client/tool/components/ToolRow.tsx:357-368` 的「查看」
// 按钮位于 `open ? (...) : undefined` 的**展开分支**内部；收起时按钮本就
// 不渲染。因此插件只需继续按「这一行此刻是否自动展开」决定是否透传
// `inspectCall`，不需要 per-row expanded，也不改判据（M-3 已驳回）。

test('查看按钮契约：运行中按档位隐藏，收起后交回官方', () => {
  const original = () => {}
  useTiming('next-node', 'current')

  mount(startNode(), CURRENT_GROUP, original)
  assert.equal(captured.inspectCall, undefined, '行展开中 → 隐藏按钮（current 档）')

  mount(startNode(), { ...CURRENT_GROUP, latestStep: 6 }, original)
  assert.equal(captured.inspectCall, original, '行已收起 → 交回官方回调')
})

test('rc.4 程序行：同一 ToolCallTree 内的多次 useDisclosure 都使用插件自动判据', () => {
  useTiming('next-call')
  let first
  let second
  const ProgramWrapped = makeAutoToolCallTree(function ProgramInner(props) {
    // rc.4 的 ProgramCallBranch 在根节点 useDisclosure 之外再调用一次。
    first = props.useDisclosure()
    second = props.useDisclosure()
    return null
  })
  let renderer
  TestRenderer.act(() => {
    renderer = TestRenderer.create(React.createElement(
      GroupOpenContext.Provider,
      { value: { ...CURRENT_GROUP, rowResetVersion: 0 } },
      React.createElement(ProgramWrapped, { node: startNode() }),
    ))
  })
  assert.equal(first.expanded, true, '程序根调用应自动展开')
  assert.equal(second.expanded, true, '程序头行的额外 hook 也应自动展开')
  assert.equal(typeof second.toggle, 'function')
  TestRenderer.act(() => { second.toggle() })
  assert.equal(first.expanded, true, '切换程序头行不得影响外层根调用')
  assert.equal(second.expanded, false, '程序头行应独立收起')
  TestRenderer.act(() => { renderer.unmount() })
})
