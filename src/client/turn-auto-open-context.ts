/**
 * 当前节点所属 Turn 是否仍处于打开状态。
 *
 * 顶层独立提示行（turn-trigger / model-retry）不在操作组内，没有
 * GroupOpenContext 的 `auto` 窗口可用。AutoNodeSeat 已按官方规则算出
 * `turnOpen`，这里只把它下发给这两类行：仅当前活跃轮自动展开，历史轮
 * 保持官方折叠。默认值 false 保证没有 Provider 时不会误展开。
 */
import { createContext } from 'react'

/** 当前节点所属 Turn 是否仍打开；仅由 AutoNodeSeat 提供。 */
export const TurnAutoOpenContext = createContext(false)
