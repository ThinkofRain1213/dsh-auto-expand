/**
 * 组关闭首帧的高度状态序列测试。
 *
 * ## 为什么需要这个文件
 *
 * `groupHeight()` 每帧都从**当前设置**重算样式。组关闭后 `closed === true`，
 * 它不是「当前组」——`history` 关闭时 `groupHeight()` 立刻返回 `null`，
 * 于是关闭的第一帧 body 就跳回官方上限，收起动画不再从屏幕上的实际高度
 * 出发。`shownCap`/`closingCap` 已经用同一套渲染期派生 state 解决了
 * `capped` 的同类问题，高度必须**逐字复用**这条生命周期：
 *
 * | shownCap | 含义 | height style |
 * |---|---|---|
 * | 有定义（`true`/`false`） | 正在展示 | 按当前设置重算并记录 |
 * | `undefined` | 正在关闭 | 沿用上一次记录的实际样式 |
 *
 * 这里只断言纯状态机：生产接线（`AutoGroupSeat` 的 useState / 渲染期
 * setState）由 `tests/group-height.spec.mjs` 的源码契约守住。
 *
 * ## 不依赖动画
 *
 * 状态机没有任何 `transitionend`、定时器或动画 API。reduced-motion 与
 * 无动画只会改变 CSS 过渡时长，不改变本文件断言的序列。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { groupHeight } from '../src/client/group-height.ts'
import { resolveClosingHeight } from '../src/client/flow/closing-height.ts'

/** 所有条件都满足的基线：一个正在运行、已展开的当前组。 */
const openInput = {
  groupAutoExpand: true,
  capped: true,
  isCurrent: true,
  unlimited: false,
  history: false,
  percent: 50,
}

/**
 * 模拟 `AutoGroupSeat` 的渲染期派生 state。
 *
 * 生产代码等价于：
 *
 * ```ts
 * const [closingHeight, setClosingHeight] = useState(shownCap === undefined ? null : height)
 * const heightStyle = resolveClosingHeight(closingHeight, shownCap, height)
 * if (shownCap !== undefined && !sameGroupHeightStyle(closingHeight, heightStyle)) setClosingHeight(heightStyle)
 * ```
 *
 * 值语义相同：`shownCap` 有定义时记录当前实际样式，`undefined` 时原样沿用。
 * @returns {{previous: import('../src/client/group-height.ts').GroupHeightStyle | null}} 可变座位状态。
 */
function createSeat() {
  return { previous: null }
}

/**
 * 渲染一帧并返回贴到 body 上的样式。
 * @param {{previous: object | null}} seat - 座位状态（渲染期派生 state）。
 * @param {boolean | undefined} shownCap - 官方 shownCap。
 * @param {object | null} current - 按当前设置算出的样式。
 * @returns {object | null} 本帧实际样式。
 */
function render(seat, shownCap, current) {
  const resolved = resolveClosingHeight(seat.previous, shownCap, current)
  // 生产代码只在 shownCap 有定义时 setState；undefined 时保留旧值。
  if (shownCap !== undefined) seat.previous = resolved
  return resolved
}

/** 用基线 + 覆盖项算出当前设置下的样式。 */
function style(overrides = {}) {
  return groupHeight({ ...openInput, ...overrides })
}

// ── 纯函数契约 ─────────────────────────────────────────────────────────

test('resolveClosingHeight：shownCap undefined 返回 previous，否则返回 current', () => {
  const previous = { maxHeight: 'min(200px, 25vh)' }
  const current = { maxHeight: 'none', overflowY: 'visible' }
  assert.equal(resolveClosingHeight(previous, undefined, current), previous,
    '关闭帧必须原样返回上一次的实际样式（同一引用，不重算）')
  assert.equal(resolveClosingHeight(previous, true, current), current,
    '展开帧必须返回当前设置算出的样式')
  assert.equal(resolveClosingHeight(previous, false, current), current,
    'shownCap 为 false（平铺模式）也是「有定义」，必须返回 current')
  assert.equal(resolveClosingHeight(null, undefined, current), null,
    '没有历史样式时关闭帧保持 null')
  assert.equal(resolveClosingHeight(previous, true, null), null,
    'current 为 null 时展开帧回官方（null）')
})

// ── 状态序列：四种高度设置 ────────────────────────────────────────────

test('unlimited：关闭首帧保留实际样式，下次 shownCap 有定义时重算', () => {
  const seat = createSeat()
  const opened = render(seat, true, style({ unlimited: true }))
  assert.deepEqual(opened, { maxHeight: 'none', overflowY: 'visible' })

  // 关闭首帧：closed === true → isCurrent 为假，groupHeight 立即回 null。
  const closing = render(seat, undefined, style({ unlimited: true, isCurrent: false }))
  assert.equal(closing, opened, '关闭首帧必须仍是展开时的实际样式')
  assert.deepEqual(closing, { maxHeight: 'none', overflowY: 'visible' })

  // 下次展开（平铺或手动）按当前设置重算，不再沿用旧值。
  const reopened = render(seat, true, style({ percent: 100 }))
  assert.equal(reopened, null, '100% 等于官方默认，重算后不写内联样式')
})

test('50%：关闭首帧保留 min(200px, 25vh)，重开按新百分比重算', () => {
  const seat = createSeat()
  const opened = render(seat, true, style({ percent: 50 }))
  assert.deepEqual(opened, { maxHeight: 'min(200px, 25vh)' })

  const closing = render(seat, undefined, style({ percent: 50, isCurrent: false }))
  assert.deepEqual(closing, { maxHeight: 'min(200px, 25vh)' })

  const reopened = render(seat, true, style({ percent: 150 }))
  assert.deepEqual(reopened, { maxHeight: 'min(600px, 75vh)' })
})

test('100%：展开与关闭首帧都是官方默认（null），重开按新百分比生效', () => {
  const seat = createSeat()
  const opened = render(seat, true, style({ percent: 100 }))
  assert.equal(opened, null)

  const closing = render(seat, undefined, style({ percent: 100, isCurrent: false }))
  assert.equal(closing, null)

  const reopened = render(seat, true, style({ percent: 50 }))
  assert.deepEqual(reopened, { maxHeight: 'min(200px, 25vh)' })
})

test('总开关关闭：展开为官方 null，关闭首帧沿用该值，重开回官方', () => {
  const seat = createSeat()
  const opened = render(seat, true, style({ groupAutoExpand: false }))
  assert.equal(opened, null)

  const closing = render(seat, undefined, style({ groupAutoExpand: false, isCurrent: false }))
  assert.equal(closing, null)

  const reopened = render(seat, true, style({ groupAutoExpand: false, percent: 50 }))
  assert.equal(reopened, null, '总开关关闭时任何百分比都不生效')
})

test('总开关在展开期间关闭：记录官方 null，关闭首帧不得复活旧自定义高度', () => {
  const seat = createSeat()
  // 先展开为 50%……
  render(seat, true, style({ percent: 50 }))
  // ……随后用户关闭总开关；shownCap 仍有定义 → 记录官方 null。
  const official = render(seat, true, style({ groupAutoExpand: false }))
  assert.equal(official, null)

  const closing = render(seat, undefined, style({ groupAutoExpand: false, isCurrent: false }))
  assert.equal(closing, null, '关闭首帧必须沿用最后一次实际显示的官方样式')
})

// ── 历史组与重挂载 ────────────────────────────────────────────────────

test('历史组手动展开：不得沿用旧自定义高度', () => {
  const seat = createSeat()
  // 当前组展开为 50%。
  render(seat, true, style({ percent: 50 }))
  // 组关闭：首帧先保留 50%。
  const closing = render(seat, undefined, style({ percent: 50, isCurrent: false }))
  assert.deepEqual(closing, { maxHeight: 'min(200px, 25vh)' })

  // 之后用户在历史里手动展开：shownCap 有定义，按当前设置（isCurrent=false,
  // history=false）重算 —— 必须回官方，而不是沿用关闭首帧的 50%。
  const manual = render(seat, true, style({ percent: 50, isCurrent: false, history: false }))
  assert.equal(manual, null, '历史手动展开必须回官方默认，旧自定义高度不得污染')
})

test('历史应用开启时，历史手动展开按当前设置重算', () => {
  const seat = createSeat()
  render(seat, true, style({ percent: 50 }))
  const closing = render(seat, undefined, style({ percent: 50, isCurrent: false }))
  assert.deepEqual(closing, { maxHeight: 'min(200px, 25vh)' })

  const manual = render(seat, true, style({ percent: 150, isCurrent: false, history: true }))
  assert.deepEqual(manual, { maxHeight: 'min(600px, 75vh)' })
})

test('卸载重建从 null 开始：不继承旧实例的自定义高度', () => {
  const first = createSeat()
  render(first, true, style({ percent: 50 }))
  assert.deepEqual(first.previous, { maxHeight: 'min(200px, 25vh)' })

  // 重新挂载：新的渲染期派生 state 初始为 null。
  const remounted = createSeat()
  const closing = render(remounted, undefined, style({ percent: 50, isCurrent: false }))
  assert.equal(closing, null, '重建后的关闭首帧不得恢复旧实例记录的值')
  assert.equal(remounted.previous, null)
})

// ── 关闭期内多帧 ──────────────────────────────────────────────────────

test('关闭期内设置变化：每一帧都保持同一次实际显示的高度', () => {
  const seat = createSeat()
  render(seat, true, style({ percent: 50 }))

  // 关闭期间设置可能变化；current 会变，但 shownCap 仍是 undefined。
  const first = render(seat, undefined, style({ percent: 150, isCurrent: false }))
  const second = render(seat, undefined, style({ percent: 0, isCurrent: false }))
  assert.deepEqual(first, { maxHeight: 'min(200px, 25vh)' })
  assert.equal(second, first, '关闭期内的后续帧不得被新设置改写')
})
