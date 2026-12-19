/**
 * 所属操作组的展开状态、两个坐标与行登记接口，供内层思考行和工具行使用。
 *
 * `open` 与 `auto` 必须分开：历史操作组被用户手动展开时 `open === true` 但
 * `auto === false`，若内层行只看 `open`，用户一展开历史大段，里面的行就会全部
 * 自动弹出，直接破坏「历史轮次完全不受影响」的承诺（`CAPABILITY-MATRIX.md` E1）。
 *
 * ## 两个坐标
 *
 * | 坐标 | 语义 | 用途 |
 * |---|---|---|
 * | `step` | **批次**：一次模型输出派发的全部操作共享同一值 | 同批多条**一起**展开 |
 * | `anchorSeq` | **单条**：每个节点唯一 | 串行时「永远只留最新的一条操作」 |
 *
 * 操作坐标只统计**已开始**（走出 `preparing`）的成员，避免同批并行工具在准备阶段
 * 就被最大的 anchorSeq 提前收起。信息缺失时两个坐标都保守地视为「最新」。
 *
 * ## 行登记与 reset
 *
 * `registerRow` 在 committed render 后接收 `{ open, following }`，卸载时接收 null；
 * `rowResetVersion` 只在组级策略要求清除行手动意图时递增。没有 Provider 时默认代次
 * 为 0 且没有登记接口，行仍可独立使用 disclosure。
 *
 * ## 默认值
 *
 * `open: true` 沿用 P3 以来的取值：`groupPart === 'response'` 的渲染发生在
 * 组之外、没有 Provider，取默认值不影响——响应区没有思考块。
 * `auto: false` 保证没有 Provider 时不会有任何内层行被自动展开。
 */
import { createContext } from 'react'

/** 登记或注销组内一行；null 表示该行已卸载。 */
export type RegisterGroupRow = (
  id: string,
  state: { readonly open: boolean; readonly following: boolean } | null,
) => void

/** 所属操作组的展开状态、坐标与行登记接口。 */
export interface GroupOpenState {
  /** body 当前是否展开（含用户手动覆盖）。 */
  readonly open: boolean
  /** 该操作组是否处于「当前轮的自动展开窗口」。 */
  readonly auto: boolean
  /** 本组最新成员的 `step`（批次坐标）；尚无成员时为 `undefined`。 */
  readonly latestStep: number | undefined
  /**
   * 本组**最新一条已开始的操作**的 `anchorSeq`（操作坐标）；尚无已开始成员时为 `undefined`。
   *
   * 「已开始」= 思考节点（恒已开始）或走出 `preparing` 的工具节点。
   */
  readonly latestStartedAnchorSeq: number | undefined
  /**
   * 本组最新一条上下文/系统提示类行（context / system-prompt）的 `anchorSeq`。
   *
   * 新增类别不与 assistant-step/tool-call 的已开始坐标混比：context/prompt 的
   * anchor 来自输入/请求事件，通常早于后续 assistant-step 的首可见 seq。
   */
  readonly latestContextAnchorSeq: number | undefined
  /** 本组最新一条命令结果类行（command / manual-compaction / compaction）的 `anchorSeq`。 */
  readonly latestCommandAnchorSeq: number | undefined
  /** 行手动 override 的 reset 代次；仅变化时清除一次。 */
  readonly rowResetVersion: number
  /** 当前组的行登记接口；没有 Provider 或登记源时缺省。 */
  readonly registerRow?: RegisterGroupRow
}

/** 所属操作组的状态；无 Provider 时按「展开、但不自动展开内层行」处理。 */
export const GroupOpenContext = createContext<GroupOpenState>({
  open: true,
  auto: false,
  latestStep: undefined,
  latestStartedAnchorSeq: undefined,
  latestContextAnchorSeq: undefined,
  latestCommandAnchorSeq: undefined,
  rowResetVersion: 0,
})
