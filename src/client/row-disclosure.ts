/**
 * 新增行级披露的公共自动展开适配。
 *
 * 复用的仍是现有自动展开内核：
 *   - useAutoDisclosure / useRegisteredAutoDisclosure（手动 override 与 reset）；
 *   - autoOpenFor（四时机）；
 *   - GroupOpenContext（操作组状态与坐标）；
 *   - useDisclosureResetVersion（外层 Turn 的官方 reset 代次）。
 *
 * 与工具行/思考行的差别只在「autoOpen 的输入从哪里来」：
 *   - 组内的 context/system-prompt/命令类行使用本文件的 group hook；
 *   - turn-trigger/model-retry 是组外独立行，只用当前轮是否打开作为自动窗口；
 *   - 工具视图由现有 useAutoToolDisclosure 控制，不经过这里。
 */
import { createContext, useContext } from 'react'
import { useAutoDisclosure, type AutoDisclosure } from './auto-disclosure.ts'
import { useDisclosureResetVersion } from './disclosure-reset-context.ts'
import { GroupOpenContext } from './group-open-context.ts'
import { useRegisteredAutoDisclosure } from './manual-row-registry.ts'
import {
  groupRowAutoOpen, nodeRowCoordinates,
  type GroupRowCategory, type RowCoordinates,
} from './row-auto-open.ts'
import { useAutoExpandSettings } from './settings.ts'
import { TurnAutoOpenContext } from './turn-auto-open-context.ts'

export { groupRowAutoOpen, nodeRowCoordinates } from './row-auto-open.ts'
export type { GroupRowCategory, GroupRowAutoOpenInput, RowCoordinates } from './row-auto-open.ts'

/** 命令节点子树的行坐标；缺省时按未知坐标处理。 */
export const RowCoordinatesContext = createContext<RowCoordinates | undefined>(undefined)

/** {@link useAutoGroupRowDisclosure} 的选项。 */
export interface AutoGroupRowOptions {
  readonly category: GroupRowCategory
  /** 该行自身的节点坐标；省略时从 RowCoordinatesContext 取（命令子视图用）。 */
  readonly node?: unknown
  /** 本条是否已经完成。 */
  readonly done: boolean
}

/**
 * 组内新增行的自动 disclosure（复用手动 override、组级/Turn reset 与手动行登记）。
 * @param options - 类别、节点坐标来源与完成状态。
 * @returns 与现有自动行相同的 AutoDisclosure。
 */
export function useAutoGroupRowDisclosure({ category, node, done }: AutoGroupRowOptions): AutoDisclosure {
  const settings = useAutoExpandSettings()
  const group = useContext(GroupOpenContext)
  const contextCoordinates = useContext(RowCoordinatesContext)
  const resetVersion = useDisclosureResetVersion()
  const coordinates = node === undefined ? (contextCoordinates ?? nodeRowCoordinates(undefined)) : nodeRowCoordinates(node)
  const enabled = category === 'command' ? settings.commandAutoExpand : settings.contextAutoExpand
  const timing = category === 'command' ? settings.commandCollapseTiming : settings.contextCollapseTiming
  // 旧测试/旧 Provider 可能只注入 latestStartedAnchorSeq（兼容回退）；真实
  // AutoGroupSeat 始终提供类别坐标，且本类行存在时坐标必不为 undefined。
  const latestCategoryAnchorSeq = category === 'command'
    ? (group.latestCommandAnchorSeq ?? group.latestStartedAnchorSeq)
    : (group.latestContextAnchorSeq ?? group.latestStartedAnchorSeq)
  const autoOpen = groupRowAutoOpen({
    enabled,
    timing,
    done,
    step: coordinates.step,
    anchorSeq: coordinates.anchorSeq,
    latestStep: group.latestStep,
    latestCategoryAnchorSeq,
    groupOpen: group.open,
    groupAuto: group.auto,
  })
  return useRegisteredAutoDisclosure(autoOpen, resetVersion)
}

/**
 * 组外当前轮独立行（turn-trigger / model-retry）的自动 disclosure。
 *
 * 已批准规则：只需要一个开关，仅当前活跃轮自动展开；没有四时机下拉。
 * 仍复用手动 override 与官方 Turn reset 代次；历史轮 turnOpen=false 即不自动展开。
 * @returns AutoDisclosure。
 */
export function useAutoTurnNoticeDisclosure(): AutoDisclosure {
  const settings = useAutoExpandSettings()
  const turnOpen = useContext(TurnAutoOpenContext)
  const resetVersion = useDisclosureResetVersion()
  return useAutoDisclosure(settings.turnNoticeAutoExpand && turnOpen, resetVersion)
}
