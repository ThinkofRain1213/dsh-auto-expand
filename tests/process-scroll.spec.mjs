/**
 * `ScrollFollow` 的真实行为测试。
 *
 * 直接 import 源码（Node 的类型剥离不支持 parameter properties，因此测试
 * 脚本带 `--experimental-transform-types`）。这与其它 spec 里"复制一段逻辑"
 * 的写法不同：本 bug 的核心就在这个状态机里，复制逻辑测不出回归。
 *
 * 修复的 bug：body 的自动滚动偶发失效，通常由大段思考触发。
 * 根因：`.body` 默认开启滚动锚定，内容在视口上方变高时浏览器会主动改
 * `scrollTop`；`sample()` 把"scrollTop 变了"当成"读者滚了"，关掉跟随。
 * 而 `following` 一旦为 false 只有手动滚到底才恢复（`toBottom` 是唯一
 * 恢复入口，它的准入条件就是"已在跟随"），所以表现为永久失效。
 *
 * 文件后半段（第四次修复）在同一个文件里执行**真实 `useProcessScroll`**：
 * 用 `createNodeMock` 与可控 `ResizeObserver` 覆盖 body 首帧不存在、
 * 读者输入作废定位意图、cleanup 取消观察器这三条接线路径。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import TestRenderer from 'react-test-renderer'
import { ScrollFollow, scrollMetrics } from '../src/client/flow/use-scroll-follow.ts'
import { useProcessScroll } from '../src/client/flow/use-process-scroll.ts'

/** 构造一个可读写的假滚动容器。 */
function fakeBody({ top = 0, height = 400, scrollHeight = 400 } = {}) {
  return {
    clientHeight: height,
    scrollHeight,
    scrollTop: top,
    scrollTo({ top: next }) { this.scrollTop = next },
  }
}

test('在底部时 following 为真', () => {
  const body = fakeBody({ top: 0, height: 400, scrollHeight: 400 })
  const follow = new ScrollFollow(false, 1)
  follow.jump(body, scrollMetrics(body), 0)
  assert.equal(follow.active, true)
})

test('复现 bug：内容增长 + 锚定位移，默认采样会关掉跟随', () => {
  const body = fakeBody({ top: 0, height: 400, scrollHeight: 400 })
  const follow = new ScrollFollow(false, 1)
  follow.jump(body, scrollMetrics(body), 0)
  assert.equal(follow.active, true, '起点在底部')

  // 内容长高（大段思考展开），浏览器滚动锚定把 scrollTop 从 0 挪到 320。
  body.scrollHeight = 1200
  body.scrollTop = 320

  // 修复前的调用：`follow.sample(metrics)`（默认判据 = "scrollTop 变了"）
  follow.sample(scrollMetrics(body))
  assert.equal(follow.active, false, '这正是 bug：锚定位移被当成读者上滚')
})

test('修复：resize 采样传 movedByReader=false，跟随意图不受锚定位移影响', () => {
  const body = fakeBody({ top: 0, height: 400, scrollHeight: 400 })
  const follow = new ScrollFollow(false, 1)
  follow.jump(body, scrollMetrics(body), 0)

  body.scrollHeight = 1200
  body.scrollTop = 320

  // 修复后的调用：内容增长不是读者行为，只用当次几何刷新采样基线。
  follow.sample(scrollMetrics(body), false)
  assert.equal(follow.active, true, 'following 必须保持')

  // 基线也确实被刷新了：随后一次默认采样不应把"没动"当成读者移动。
  body.scrollTop = 321
  follow.sample(scrollMetrics(body), false)
  assert.equal(follow.active, true)

  // 若基线没刷新（仍是 0），下面这次默认采样会 |321-0| > 0.5 → 关掉跟随。
  follow.sample(scrollMetrics(body))
  assert.equal(follow.active, true, '采样基线已被 resize 分支对齐')
})

test('读者真的向上滚仍然会关掉跟随', () => {
  const body = fakeBody({ top: 800, height: 400, scrollHeight: 1200 })
  const follow = new ScrollFollow(false, 1)
  follow.jump(body, scrollMetrics(body), 800)
  assert.equal(follow.active, true)

  body.scrollTop = 120
  follow.sample(scrollMetrics(body))
  assert.equal(follow.active, false, 'scroll 事件走默认判据，必须尊重读者')
})

test('读者滚回底部后跟随恢复（这是唯一的自恢复路径）', () => {
  const body = fakeBody({ top: 120, height: 400, scrollHeight: 1200 })
  const follow = new ScrollFollow(false, 1)
  follow.jump(body, scrollMetrics(body), 120)
  assert.equal(follow.active, false)

  body.scrollTop = 800
  follow.sample(scrollMetrics(body))
  assert.equal(follow.active, true)
})

test('jump 到顶部后 following 为假（已完成的 group 手动展开）', () => {
  const body = fakeBody({ top: 800, height: 400, scrollHeight: 1200 })
  const follow = new ScrollFollow(false, 1)
  follow.jump(body, scrollMetrics(body), 0)
  assert.equal(follow.active, false)
})

test('toBottom 平滑跟随会记录目标，内容继续增长时保留意图', () => {
  const body = fakeBody({ top: 800, height: 400, scrollHeight: 1200 })
  const follow = new ScrollFollow(false, 1)
  follow.jump(body, scrollMetrics(body), 0)
  assert.equal(follow.active, false)

  follow.toBottom(body, scrollMetrics(body), 'smooth')
  assert.equal(follow.active, true)
  assert.equal(follow.animating, true, '平滑请求留下未完成目标')

  // 动画期间内容增长：采样不得关掉跟随（animating 时不采纳新的移动判定）。
  body.scrollHeight = 1600
  follow.sample(scrollMetrics(body))
  assert.equal(follow.active, true)
})

test('结算到目标即到达时保持跟随', () => {
  const body = fakeBody({ top: 800, height: 400, scrollHeight: 1200 })
  const follow = new ScrollFollow(false, 1)
  follow.toBottom(body, scrollMetrics(body), 'smooth')
  // 平滑滚动交付：scrollTop 到达目标。
  body.scrollTop = 800
  follow.settle(scrollMetrics(body))
  assert.equal(follow.active, true)
  assert.equal(follow.animating, false)
})

test('reset 清空跟随意图', () => {
  const body = fakeBody({ top: 0, height: 400, scrollHeight: 1200 })
  const follow = new ScrollFollow(false, 1)
  follow.jump(body, scrollMetrics(body), 800)
  assert.equal(follow.active, true)
  follow.reset()
  assert.equal(follow.active, false)
})

// ── 第三次修复：锚定位移经 scroll 事件推翻跟随 ──────────────────────────

test('第三次修复的根因：锚定位移若走 scroll 分支，跟随会被推翻', () => {
  // 第二轮修复把 resize 分支改成 `sample(metrics, false)`，
  // 但 `.body` 的滚动锚定位移同样会产生**原生 scroll 事件**，那条路径走的是
  // `sync('scroll')` → `sample(metrics)`（默认判据「scrollTop 变了 = 读者滚了」）。
  //
  // 本用例固化这条路径确实会关掉跟随，说明为什么必须从 CSS 层关掉
  // `overflow-anchor`，而不是继续在 JS 里逐个分支打补丁。
  const body = fakeBody({ top: 800, height: 400, scrollHeight: 1200 })
  const follow = new ScrollFollow(false, 1)
  follow.jump(body, scrollMetrics(body), 800)
  assert.equal(follow.active, true, '起初在底部，正在跟随')

  // 大段思考展开：内容在视口上方长高，浏览器锚定把 scrollTop 推走。
  body.scrollHeight = 2400
  body.scrollTop = 1600

  // 锚定位移触发的原生 scroll 事件 —— 走默认判据。
  follow.sample(scrollMetrics(body))
  assert.equal(follow.active, false,
    '这正是第三次修复前的失效路径：锚定位移被 scroll 分支当成读者行为')

  // 死锁：following 为 false 时 `toBottom` 的准入条件（`follow.active`）
  // 为假，没有人会再调用它，于是直到读者手动滚回底部才恢复。
  const floor = body.scrollHeight - body.clientHeight
  body.scrollTop = floor
  follow.sample(scrollMetrics(body))
  assert.equal(follow.active, true, '只有读者手动滚回底部才恢复')
})

test('读者真实的向上滚动仍然关掉跟随（修复没有吞掉读者意图）', () => {
  // CSS 层的 overflow-anchor: none 只消除**虚假**位移；
  // 读者的真实滚动依旧走默认判据，必须被尊重。
  // 先让 controller 处于「跟随中」，再模拟读者往上滚。
  const body = fakeBody({ top: 0, height: 400, scrollHeight: 400 })
  const follow = new ScrollFollow(false, 1)
  follow.jump(body, scrollMetrics(body), 0)
  assert.equal(follow.active, true, '起点在底部，正在跟随')

  // 内容增长后读者把位置拽到上面（不是底部）。
  body.scrollHeight = 2400
  body.scrollTop = 300
  follow.sample(scrollMetrics(body))
  assert.equal(follow.active, false, '读者真的往上滚，跟随必须关掉')
})

// ── 第四次修复：真实 hook 的挂载与中断生命周期 ──────────────────────────
//
// 上面的用例只覆盖 `ScrollFollow` 状态机。滚动失效还有一半在**接线**里：
// 消费 `initialPosition` 的唯一入口是 `sync('resize')`（由 ResizeObserver
// 回调触发），而 `AutoGroupSeat` 在 `members === undefined` 时返回 `null`，
// 所以首帧 `bodyRef.current === null`：
//
//   - 绑定 effect 提前返回，且**没有**任何依赖变化 —— `members` 就绪后
//     ResizeObserver 永远不会重建，定位意图也永远没人兑现；
//   - `initialize` 登记的意图是"一次性"的，读者一旦接管（滚轮/触摸/指针/
//     滚动键）就必须作废；否则之后任意一次合法 resize 都会把读者拽回底部；
//   - 无效 body 与 cleanup 同理：无法兑现的意图必须丢弃，不能让下一个
//     body 实例替它执行。
//
// 这里执行**真实 `useProcessScroll`**：`createNodeMock` 提供可读写的假
// 容器，`ResizeObserver` 换成由测试显式触发的替身。不复制任何状态机。

globalThis.IS_REACT_ACT_ENVIRONMENT = true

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

/** 最近一次渲染得到的 hook 返回值。 */
let hook

/**
 * 构造一个可读写的假滚动容器。
 *
 * `floor = scrollHeight - clientHeight = 800`：定位到底部就是 `scrollTop = 800`。
 * @returns {object} 假 body（含监听器账本）。
 */
function createBodyMock() {
  /** @type {Map<string, Function[]>} */
  const listeners = new Map()
  return {
    clientHeight: 400,
    scrollHeight: 1200,
    scrollTop: 0,
    scrollTo(options) { this.scrollTop = options.top },
    closest() { return null },
    addEventListener(type, listener) {
      const registered = listeners.get(type) ?? []
      registered.push(listener)
      listeners.set(type, registered)
    },
    removeEventListener(type, listener) {
      const registered = listeners.get(type)
      if (registered === undefined) return
      const index = registered.indexOf(listener)
      if (index >= 0) registered.splice(index, 1)
    },
    /** @param {string} type - 事件类型。 @returns {number} 当前监听器数量。 */
    listenerCount(type) { return listeners.get(type)?.length ?? 0 },
  }
}

/**
 * 宿主节点替身：body 与 content 各自可识别，其余节点只要不抛错。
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
 * 探针：执行生产 `useProcessScroll`。
 * @param {object} props - 展开 / 高度上限 / body 就绪信号。
 * @returns {object | null} body 就绪前不渲染任何主机节点。
 */
function Probe({ open, grouped, bodyReady }) {
  const bodyRef = React.useRef(null)
  const contentRef = React.useRef(null)
  hook = useProcessScroll(bodyRef, contentRef, open, grouped, bodyReady)
  return bodyReady
    ? React.createElement(
      'div',
      { ref: bodyRef, 'data-step-process-body': true },
      React.createElement('div', { ref: contentRef, 'data-step-process-content': true }),
    )
    : null
}

/**
 * 挂载探针。
 * @param {object} props - 初始状态。
 * @returns {object} `react-test-renderer` 实例。
 */
function mountProbe(props) {
  let renderer
  TestRenderer.act(() => {
    renderer = TestRenderer.create(React.createElement(Probe, props), { createNodeMock })
  })
  return renderer
}

/**
 * 用新状态重渲染。
 * @param {object} renderer - `react-test-renderer` 实例。
 * @param {object} props - 新状态。
 */
function updateProbe(renderer, props) {
  TestRenderer.act(() => {
    renderer.update(React.createElement(Probe, props))
  })
}

/** 清空跨用例的观察器与容器账本。 */
function resetProbe() {
  observers.length = 0
  bodies.length = 0
  hook = undefined
}

test('body 首帧未就绪：就绪后必须重建观察器并兑现已登记的定位', () => {
  resetProbe()
  const renderer = mountProbe({ open: true, grouped: true, bodyReady: false })
  assert.equal(observers.length, 0, 'body 为 null 时不能建立观察器')
  assert.equal(bodies.length, 0)

  // `AutoGroupSeat` 的 align effect 在 body 就绪前登记意图（同一提交内）。
  hook.initialize('bottom')

  updateProbe(renderer, { open: true, grouped: true, bodyReady: true })
  const body = bodies.at(-1)
  assert.equal(observers.length, 1, 'body 就绪后必须重新绑定 ResizeObserver')
  assert.equal(observers[0].targets[0], body, '必须观察 body 本身')
  assert.equal(observers[0].targets.length, 2, 'content 也必须被观察')
  assert.equal(body.listenerCount('scrollend'), 1, '必须重新绑定 scrollend')
  assert.equal(body.scrollTop, 800, '已登记的 bottom 定位必须在同一帧兑现')
  TestRenderer.act(() => { renderer.unmount() })
})

for (const [name, fire] of [
  ['滚轮', () => hook.events.onWheel()],
  ['触摸开始', () => hook.events.onTouchStart()],
  ['指针按下', () => hook.events.onPointerDown()],
  ['未被阻止的滚动键', () => hook.events.onKeyDown({ defaultPrevented: false, key: 'PageDown' })],
]) {
  test(`initialize 后${name}：后续合法 resize 不得执行旧 jump`, () => {
    resetProbe()
    const renderer = mountProbe({ open: true, grouped: true, bodyReady: true })
    const body = bodies.at(-1)
    assert.equal(observers.length, 1)

    hook.initialize('bottom')
    TestRenderer.act(() => { fire() })
    TestRenderer.act(() => { observers[0].trigger() })

    assert.equal(body.scrollTop, 0, '读者输入已取消旧意图：resize 只能采样，不能定位')
    TestRenderer.act(() => { renderer.unmount() })
  })
}

test('cleanup 取消观察器并清除待执行定位：body 重新就绪不得执行旧 jump', () => {
  resetProbe()
  const renderer = mountProbe({ open: true, grouped: true, bodyReady: true })
  const first = bodies.at(-1)
  assert.equal(observers.length, 1)

  hook.initialize('bottom')
  updateProbe(renderer, { open: true, grouped: true, bodyReady: false })
  assert.equal(observers[0].disconnected, true, 'body 卸载时必须断开观察器')
  assert.equal(first.listenerCount('scrollend'), 0, '必须移除 scrollend 监听')

  updateProbe(renderer, { open: true, grouped: true, bodyReady: true })
  assert.equal(observers.length, 2, '重新就绪必须建立新的观察器')
  assert.equal(bodies.at(-1).scrollTop, 0, 'cleanup 已清除旧意图：新 body 不得执行旧 jump')
  TestRenderer.act(() => { renderer.unmount() })
})

test('无效 body 分支清除待执行定位：body 就绪前登记、open 翻转后不得残留', () => {
  resetProbe()
  const renderer = mountProbe({ open: false, grouped: true, bodyReady: false })
  assert.equal(observers.length, 0)

  hook.initialize('bottom')
  // open 翻转会让绑定 effect 以「body 仍为 null」重跑：无效分支必须丢弃意图。
  updateProbe(renderer, { open: true, grouped: true, bodyReady: false })
  updateProbe(renderer, { open: true, grouped: true, bodyReady: true })

  assert.equal(observers.length, 1)
  assert.equal(bodies.at(-1).scrollTop, 0, '无法兑现的意图必须丢弃，不能留给下一个 body 实例')
  TestRenderer.act(() => { renderer.unmount() })
})
