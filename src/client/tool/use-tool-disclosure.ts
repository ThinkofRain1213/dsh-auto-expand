/**
 * 工具行的自动展开 hook。
 *
 * 它会被交给官方 `ToolCallTree` 的 `useDisclosure` prop，因此必须满足官方契约
 * （`ui-chat/src/client/contract/slots.ts:159`）：
 *
 * ```ts
 * type UseDisclosure = () => { expanded, setExpanded, toggle }
 * ```
 *
 * 即「无参调用、每次调用拥有独立状态」。官方 `ToolRow` 正是按这个契约
 * 无条件调用它的（`ui-tool/.../components/ToolRow.tsx:153`）。
 *
 * ## 判据由两段组成
 *
 * 1. **`enabled`** —— 由 `toolAutoOpen()` 算：开关 && 组展开 && 当前轮自动展开窗口；
 * 2. **时机** —— 由 `autoOpenFor()` 算：`self`（本条完成即收）/ `next-call`
 *    （下一条操作出现即收）/ `next-node`（下一批操作出现即收）/ `group`（随组收）。
 *
 * 四个时机、同一段判据，与思考行**逐字相同**——两者的差别只在信号怎么取，
 * 不在判据本身（见 `collapse-timing.ts` 头部）。
 *
 * ## 信号来源
 *
 * | 信号 | 来源 |
 * |---|---|
 * | `done` | `ToolRowContext.done`（根调用进入 `result` 阶段） |
 * | `isLatestBatch` | `ToolRowContext.step` vs `GroupOpenContext.latestStep` |
 * | `isLatestNode` | `ToolRowContext.anchorSeq` vs `GroupOpenContext.latestStartedAnchorSeq`，且本行 `started` 为真 |
 * | `timing` | `settings.toolCollapseTiming` |
 *
 * ## 外层 Turn 的 reset
 *
 * 本 hook 还订阅 `DisclosureResetContext`（`AutoNodeSeat` 的官方
 * `disclosureReset`）。整轮被隐藏再显示时，外层版本递增，人工覆盖被清除并
 * 按当前自动状态重新派生——与官方 `useDisclosure` 的 reset 语义一致。
 *
 * ## 引用稳定性（关键）
 *
 * 官方 `ToolCall` 把 `useDisclosure` 列入 `useMemo` 的依赖
 * （`ui-tool/.../ToolCallTree.tsx:39`），工厂引用一旦每次渲染都变，官方的
 * `owner` 对象就会反复重建。本文件导出的是**模块级函数**，引用天然恒定，
 * 所以调用方不需要再包一层 `useMemo`。
 */
import { useContext } from 'react'
import type { UseDisclosure } from '../contract/slots.ts'
import { useRegisteredAutoDisclosure } from '../manual-row-registry.ts'
import { useDisclosureResetVersion } from '../disclosure-reset-context.ts'
import { useAutoExpandSettings } from '../settings.ts'
import { GroupOpenContext } from '../group-open-context.ts'
import { toolRowAutoOpen } from './tool-auto-open.ts'
import { ToolRowContext } from './tool-row-context.ts'

/**
 * 官方工具行的自动展开状态。
 *
 * 契约与官方 `UseDisclosure` 完全一致：无参、每次调用独立持有状态、
 * 返回 `{ expanded, setExpanded, toggle }`。
 * @returns 当前展开状态与用户操作。
 */
export function useAutoToolDisclosure(): ReturnType<UseDisclosure> {
  const settings = useAutoExpandSettings()
  const group = useContext(GroupOpenContext)
  const row = useContext(ToolRowContext)
  // 外层 Turn 的官方 disclosure reset 版本：整轮被隐藏再显示时清空人工覆盖，
  // 与官方 `useDisclosure` 的行为保持一致（见 `disclosure-reset-context.ts`）。
  const resetVersion = useDisclosureResetVersion()
  // 判据抽在 `toolRowAutoOpen` 里：包裹层（决定「查看」按钮是否隐藏）
  // 调用的也是同一个函数，两处不可能算出不同结论。
  const { open, setOpen, toggle } = useRegisteredAutoDisclosure(toolRowAutoOpen({
    timing: settings.toolCollapseTiming,
    done: row.done,
    started: row.started,
    step: row.step,
    anchorSeq: row.anchorSeq,
    latestStep: group.latestStep,
    latestStartedAnchorSeq: group.latestStartedAnchorSeq,
    // 三合取仍由 `toolAutoOpen` 表达（它有独立单测），与思考行的 `enabled` 同构。
    toolAutoExpand: settings.toolAutoExpand,
    groupOpen: group.open,
    groupAuto: group.auto,
  }), resetVersion)
  return { expanded: open, setExpanded: setOpen, toggle }
}
