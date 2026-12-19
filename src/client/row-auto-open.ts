/**
 * 新增组内行（命令结果 / 上下文与提示）的纯自动展开判据。
 *
 * 不依赖 React 或 settings 单例，便于 node:test 直接断言；运行时由
 * `row-disclosure.ts` 读取设置与 GroupOpenContext 后调用。
 */
import { autoOpenFor, isLatestAnchor, isLatestStep, stepOfNode, type CollapseTiming } from './collapse-timing.ts'

/** 组内新增行的类别：命令结果，或上下文/系统提示。 */
export type GroupRowCategory = 'command' | 'context'

/** 外层命令节点传给子 commandview 的坐标；子行自身拿不到外层 ChatNode。 */
export interface RowCoordinates {
  readonly step: number | undefined
  readonly anchorSeq: number | undefined
}

/**
 * 从任意 ChatNode（或带 anchorSeq/location 的合成对象）取出行坐标。
 * @param node - ChatNode 或 undefined。
 * @returns 组内四时机需要的两个坐标。
 */
export function nodeRowCoordinates(node: unknown): RowCoordinates {
  const anchorSeq = node !== null && typeof node === 'object'
    && typeof (node as { anchorSeq?: unknown }).anchorSeq === 'number'
    ? (node as { anchorSeq: number }).anchorSeq
    : undefined
  return { step: stepOfNode(node), anchorSeq }
}

/** {@link groupRowAutoOpen} 的输入。 */
export interface GroupRowAutoOpenInput {
  /** 该类行的自动展开开关。 */
  readonly enabled: boolean
  /** 该类行的收起时机。 */
  readonly timing: CollapseTiming
  /** 本条是否已经完成；静态注入/提示行视为已完成，命令运行中为 false。 */
  readonly done: boolean
  readonly step: number | undefined
  readonly anchorSeq: number | undefined
  readonly latestStep: number | undefined
  readonly latestStartedAnchorSeq: number | undefined
  /** 操作组 body 是否展开。 */
  readonly groupOpen: boolean
  /** 操作组是否处于当前轮的自动展开窗口。 */
  readonly groupAuto: boolean
}

/**
 * 组内新增行的纯自动判据。
 *
 * 与工具行相同：开关 && 组展开 && 组自动；四时机只决定哪一条/哪一批留下。
 * `anchorSeq` 缺失时 fail-open（视为最新），避免未知坐标让刚出现的行被收起。
 * @param input - 开关、时机、坐标与组状态。
 * @returns 此刻是否应自动展开。
 */
export function groupRowAutoOpen(input: GroupRowAutoOpenInput): boolean {
  const enabled = input.enabled && input.groupOpen && input.groupAuto
  return autoOpenFor({
    timing: input.timing,
    done: input.done,
    isLatestBatch: isLatestStep(input.step, input.latestStep),
    isLatestNode: input.anchorSeq === undefined
      || isLatestAnchor(input.anchorSeq, input.latestStartedAnchorSeq),
    enabled,
  })
}
