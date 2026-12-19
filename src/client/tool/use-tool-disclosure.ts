/**
 * 工具行的自动展开 hook。
 *
 * 它会被交给官方 `ToolCallTree` 的 `useDisclosure` prop，因此必须满足官方契约
 * （`ui-chat/src/client/contract/slots.ts:178`，rc.4 仍从
 * `@deepseek-ai/dsh-client-ui-chat/client` 导出；rc.2 在 :159，形状未变）：
 * 上游版本：`@deepseek-ai/dsh-client-ui-tool@0.3.0-rc.4`、
 * `@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4`，commit 22a53e17f6。
 *
 * ```ts
 * type UseDisclosure = () => { expanded, setExpanded, toggle }
 * ```
 *
 * 即「无参调用、每次调用拥有独立状态」。rc.4 的类型注释补充了
 * 「Each invocation has independent open state; display-mode changes do not reset it.」
 * 官方 `ToolRow`（`ui-tool/.../components/ToolRow.tsx:201`）、rc.4 新增的
 * `ProgramCallBranch`（`ui-tool/.../ToolCallTree.tsx:134`）、`QuestionToolRow`
 * 与 `BashRow` 都按这个契约无条件调用它。
 *
 * ## rc.4：程序/代码行
 *
 * rc.4 `ToolCallTree.tsx` 对 `run_code` / `cua_run_code` 多渲染一层
 * `ProgramCallBranch`，其头行调用 `useDisclosure()` 后取
 * `expanded = programCallsOpen || opened`（`programCallsOpen` 来自官方
 * `usePresentation` 的 verbose 策略，不由本 hook 负责）。该调用发生在插件的
 * `ToolRowContext.Provider` 之内，因此本 hook 对它同样成立：拿到的是根节点的
 * `step/anchorSeq/started/done`，展开状态自动跟随四时机；`programCallsOpen`
 * 为真时官方以外层 OR 强制展开且不可折叠，本 hook 返回的 `toggle` 只影响
 * 底层 `opened`，不与该策略冲突。每个 `ProgramCallBranch` 的调用都会经
 * `useId` 在 manual-row-registry 里独立登记。`usePresentation` 不进入本 hook，
 * 其变化也不会清除本 hook 的人工 override（与官方「display-mode changes do not
 * reset it」一致；清 override 仍只由后续的组 reset / Turn reset 版本触发）。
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
 * （`ui-tool/.../ToolCallTree.tsx:32-42`），工厂引用一旦每次渲染都变，官方的
 * `owner` 对象就会反复重建。本文件导出的是**模块级函数**，引用天然恒定，
 * 所以调用方不需要再包一层 `useMemo`；rc.4 的 `ProgramCallBranch` 也是经由
 * 同一个 prop 取到本函数。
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
