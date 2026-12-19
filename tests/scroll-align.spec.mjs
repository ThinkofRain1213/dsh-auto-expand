/**
 * body 自动定位判定的回归测试。
 *
 * 修复的 bug（真机反馈）：body 的自动滚动偶发失效，通常由大段思考触发。
 * 排查结论见 `spec/FIX-SCROLL.md` 与 `use-process-scroll.ts` 头部：
 *  - 跟随意图被浏览器滚动锚定造成的 `scrollTop` 位移误判关掉，且不自恢复；
 *  - 自动展开的定位补丁（`initialize`）判据用了 `autoOpen` 的 ref 比较，
 *    首次渲染 `autoOpen` 已为真，于是**从未执行过**。
 *
 * 本文件固化第二个问题的正确判据。
 *
 * 文件后半段渲染**生产 `AutoGroupSeat`**，验证消费方接线：首帧
 * `members === undefined` 时 body 不存在，`members` 到位后必须重建
 * ResizeObserver 并立即兑现自动展开的定位。
 */
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import React from 'react'
import TestRenderer from 'react-test-renderer'
import { shouldAlignBody } from '../src/client/flow/scroll-align.ts'
import { stepRunsGrouped } from '../src/client/flow/flow-utils.ts'

/** 构造一次渲染状态。 */
function state(open, grouped, followsAuto) {
  return { open, grouped, followsAuto }
}

test('首次挂载：自动展开且有高度上限 → 需要定位', () => {
  assert.equal(shouldAlignBody(null, state(true, true, true)), true)
})

test('首次挂载：平铺模式（无 400px 上限）→ 不需要定位', () => {
  // `.expandedBody` 没有 max-height，body 不产生内部滚动。
  assert.equal(shouldAlignBody(null, state(true, false, true)), false)
})

test('首次挂载：折叠态 → 不需要定位', () => {
  assert.equal(shouldAlignBody(null, state(false, true, true)), false)
})

test('用户手动展开（未被覆盖判定为 false）→ 交给官方 toggle，不抢', () => {
  // 已完成的 group：用户点开 → open 变真，但 followsAuto 为假。
  // 官方对 closed 的 group 手动展开滚到**顶部**，这里若插手就会回归 P4 的 bug。
  assert.equal(shouldAlignBody(null, state(true, true, false)), false)
  assert.equal(shouldAlignBody(state(false, true, true), state(true, true, false)), false)
})

test('grouped 从假变真 → 需要定位（Turn 从平铺变成带高度上限）', () => {
  // 这是最容易漏的一条：open 没变，但 body 在这一刻才第一次出现内部滚动。
  assert.equal(shouldAlignBody(state(true, false, true), state(true, true, true)), true)
})

test('open 从假变真 → 需要定位', () => {
  assert.equal(shouldAlignBody(state(false, true, true), state(true, true, true)), true)
})

test('状态未变 → 不重复定位（否则会一直把读者拽回底部）', () => {
  assert.equal(shouldAlignBody(state(true, true, true), state(true, true, true)), false)
})

test('自动折叠（open 变假）→ 不定位', () => {
  assert.equal(shouldAlignBody(state(true, true, true), state(false, true, true)), false)
})

test('从平铺自动折叠 → 不定位', () => {
  assert.equal(shouldAlignBody(state(true, false, true), state(false, false, true)), false)
})

test('rc.4 stepRunsGrouped：分组策略 × Turn 状态 × deferCollapse 真值表', () => {
  assert.equal(stepRunsGrouped('collapsed', false, false), true)
  assert.equal(stepRunsGrouped('collapsed', true, false), true)
  assert.equal(stepRunsGrouped('history', false, false), true)
  assert.equal(stepRunsGrouped('history', true, false), false)
  assert.equal(stepRunsGrouped('history', false, true), false)
  assert.equal(stepRunsGrouped('history', true, true), false)
  assert.equal(stepRunsGrouped('none', false, false), false)
  assert.equal(stepRunsGrouped('none', true, true), false)
})

// ── 消费方接线：真实 `AutoGroupSeat` ───────────────────────────────────
//
// 判据本身是纯函数（上）；但「谁在什么时候把 body 挂载起来」是接线问题：
// `AutoGroupSeat` 在 `members === undefined` 时返回 `null`，首帧 body 不
// 存在。若 `useProcessScroll` 的绑定 effect 不把「body 就绪」纳入依赖，
// `members` 到位后 ResizeObserver 不会重建，自动展开的定位意图永远没有
// 兑现入口 —— 真机上表现为 body 停在顶部。
//
// 这里渲染**生产 `AutoGroupSeat`**，用 `createNodeMock` 提供可读写的假
// body、用可控 `ResizeObserver` 观察挂载时机；不复制任何定位判定。

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/** 官方 store 包的最小替身（只实现本组件消费的成员）。 */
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

/** 官方 UI primitives 的最小替身：本组件图用到的图标与容器。 */
const PRIMITIVES_DOUBLE = `import { createElement } from 'react'
export function TextShimmer({ children }) { return createElement('span', null, children) }
export function JsonBlock() { return null }
const icon = () => null
export const IconAgentPresetOutlineRegular = icon
export const IconAgentsOutlineRegular = icon
export const IconApiOutlineRegular = icon
export const IconBrowseOutlineRegular = icon
export const IconChevronDownOutlineRegular = icon
export const IconChevronUpOutlineRegular = icon
export const IconCodeOutlineRegular = icon
export const IconContextInjectionOutlineRegular = icon
export const IconEditOutlineRegular = icon
export const IconGlobeOutlineRegular = icon
export const IconPlanOutlineRegular = icon
export const IconQuestionOutlineRegular = icon
export const IconSearchOutlineRegular = icon
export const IconSparkleRegular = icon
export const IconThinkOutlineRegular = icon
`

/** CSS Modules 的最小替身：任意键都返回稳定类名。 */
const CSS_MODULE_DOUBLE = `export default new Proxy({}, {
  get: (_, key) => (typeof key === 'string' ? 'css-' + key : undefined),
})`

registerHooks({
  /**
   * 顶替宿主专属模块的**加载**结果；其余 URL 原样交给 Node。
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
const { AutoGroupSeat } = await import('../src/client/flow/AutoGroupSeat.tsx')

/** 被创建的观察器，按创建顺序。 */
const observers = []

/** 每次 body 主机元素挂载时生成的假容器。 */
const bodies = []

/** 由测试显式触发的 ResizeObserver。 */
class ControllableResizeObserver {
  /** @param {() => void} callback - 尺寸变化回调。 */
  constructor(callback) {
    this.callback = callback
    this.targets = []
    this.disconnected = false
    observers.push(this)
  }

  /** @param {object} target - 被观察的节点。 */
  observe(target) { this.targets.push(target) }

  /** 断开观察。 */
  disconnect() { this.disconnected = true }

  /** 模拟一次真实尺寸变化。 */
  trigger() { this.callback() }
}

globalThis.ResizeObserver = ControllableResizeObserver

/** 组状态：`members` 由测试在首帧后填入，模拟 store 推送。 */
const group = {
  members: undefined,
  data: {
    turn: 1,
    closed: false,
    summary: { running: 'thinking', runningDetail: '', preparing: false, counts: [] },
  },
}

/** 展示策略替身：折叠态分组（`grouped` 为真）、保留官方高度上限。 */
const policy = {
  liveProcessDetail: false,
  stepGrouping: 'collapsed',
  foldCompletedTurns: true,
  collapseTiming: 'next-input',
  settledReasoningPreview: true,
}

/**
 * 构造一个可读写的假滚动容器。
 *
 * `floor = scrollHeight - clientHeight = 800`：定位到底部就是 `scrollTop = 800`。
 * @returns {object} 假 body。
 */
function createBodyMock() {
  return {
    clientHeight: 400,
    scrollHeight: 1200,
    scrollTop: 0,
    scrollTo(options) { this.scrollTop = options.top },
    closest() { return null },
    addEventListener() {},
    removeEventListener() {},
  }
}

/**
 * 宿主节点替身：body 可识别，其余节点只要不抛错。
 * @param {object} element - React 主机元素。
 * @returns {object} 节点替身。
 */
function createNodeMock(element) {
  const props = element.props ?? {}
  if ('data-step-process-body' in props) {
    const body = createBodyMock()
    bodies.push(body)
    return body
  }
  return { scrollTop: 0, closest: () => null, addEventListener() {}, removeEventListener() {} }
}

/**
 * 构造一份座位 props。
 *
 * 每次调用都新建函数引用：`AutoGroupSeat` 是 `memo` 组件，真实链路由 store
 * 订阅驱动重渲染；测试里用「新引用」达到同样的重渲染，不改变被测语义。
 * @returns {object} `AutoGroupSeat` 的完整 props。
 */
function seatProps() {
  return {
    groupKey: 'group-1',
    useChatGroup: (key, selector) => selector(group),
    useGroupHeaderAction: () => {},
    usePresentation: selector => selector(policy),
    useChat: selector => selector({ nodes: new Map() }),
    useChatNodeBottom: () => false,
    useChatNodeProcess: () => ({ turnClosed: false }),
    useChatNode: (key, selector) => selector(undefined),
    useStore: selector => selector({}),
    actions: { setTurnProcessOpen() {} },
    useGroupAction: () => React.useRef(null),
    renderSlot: () => null,
    t: key => key,
    deferCollapse: false,
  }
}

/**
 * 挂载真实 `AutoGroupSeat`。
 * @returns {object} `react-test-renderer` 实例。
 */
function mountSeat() {
  let renderer
  TestRenderer.act(() => {
    renderer = TestRenderer.create(React.createElement(AutoGroupSeat, seatProps()), { createNodeMock })
  })
  return renderer
}

/**
 * 用新的组状态重渲染。
 * @param {object} renderer - `react-test-renderer` 实例。
 */
function rerenderSeat(renderer) {
  TestRenderer.act(() => {
    renderer.update(React.createElement(AutoGroupSeat, seatProps()))
  })
}

test('AutoGroupSeat 首帧 body 未就绪：members 到位后必须重建观察器并定位到底部', () => {
  observers.length = 0
  bodies.length = 0
  group.members = undefined
  const renderer = mountSeat()
  assert.equal(renderer.toJSON(), null, 'members 未就绪时不渲染 body')
  assert.equal(observers.length, 0, 'body 为 null 时不能建立观察器')

  group.members = []
  rerenderSeat(renderer)
  const body = bodies.at(-1)
  assert.ok(body, 'members 到位后必须渲染 body')
  assert.equal(observers.length, 1, 'body 就绪后必须重新绑定 ResizeObserver')
  assert.equal(observers[0].targets[0], body, '必须观察 body 本身')
  assert.equal(body.scrollTop, 800,
    '自动展开的 initialize(bottom) 必须被立即兑现（realign），不能停在顶部')
  TestRenderer.act(() => { renderer.unmount() })
})

test('AutoGroupSeat 首帧即就绪：自动展开仍依次 initialize(bottom) 与 realign', () => {
  observers.length = 0
  bodies.length = 0
  group.members = []
  const renderer = mountSeat()
  const body = bodies.at(-1)
  assert.ok(body)
  assert.equal(observers.length, 1)
  assert.equal(body.scrollTop, 800,
    '同一帧内完成定位：只登记 initialize 不够，realign 必须立即兑现')
  TestRenderer.act(() => { renderer.unmount() })
})
