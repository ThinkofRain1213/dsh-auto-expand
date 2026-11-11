/**
 * 组关闭首帧的高度（纯函数）。
 *
 * ## 它解决什么
 *
 * `groupHeight()` 每帧都从**当前设置**重算样式，而「当前组」由
 * `closed === false` 判定。组一关闭，`closed` 变 `true`：
 *
 * | 设置 | 展开时 | 关闭首帧（若不保留） |
 * |---|---|---|
 * | 50% | `min(200px, 25vh)` | `null`（跳回官方上限） |
 * | unlimited | `max-height: none` | `null`（跳回官方上限） |
 *
 * body 会在收起动画的**第一帧**先跳回官方高度，再从那个高度开始收起 ——
 * 屏幕上的实际高度没有被保留，「从当前样子收起」就失效了。
 *
 * ## 为什么复用 `shownCap` / `closingCap` 生命周期
 *
 * 官方已经用渲染期派生 state 解决过 `capped` 的同类问题：
 *
 * ```ts
 * const shownCap = !grouped ? false : open ? true : undefined
 * const [closingCap, setClosingCap] = useState(shownCap ?? true)
 * if (shownCap !== undefined && shownCap !== closingCap) setClosingCap(shownCap)
 * const capped = grouped && (!deferCompletedTurns || (shownCap ?? closingCap))
 * ```
 *
 * `shownCap` 是「这一帧 body 是否**实际展示**」的权威信号：
 *
 * - 有定义（`true` 展开 / `false` 平铺）：body 可见，按当前设置重算并记录；
 * - `undefined`：body 正在关闭，沿用上一次记录的实际样式。
 *
 * 高度必须走**同一条**信号，而不是另发明 `transitionend` 或定时器：
 * 过渡结束事件在 reduced-motion、无动画、元素被卸载时都不会到齐，
 * 任何「等动画结束再撤样式」的实现都会在部分路径上留下错误高度。
 *
 * ## 为什么不是「保存设置值」
 *
 * 记录的是**已经贴到 body 上的样式对象**，不是设置项。关闭期间用户改设置
 * 不会改写正在收起的 body；下一次 `shownCap` 有定义时，`AutoGroupSeat`
 * 按当前设置重算并替换。这样：
 *
 * - 关闭后的隐藏期不依赖撤销定时器；
 * - 卸载/重建自然丢弃旧值（state 初始为 `null`）；
 * - 历史组手动展开时 `shownCap` 有定义，按「历史组不应用」重算为官方默认，
 *   不会被旧的自定义高度污染。
 *
 * reduced-motion 与无动画只是 CSS 过渡时长不同，本函数不感知它们，
 * 因此两条路径的状态序列完全一致。
 */
import type { GroupHeightStyle } from '../group-height.ts'

/**
 * 算出本帧应贴到组 body 上的高度样式。
 *
 * 规则只有一条，与官方 `capped = … (shownCap ?? closingCap)` 的取值方式
 * 逐字对应：
 *
 * | `shownCap` | 含义 | 结果 |
 * |---|---|---|
 * | `undefined` | 正在关闭 | `previous`（上一次实际显示的样式） |
 * | `true` / `false` | 正在展示 | `current`（按当前设置重算） |
 *
 * @param previous - 上一次 `shownCap` 有定义时记录的实际样式；`null` 表示没有历史。
 * @param shownCap - 官方 `shownCap`；`undefined` 表示 body 正在关闭。
 * @param current - 按当前设置算出的样式（`groupHeight()` 的结果）。
 * @returns 本帧实际应贴到 body 上的样式；`null` 表示交给 CSS。
 */
export function resolveClosingHeight(
  previous: GroupHeightStyle | null,
  shownCap: boolean | undefined,
  current: GroupHeightStyle | null,
): GroupHeightStyle | null {
  return shownCap === undefined ? previous : current
}
