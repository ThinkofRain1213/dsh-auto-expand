/**
 * 单个操作组的收起判据、手动行登记与一次性 reset 编排。
 *
 * reset 在渲染期派生态中收敛，避免 effect 造成一帧旧状态；只有活跃签名
 * 进入或变化才递增，签名失效（null）只记录，不产生新事件。
 */
import { useState, useSyncExternalStore } from 'react'
import {
  decideGroupCollapse,
  type GroupCollapseDecision,
  type GroupCollapseInput,
} from '../../shared/group-collapse.ts'
import { createManualRowRegistry } from '../manual-row-registry.ts'

/** 控制器输入；手动行数量由本组 registry 提供，body 自动展开另受当前轮窗口约束。 */
export type GroupCollapseControllerInput = Omit<GroupCollapseInput, 'manualOpenCount'> & {
  readonly bodyWindowOpen: boolean
}

/** 单个操作组的完整收起编排状态。 */
export interface GroupCollapseController {
  readonly autoOpen: boolean
  readonly groupResetVersion: number
  readonly rowResetVersion: number
  readonly registry: ReturnType<typeof createManualRowRegistry>
  readonly manualOpenCount: number
  readonly decision: GroupCollapseDecision
}

interface ResetState {
  readonly signature: string | null
  readonly groupResetVersion: number
  readonly rowResetVersion: number
}

/**
 * 编排一个操作组；每个 hook 实例持有独立 registry。
 * @param input - 三维设置、总开关与组/轮结束信号。
 * @returns 组 body 自动状态、reset 代次、registry 与当前判据。
 */
export function useGroupCollapseController(
  input: GroupCollapseControllerInput,
): GroupCollapseController {
  const [registry] = useState(createManualRowRegistry)
  const manualOpenCount = useSyncExternalStore(
    registry.subscribe,
    registry.getSnapshot,
    registry.getSnapshot,
  )
  const { bodyWindowOpen, ...collapseInput } = input
  const decision = decideGroupCollapse({ ...collapseInput, manualOpenCount })
  const autoOpen = input.groupAutoExpand && bodyWindowOpen && !decision.shouldCollapse
  const signature = decision.shouldCollapse
    ? `${input.timing}|${input.condition}|${input.manualRowPolicy}`
    : null
  const [reset, setReset] = useState<ResetState>({
    signature: null,
    groupResetVersion: 0,
    rowResetVersion: 0,
  })

  if (signature !== reset.signature) {
    const active = signature !== null
    setReset({
      signature,
      groupResetVersion: reset.groupResetVersion + (active ? 1 : 0),
      rowResetVersion: reset.rowResetVersion + (active && decision.resetRows ? 1 : 0),
    })
  }

  return {
    autoOpen,
    groupResetVersion: reset.groupResetVersion,
    rowResetVersion: reset.rowResetVersion,
    registry,
    manualOpenCount,
    decision,
  }
}
