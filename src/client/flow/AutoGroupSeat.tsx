/**
 * 克隆自 `chat/ChatGroupSeat.tsx`（212 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * rc.4 同步：`IconAgentsOutlineRegular`、`LiveProcessTitle.thinking` + `thinkingTitle`、
 * 运行中标题选择、`stepRunsGrouped` 判断（改用插件 `flow-utils.ts` 的同名函数）。
 *
 * 修改点（九处，其余逐字保留）：
 *   1. 本地 `useDisclosure()` → `useAutoDisclosure(controller.autoOpen, groupResetVersion)`：
 *      body 跟随当前轮窗口与三维判据自动展开/收起，并保留手动覆盖语义。
 *   2. 新增自动展开时的滚动定位：官方 `toggle` 里有 `initialize(...)`，
 *      但自动展开不经过它，必须在同一帧显式补上（`initialize` + `realign`）。
 *   3. 新增 `GroupOpenContext.Provider`：把 body 展开状态下发给内层行（P3 思考块 / P7 工具行）。
 *   4. `useProcessScroll` 解构出新增的 `realign`。
 *   5. body 增加内联 `style`（自定义高度）：由 `groupHeight()` 算出 `max-height`
 *      （留空时另加 `overflow-y: visible`）。`capped` 判据本身不动——它仍决定
 *      class 与渐隐效果，判据函数只是消费它的结果。
 *   6. body 接入三维收起 controller，并通过 context 下发独立 registry 与 reset 代次；
 *      行级 `auto` 仍使用旧的自动展开窗口公式。
 *   7. 自动收起前把 body 内焦点交给标题按钮，避免官方焦点保护重新展开 body。
 *   8. 组关闭首帧保留实际高度：复用官方 `shownCap` 生命周期，
 *      `resolveClosingHeight()` 决定这一帧是记录当前设置还是沿用旧样式。
 *   9. 把 `members !== undefined` 作为 body 的**实际挂载**信号传给
 *      `useProcessScroll`：本组件在 `members === undefined` 时返回 `null`，
 *      首帧没有 body；没有这个信号，观察器与定位在就绪后永远不会重建。
 *
 * 保留不动（关键）：
 *   - `capped` 计算 → 400px 高度上限（官方逐字保留，见 spec/MOTION-PLAN.md 6.4）
 *   - `useGroupHeaderAction` → header 显隐动画
 *   - `actionBodyRef = useGroupAction(grouped && !open, reveal)` → 折叠动画与焦点保护
 *   - `useProcessScroll` → 内部滚动跟随与边缘渐变
 *   - 全部 `data-*` 属性 → 官方 CSS 与测试依赖
 */
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type MutableRefObject, type ReactNode } from 'react'
import {
  IconAgentsOutlineRegular, IconApiOutlineRegular, IconBrowseOutlineRegular, IconChevronDownOutlineRegular,
  IconChevronUpOutlineRegular, IconCodeOutlineRegular, IconContextInjectionOutlineRegular, IconEditOutlineRegular,
  IconGlobeOutlineRegular, IconPlanOutlineRegular, IconQuestionOutlineRegular, IconSearchOutlineRegular, IconSparkleRegular,
  IconThinkOutlineRegular, TextShimmer,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { GroupKey, NodeReference } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ChatStoreState, ProcessActivity, RunningProcessActivity } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ChatFlowSlotProps } from '../contract/slots.ts'
import { turnProcessOpen } from '../contract/chat-contract.ts'
import { useAutoDisclosure } from '../auto-disclosure.ts'
import {
  latestCommandAnchorOf, latestContextAnchorOf, latestStartedAnchorOf, latestStepOf,
} from '../collapse-timing.ts'
import { useAutoExpandSettings } from '../settings.ts'
import { groupHeight, type GroupHeightStyle } from '../group-height.ts'
import { GroupOpenContext, type GroupOpenState } from '../group-open-context.ts'
import { AutoNodeSeat } from './AutoNodeSeat.tsx'
import { resolveClosingHeight } from './closing-height.ts'
import { chatRenderKey, hiddenOrCollapsing, processTitle, stepRunsGrouped, thinkingTitle } from './flow-utils.ts'
import { useProcessScroll } from './use-process-scroll.ts'
import { useGroupCollapseController } from './use-group-collapse.ts'
import { handoffFocusForAutoCollapse } from './focus-on-collapse.ts'
import { shouldAlignBody, type ScrollAlignState } from './scroll-align.ts'
import css from './AutoGroupSeat.module.css'

/** 座位 props：去掉 `nodeKey`/`groupPart` 后的 `AutoNodeSeat` props。 */
type SeatProps = Omit<ComponentProps<typeof AutoNodeSeat>, 'nodeKey' | 'groupPart'>

/** `AutoGroupSeat` 的 props。 */
export type AutoGroupSeatProps = SeatProps & {
  readonly groupKey: GroupKey
  readonly useChatGroup: ChatFlowSlotProps['useChatGroup']
  readonly useGroupHeaderAction: ChatFlowSlotProps['useGroupHeaderAction']
  /**
   * 读整个 Chat 快照。
   *
   * 本组两个坐标必须**逐成员**判断（「是不是最新一批」「是不是最新一条已开始的」），
   * 而 `useChatNode` 只能在固定 key 上取一个节点、不能遍历成员列表，所以这里
   * 直接读快照里的节点存储。
   */
  readonly useChat: ChatFlowSlotProps['useChat']
}

/** 运行中标题变化的最小停留时长（官方同值）。 */
const PROCESS_TITLE_MINIMUM_MS = 150

/** 标题可显示的活动类别，含"正在思考"。 */
type ProcessTitleActivity = ProcessActivity | 'thinking'

/** 运行中标题的完整状态。 */
interface LiveProcessTitle {
  readonly activity: RunningProcessActivity | 'thinking'
  readonly detail: string
  readonly preparing: boolean
  /** Thinking title composed from the counts when this title was desired; empty while a tool is live. */
  readonly thinking: string
}

/** 每个活动类别的图标（官方同表）。 */
const PROCESS_ICONS: Record<ProcessTitleActivity, ReactNode> = {
  thinking: <IconThinkOutlineRegular />,
  read: <IconBrowseOutlineRegular size={14} />,
  readImage: <IconBrowseOutlineRegular size={14} />,
  search: <IconSearchOutlineRegular size={14} />,
  edit: <IconEditOutlineRegular size={14} />,
  write: <IconEditOutlineRegular size={14} />,
  webSearch: <IconGlobeOutlineRegular />,
  webFetch: <IconBrowseOutlineRegular size={14} />,
  subagents: <IconAgentsOutlineRegular size={14} />,
  plan: <IconPlanOutlineRegular />,
  questions: <IconQuestionOutlineRegular />,
  tools: <IconSparkleRegular size={14} />,
  context: <IconContextInjectionOutlineRegular size={14} />,
  commands: <IconApiOutlineRegular />,
  code: <IconCodeOutlineRegular size={14} />,
}

/** 两个运行中标题是否等价。 */
function sameLiveProcessTitle(left: LiveProcessTitle, right: LiveProcessTitle): boolean {
  return left.activity === right.activity && left.detail === right.detail && left.preparing === right.preparing
    && left.thinking === right.thinking
}

/**
 * 两份高度样式是否逐字段相同。
 *
 * 渲染期派生 state 必须按**值**比较：`groupHeight()` 每次调用都返回新对象，
 * 直接比较引用会让每次渲染都判定为变化并 setState，形成无限渲染。
 * @param left - 上一次记录的高度样式。
 * @param right - 本帧解析出的高度样式。
 * @returns 两者语义相同时为真。
 */
function sameGroupHeightStyle(left: GroupHeightStyle | null, right: GroupHeightStyle | null): boolean {
  if (left === right) return true
  if (left === null || right === null) return false
  return left.maxHeight === right.maxHeight && left.overflowY === right.overflowY
}

/**
 * 克隆自 `chat/ChatGroupSeat.tsx:59-82`。
 *
 * 让运行中标题至少停留 150ms，避免高频抖动。
 * @param desired - 期望显示的标题状态。
 * @param active - 该 group 是否仍在运行。
 * @returns 当前应显示的标题状态。
 */
function useStableLiveProcessTitle(desired: LiveProcessTitle, active: boolean): LiveProcessTitle {
  const [displayed, setDisplayed] = useState(desired)
  const displayedRef = useRef(displayed)
  const desiredRef = useRef(desired)
  const displayedAtRef = useRef(Date.now())
  useEffect(() => {
    desiredRef.current = desired
    if (!active || sameLiveProcessTitle(displayedRef.current, desired)) return
    const remaining = PROCESS_TITLE_MINIMUM_MS - (Date.now() - displayedAtRef.current)
    const commit = (): void => {
      const next = desiredRef.current
      displayedRef.current = next
      displayedAtRef.current = Date.now()
      setDisplayed(next)
    }
    if (remaining <= 0) {
      commit()
      return
    }
    const timer = setTimeout(commit, remaining)
    return () => { clearTimeout(timer) }
  }, [active, desired.activity, desired.detail, desired.preparing, desired.thinking])
  return active ? displayed : desired
}

/** 组内成员的渲染列表。 */
const GroupMembers = memo(function GroupMembers({ members, ...props }: SeatProps & {
  readonly members: readonly NodeReference[]
}) {
  return members.map(member => <AutoNodeSeat {...props} key={chatRenderKey(member)} nodeKey={member.key}
    {...member.groupPart === undefined ? {} : { groupPart: member.groupPart }} />)
})

/** process group 的标题按钮。 */
const ProcessGroupHeader = memo(function ProcessGroupHeader({ groupKey, useChatGroup, usePresentation, t, open, bodyId, toggle, titleButtonRef }: {
  readonly groupKey: GroupKey
  readonly useChatGroup: ChatFlowSlotProps['useChatGroup']
  readonly usePresentation: ChatFlowSlotProps['usePresentation']
  readonly t: ChatFlowSlotProps['t']
  readonly open: boolean
  readonly bodyId: string
  readonly toggle: () => void
  readonly titleButtonRef: MutableRefObject<HTMLButtonElement | null>
}) {
  const data = useChatGroup(groupKey, group => group?.data)
  const detailed = usePresentation(policy => data?.closed === false && policy.liveProcessDetail)
  const live = useStableLiveProcessTitle({
    activity: data?.summary.running ?? 'thinking',
    detail: data?.summary.runningDetail ?? '',
    preparing: data?.summary.preparing === true,
    thinking: data === undefined || data.closed || data.summary.running !== undefined
      ? '' : thinkingTitle(data.summary, t as unknown as (key: string, params?: Record<string, unknown>) => string),
  }, data !== undefined && !data.closed)
  if (data === undefined) return null
  const label = data.closed ? processTitle(data.summary, t as unknown as (key: string, params?: Record<string, unknown>) => string)
    : live.preparing ? t(`message.stepProcess.prepare.${live.activity === 'thinking' ? 'tools' : live.activity}`)
      : live.activity === 'thinking' ? live.thinking : t(`message.stepProcess.${live.activity}`)
  const detail = detailed && !data.closed ? live.detail : ''
  const title = detail === '' ? label : `${label}${t('message.turnProcess.separator')}${detail}`
  const activity = data.closed ? data.summary.counts[0]?.kind ?? 'thinking' : live.activity
  return (
    <button ref={titleButtonRef} type="button" className={css.title} aria-expanded={open} aria-controls={bodyId}
      data-process-activity={activity} onClick={(event) => { event.currentTarget.focus(); toggle() }}>
      <span className={css.leading} aria-hidden="true">
        <span className={css.activityIcon} data-step-process-icon>{PROCESS_ICONS[activity]}</span>
        <span className={css.chevron} data-step-process-chevron>
          {open ? <IconChevronUpOutlineRegular /> : <IconChevronDownOutlineRegular />}
        </span>
      </span>
      <TextShimmer active={!data.closed}>
        <TextShimmer className={css.label}>{title}</TextShimmer>
      </TextShimmer>
    </button>
  )
})

/**
 * 渲染一个 process group：本地自动展开策略 + 现有的外层 Turn 可见性。
 *
 * body 的自动展开与一次性 reset 由当前轮窗口和三维判据编排，而非官方恒为折叠。
 */
export const AutoGroupSeat = memo(function AutoGroupSeat({ groupKey, useChatGroup, useGroupHeaderAction, ...props }: AutoGroupSeatProps) {
  const members = useChatGroup(groupKey, group => group?.members)
  const turn = useChatGroup(groupKey, group => group?.data.turn)
  const closed = useChatGroup(groupKey, group => group?.data.closed)
  const foldCompleted = props.usePresentation(policy => policy.foldCompletedTurns)
  // 设置开关：关闭时该层回到官方行为（恒折叠），与顶部整轮折叠互不影响。
  const settings = useAutoExpandSettings()
  const firstKey = members?.[0]?.key ?? ''
  const presentation = props.useChatNodeProcess(firstKey)
  const bodyWindowOpen = closed !== true || presentation?.turnClosed === false
  const controller = useGroupCollapseController({
    timing: settings.groupCollapseTiming,
    condition: settings.groupCollapseCondition,
    manualRowPolicy: settings.groupManualRowPolicy,
    groupAutoExpand: settings.groupAutoExpand,
    groupClosed: closed === true,
    turnClosed: presentation?.turnClosed === true,
    bodyWindowOpen,
  })
  // ── 改动 1：自动展开策略 ────────────────────────────────────────────────
  // 组 body 由当前轮窗口、三维判据与一次性 reset 编排；下发给行的 auto 仍沿用旧窗口公式，
  // 组 body 的视觉收起时机不得改变行级四种时机。
  const autoOpen = settings.groupAutoExpand && closed !== true
  const { open, setOpen, toggle: toggleDisclosure, following: followsAuto } = useAutoDisclosure(
    controller.autoOpen,
    controller.groupResetVersion,
  )

  // 下发给内层行的状态：
  //  - `open` 供「是否跟随本组的折叠」（P3 思考块用）；
  //  - `auto` 供「本组是否属于当前轮的自动展开窗口」（P7 工具行用：
  //    历史组被手动展开时 open 为真而 auto 为假，内层行必须保持折叠）。
  //
  // 必须 memo：每次渲染新建对象会让 Provider 的所有消费者无条件重渲染。
  //
  // P8 信号层：本组两个坐标，供内层行判断「是否已被取代」。
  //
  // - `latestStep`（批次坐标）—— 同一次模型输出派发的成员共享同一 step，
  //   供「下一批操作出现时」：同批多条一起留，等下批出现才收。
  // - `latestStartedAnchorSeq`（操作坐标）—— **只统计已开始的成员**，
  //   供「下一条操作出现时」。
  //
  // 为什么操作坐标不能直接取「成员里最大的 anchorSeq」：工具节点在流式阶段
  // （`preparing`）就被创建，`anchorSeq` 此时已经定死。若把未执行的也算进来，
  // 同一批的三条工具会在执行前就分出胜负，只有序号最大的那条能展开
  // ——真机已复现「只有 C 展开」。
  //
  // 为什么批次坐标必须从 `location` 恢复：工具进入 `result` 阶段后
  // `data.root.step` 就消失（`ToolResultNode` 没有 `step` 字段）。`stepOfNode`
  // 因此优先读 `node.location.step.step`，组级聚合（`latestStepOf`）随之
  // **不会回退**——否则 step5 的成员会被误判成「最新一批」而永久展开。
  // 这不靠任何历史 state：重挂载时从当前可证明的坐标重新派生，全部未知时
  // 仍 fail-open（宁可保守展开，也不虚构过去的值）。
  //
  // 两个选择器都返回原始值（number | undefined），React 按 `Object.is` 比较，
  // 不会像返回新对象那样每次渲染都判定为变化。
  const latestStep = props.useChat((snapshot) =>
    latestStepOf(members ?? [], key => snapshot.nodes.get(key)))
  const latestStartedAnchorSeq = props.useChat((snapshot) =>
    latestStartedAnchorOf(members ?? [], key => snapshot.nodes.get(key)))
  const latestContextAnchorSeq = props.useChat((snapshot) =>
    latestContextAnchorOf(members ?? [], key => snapshot.nodes.get(key)))
  const latestCommandAnchorSeq = props.useChat((snapshot) =>
    latestCommandAnchorOf(members ?? [], key => snapshot.nodes.get(key)))
  const groupOpenState = useMemo<GroupOpenState>(
    () => ({
      open,
      auto: autoOpen,
      latestStep,
      latestStartedAnchorSeq,
      latestContextAnchorSeq,
      latestCommandAnchorSeq,
      rowResetVersion: controller.rowResetVersion,
      registerRow: controller.registry.registerRow,
    }),
    [open, autoOpen, latestStep, latestStartedAnchorSeq, latestContextAnchorSeq, latestCommandAnchorSeq,
      controller.rowResetVersion, controller.registry.registerRow],
  )
  const bottom = props.useChatNodeBottom(firstKey)
  const deferCollapse = bottom === true && props.deferCollapse
  const turnLocation = props.useChatNode(firstKey, (node) => {
    const location = node?.location
    return location?.kind === 'turn' || location?.kind === 'step' ? location.turn : undefined
  })
  // Detailed 让最新完成的 Turn 像运行中一样平铺，直到下一次输入。
  const grouped = props.usePresentation(policy =>
    stepRunsGrouped(policy.stepGrouping, turnLocation?.status === 'open', deferCollapse))
  const reason = turnLocation?.end?.data.reason.kind
  const alwaysOpen = presentation?.turnClosed === false || presentation?.hasInterleavedInput === true
    || reason === 'aborted' || reason === 'interrupted' || reason === 'error'
  const spec = presentation?.spec
  const selectOpen = useCallback((state: Readonly<ChatStoreState>) => spec !== undefined
    && turnProcessOpen(state, spec, deferCollapse), [spec, deferCollapse])
  const storedOpen = props.useStore(selectOpen)
  const outerHidden = foldCompleted && presentation?.turnClosed === true && spec !== undefined
    && !alwaysOpen && !storedOpen
  const revealOuter = useCallback(() => {
    if (spec !== undefined && !alwaysOpen) props.actions.setTurnProcessOpen(spec.turn, spec.answerStep ?? 0, true)
  }, [props.actions, spec, alwaysOpen])
  const rootRef = props.useGroupAction(outerHidden, revealOuter)
  // header 在平铺的最新 Turn 变成历史时出现；它在折叠时钟上增长，同时 body 关闭。
  // 整个 Turn 正在折叠的 group 在开始关闭的那一帧从不显示 header。
  const headerRef = useRef<HTMLDivElement>(null)
  const deferCompletedTurns = props.usePresentation(policy => policy.collapseTiming === 'next-input')
  useGroupHeaderAction(headerRef, !grouped || (deferCompletedTurns && outerHidden))
  useEffect(() => {
    if (outerHidden && rootRef.current !== null && hiddenOrCollapsing(rootRef.current)) setOpen(false)
  }, [outerHidden, rootRef, setOpen])
  const reveal = useCallback(() => { setOpen(true) }, [setOpen])
  const bodyElementRef = useRef<HTMLDivElement | null>(null)
  const titleButtonRef = useRef<HTMLButtonElement | null>(null)
  // 必须先于官方 useGroupAction 注册：官方 layout effect 发现 body 内还有焦点时会 reveal。
  useLayoutEffect(() => {
    if (controller.decision.shouldCollapse && grouped && !open && followsAuto) {
      handoffFocusForAutoCollapse(bodyElementRef.current, titleButtonRef.current, globalThis.document, followsAuto)
    }
  }, [controller.decision.shouldCollapse, grouped, open, followsAuto])
  const actionBodyRef = props.useGroupAction(grouped && !open, reveal)
  const bodyRef = useCallback((element: HTMLDivElement | null) => {
    bodyElementRef.current = element
    ;(actionBodyRef as MutableRefObject<HTMLDivElement | null>).current = element
  }, [actionBodyRef])
  const contentRef = useRef<HTMLDivElement>(null)
  const bodyId = useId()
  // 改动 9：`members !== undefined` 是 body 的**实际挂载**等价信号。
  // 本组件在数据未就绪时返回 `null`，首帧没有 body；只传 open/grouped 会让
  // 绑定 effect 永远不重跑（观察器与定位都丢失）。
  const { edges, events, initialize, realign } = useProcessScroll(
    actionBodyRef, contentRef, open, grouped, members !== undefined,
  )
  // ── 改动 2：自动展开的滚动定位 ──────────────────────────────────────────
  // 官方 `toggle` 在**手动**展开时调用 `initialize(...)`；自动展开不经过它，
  // 若不补这一步，body 会停在 `scrollTop = 0`。
  //
  // 三处必须同时到位，缺一不可：
  //   1. 判据用 `actual`（open ∥ grouped）而不是 `open` 单独：Turn 从"平铺"
  //      变成"带 400px 上限"时（`grouped` 翻转），body 才第一次出现内部滚动。
  //   2. 用 `useLayoutEffect` 而不是 `useEffect`：`useProcessScroll` 里消费
  //      `initialize` 意图的是 ResizeObserver 回调，它早于被动副作用。
  //   3. 调 `realign()` 把意图**立即**兑现：自动展开后若没有新的尺寸变化，
  //      单靠 `initialize` 会永远等不到消费，定位就丢了。
  //
  // `followsAuto` 排除用户手动展开：那种情况由 `toggle` 自己决定位置
  // （已完成的 group 滚到顶部，与官方一致）。判定逻辑见 `scroll-align.ts`。
  const previousShape = useRef<ScrollAlignState | null>(null)
  useLayoutEffect(() => {
    const current = { open, grouped, followsAuto }
    if (shouldAlignBody(previousShape.current, current)) {
      initialize('bottom')
      realign()
    }
    previousShape.current = current
  }, [open, grouped, followsAuto, initialize, realign])
  const toggle = useCallback(() => {
    if (!open) initialize(closed === false ? 'bottom' : 'top')
    toggleDisclosure()
  }, [closed, initialize, open, toggleDisclosure])
  // next-input 时机下，高度上限只作用于读者打开的 group。正在关闭的 body
  // 保留它最后一次显示时的上限，使过渡从屏幕上的样子开始：
  // 读者打开的 group 从上限收起，而由「平铺的最新 Turn」变成历史的 group
  // 从它的平铺高度收起。
  //
  // 这三行必须在 `return null` 之前：`setClosingCap` 是渲染期 setState，
  // 放在条件返回之后会违反 hooks 规则。
  const shownCap = !grouped ? false : open ? true : undefined
  const [closingCap, setClosingCap] = useState(shownCap ?? true)
  if (shownCap !== undefined && shownCap !== closingCap) setClosingCap(shownCap)
  // 高度上限只作用于读者打开的 group；正在关闭的 body 保留平铺高度，
  // 使过渡从屏幕上的样子开始，而不是先跳到上限。（官方逐字保留）
  const capped = grouped && (!deferCompletedTurns || (shownCap ?? closingCap))
  // 改动 5（高度设置）：把「上限是多少」接上去。
  //
  // 只消费官方 `capped`，不重算 `grouped` —— detailed 模式下 `capped` 恒假，
  // 重算会给本应无上限的组强加上限（Spec §6.3）。
  //
  // `closed === false` 而不是 `!closed`：`closed` 可能是 `undefined`（数据还没到），
  // `!closed` 会把首帧也算成「当前组」而误用自定义高度。
  const height = groupHeight({
    groupAutoExpand: settings.groupAutoExpand,
    capped,
    isCurrent: closed === false,
    unlimited: settings.groupHeightUnlimited,
    mode: settings.groupHeightMode,
    percent: settings.groupHeightPercent,
  })
  // 改动 6：组关闭首帧保留实际高度。
  //
  // `groupHeight()` 每帧按当前设置重算。组一关闭 `isCurrent` 变假，
  // 50% / unlimited 会在收起动画的第一帧跳回官方上限 —— 屏幕上的实际
  // 高度没有被保留。这里用与 `closingCap` **完全相同**的 `shownCap`
  // 生命周期派生状态：
  //
  // - `shownCap` 有定义（展开 / 平铺）：记录本帧按当前设置算出的样式；
  // - `shownCap` 为 `undefined`（正在关闭）：沿用上一次记录的样式。
  //
  // 不监听 `transitionend`、不用定时器，reduced-motion 与无动画路径因此
  // 完全一致；state 初始为 `null`，卸载/重建不会恢复旧实例的值。
  //
  // 与 `closingCap` 一样必须在 `return null` 之前：`setClosingHeight` 是
  // 渲染期 setState，放在条件返回之后会违反 hooks 规则。
  const [closingHeight, setClosingHeight] = useState<GroupHeightStyle | null>(
    shownCap === undefined ? null : height,
  )
  const heightStyle = resolveClosingHeight(closingHeight, shownCap, height)
  if (shownCap !== undefined && !sameGroupHeightStyle(closingHeight, heightStyle)) setClosingHeight(heightStyle)
  if (members === undefined) return null
  const classes = [css.body, !capped ? css.expandedBody : '',
    capped && edges.canScrollUp ? css.fadeTop : '', capped && edges.canScrollDown ? css.fadeBottom : '']
  return (
    <div ref={rootRef} className={css.root} data-chat-group-key={groupKey}
      data-chat-flow-key={groupKey} data-chat-anchor-key={`group:${groupKey}`} data-chat-turn={turn}
      data-chat-paging-anchor={grouped && !open || undefined}
      data-step-process data-group-expanded-mode={!grouped || undefined}>
      <div ref={headerRef}>
        <ProcessGroupHeader groupKey={groupKey} useChatGroup={useChatGroup}
          usePresentation={props.usePresentation} t={props.t} open={open} bodyId={bodyId} toggle={toggle}
          titleButtonRef={titleButtonRef} />
      </div>
      <div ref={bodyRef} id={bodyId} className={classes.join(' ')} data-step-process-body
        style={heightStyle ?? undefined}
        data-scroll-up={edges.canScrollUp || undefined} data-scroll-down={edges.canScrollDown || undefined}
        {...events}>
        <div ref={contentRef} className={css.content} data-step-process-content data-chat-flow="">
          {/* 改动 3：把 body 展开状态下发给内层行（P3 思考块 / P7 工具行） */}
          <GroupOpenContext.Provider value={groupOpenState}>
            <GroupMembers {...props} members={members} />
          </GroupOpenContext.Provider>
        </div>
      </div>
    </div>
  )
})
