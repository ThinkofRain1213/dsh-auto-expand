/**
 * 设置卡片十七行的状态推导：七个开关 + 九个下拉 + 一个数字输入。
 *
 * 具体为：操作组（1 开关 + 组级收起三维 3 下拉）、思考（1 开关 + 1 下拉）、
 * 工具（1 开关 + 时机 + 隐藏范围 2 下拉）、命令结果（1 开关 + 1 下拉）、
 * 上下文与提示（1 开关 + 1 下拉）、当前轮提示（1 开关）、高度（1 数字 + 1 开关 + 1 范围下拉）。
 *
 * 单独成模块的理由与 `settings-write.ts` / `scroll-align.ts` 相同：这是有分支的
 * 判定逻辑，必须能被直接断言。设置卡片的 DOM 渲染需要 React 与 slot 运行时，
 * 但「哪一行该变灰」是纯数据推导。
 *
 * ## 为什么需要「变灰」
 *
 * 思考块与工具行都渲染在 group body **内部**（两者都从 `GroupOpenContext`
 * 读大段的展开状态），大段折叠时它们都不可见。所以「自动展开操作组」关掉之后，
 * 「自动展开思考过程」与「自动展开工具结果」都是**永远不会生效**的开关。
 *
 * 再往下一层：**某个开关关闭时，该层的收起时机也不生效**——没有自动展开，
 * 就没有「什么时候收起」可言。所以时机行比开关行多一道门控，而且需要知道
 * **被谁锁住**，描述里才好点名那个开关。
 *
 * 高度段的门控不同：高度值只由**应用范围**决定（`off` 或
 * `auto-expand + 总开关关闭` 时无意义），而范围下拉本身**永远可用**。
 */

import type { GroupHeightMode } from './group-height.ts'
import type {
  GroupCollapseCondition, GroupCollapseTiming,
} from '../shared/group-collapse.ts'

/** 三个开关的当前值。 */
export interface SwitchValues {
  readonly groupAutoExpand: boolean
  readonly reasoningAutoExpand: boolean
  readonly toolAutoExpand: boolean
  readonly commandAutoExpand: boolean
  readonly contextAutoExpand: boolean
  readonly turnNoticeAutoExpand: boolean
  /** 高度值：是否**不限制**高度。 */
  readonly groupHeightUnlimited: boolean
  /** 高度的应用范围：`off | auto-expand | all`（顺序即设置页下拉顺序）。 */
  readonly groupHeightMode: GroupHeightMode
}

/**
 * 设置卡片实际消费的值。
 *
 * 在开关值之外补上组级收起的前两维：门控只取决于「时机」与「条件」，
 * 手动行策略没有自己的上层判据（它的锁定完全由前两项决定），因此不需要
 * 读它的值——少读一个字段就少一处「状态与设置不一致」的可能。
 */
export interface SettingsCardValues extends SwitchValues {
  /** 组级收起时机：`group | turn | never`。 */
  readonly groupCollapseTiming: GroupCollapseTiming
  /** 组级收起条件：`always | no-manual-rows`。 */
  readonly groupCollapseCondition: GroupCollapseCondition
}

/** 一行开关的渲染状态。 */
export interface SwitchRowState {
  /** 显示给用户的当前值。 */
  readonly checked: boolean
  /** 是否拒绝输入并变灰。 */
  readonly locked: boolean
  /** 描述行是否应换成「由谁控制」的说明。 */
  readonly gatedText: boolean
}

/**
 * 下拉行的锁定原因。
 *
 * - `none`：未锁；
 * - `workGroup`：由「自动展开操作组」总开关锁（四个既有行，以及组级三维的
 *   全部三行）；
 * - `own`：由本层开关锁（思考/工具行自己的自动展开开关）；
 * - `never`：由组级「收起时机 = 不自动收起」锁——没有收起事件，后继项无意义；
 * - `no-manual-rows`：由组级「收起条件 = 仅在没有手动展开行时」锁——真正
 *   收起时必然没有手动行，策略项无意义。
 *
 * 后两项**没有改变**前两项的既有含义：组级三行的门控不依赖思考/工具开关。
 */
export type SelectGate = 'none' | 'workGroup' | 'own' | 'never' | 'no-manual-rows'

/**
 * 一行下拉的渲染状态。
 *
 * 与 {@link SwitchRowState} 的区别：时机行的「值」是枚举（由调用方直接读设置），
 * 所以只需要表达「锁没锁」和「被谁锁」——后者决定描述里该点名哪个开关。
 *
 * **没有值字段是刻意的**：锁定只禁止输入，值始终来自设置本身；状态推导
 * 不可能把用户的选择改写掉，也就不会出现「看起来生效的假设置」。
 */
export interface SelectRowState {
  /** 是否拒绝输入并变灰。 */
  readonly locked: boolean
  /** 锁定原因；决定描述里点名哪个控制者。 */
  readonly gate: SelectGate
}

/**
 * 一行数字输入的渲染状态。
 *
 * 与 {@link SelectRowState} 同形，但单独命名：数字行的控件是 `<input>` 而不是
 * 下拉，将来若两者的锁定规则分化，名字已经分开了。
 *
 * `unlimited` 是高度百分比框最直接的锁定来源：无上限时那个数字没有意义。
 * `mode` 是第二来源：应用范围本身没有生效窗口时，高度值同样无意义。
 * **`unlimited` 优先于 `mode`**——两个原因同时成立时，先报「百分比本来就不
 * 生效」这个更直接的原因。
 */
export interface NumberRowState {
  readonly locked: boolean
  readonly gate: 'none' | 'unlimited' | 'mode'
}

/**
 * 被门控的**开关行**：既带值（`checked`）又带锁定状态。
 *
 * 与 {@link SwitchRowState} 的区别：没有 `gatedText`——高度这一组只有
 * 「不限制高度」一行是开关，而它的描述在 `locked` 时直接换成
 * {@link SettingsCardState.heightValueLockReason} 对应的一句，
 * 不需要额外的布尔去驱动文案。
 *
 * **刻意不带 `gate`**：这一行只有一个锁定来源（应用范围没有生效窗口），
 * 「被谁锁」的信息已经由 `heightValueLockReason` 表达；再存一份枚举就是
 * 同一个事实的第二个来源，渲染层也可能悄悄只读其中一份。
 */
export interface GatedSwitchRowState {
  readonly checked: boolean
  readonly locked: boolean
}

/** 整张卡片的十七行状态。 */
export interface SettingsCardState {
  readonly workGroup: SwitchRowState
  /**
   * 组级收起时机（操作组分组第 2 行）。只被总开关锁。
   */
  readonly groupTiming: SelectRowState
  /**
   * 组级收起条件（第 3 行）。总开关关闭或时机为 `never` 时锁。
   */
  readonly groupCondition: SelectRowState
  /**
   * 实际收起时对手动展开行的处理（第 4 行）。
   *
   * 总开关关闭、时机为 `never`、或条件为 `no-manual-rows` 时锁——三个原因
   * 按「从上层到下层」优先级上报，描述里点名最近的那一层。
   */
  readonly manualRowPolicy: SelectRowState
  readonly reasoning: SwitchRowState
  readonly reasoningTiming: SelectRowState
  readonly tool: SwitchRowState
  readonly toolTiming: SelectRowState
  /** 命令结果组：开关与时机都随操作组总开关/自身开关门控。 */
  readonly command: SwitchRowState
  readonly commandTiming: SelectRowState
  /** 上下文与提示词组：默认关闭，但门控规则与命令/思考/工具相同。 */
  readonly context: SwitchRowState
  readonly contextTiming: SelectRowState
  /** 当前轮提示：组外独立行，不受操作组总开关影响，无时机下拉。 */
  readonly turnNotice: SwitchRowState
  /** 隐藏查看按钮（P9）。**永不锁死**，与其它行不同。 */
  readonly inspectScope: SelectRowState
  /**
   * 选中「运行中隐藏」时，该档是否因自动展开关闭而**失效**。
   *
   * - `none`：有效；
   * - `workGroup` / `own`：没有「运行中」可言，该档等同于「不隐藏」。
   *
   * 这不是门控——该行照样可以操作，只是说明里要点名原因。
   */
  readonly inspectScopeIdle: 'none' | 'workGroup' | 'own'
  /**
   * 高度第三行（开关「不限制高度」）。
   *
   * 应用范围没有生效窗口时（`off`，或 `auto-expand` + 总开关关闭）被锁；
   * 锁定时保留 `checked` 原值。范围下拉始终可用，用户可先改范围再回来拨它。
   */
  readonly heightUnlimited: GatedSwitchRowState
  /**
   * 高度第二行（百分比输入框）：被「不限制高度」或应用范围锁。
   *
   * 先看「不限制高度」（`unlimited`），再看应用范围（`mode`）；
   * 两者都不成立时才可操作。
   */
  readonly heightPercent: NumberRowState
  /**
   * 高度值（百分比与「不限制高度」）是否因应用范围而失去意义。
   *
   * 公式：`mode === 'off' || (mode === 'auto-expand' && !groupAutoExpand)`。
   * `all` 不受总开关限制，因此永远为假——这正是「关闭总开关后仍可对
   * 历史组应用高度」的设置页表达。
   */
  readonly heightValuesLocked: boolean
  /**
   * 高度值被范围锁住的具体原因；决定描述里点哪一种场景。
   *
   * - `none`：未锁；
   * - `mode-off`：范围 = 关闭自定义高度；
   * - `mode-auto-expand`：范围 = 仅自动展开，但总开关关闭，没有生效窗口。
   *
   * 与 `heightPercent.gate` 的分工：后者回答「按钮灰不灰」（且先报
   * `unlimited`），这里回答「为什么灰」——两个原因都指向范围时，
   * 文案必须区分「你关掉了范围」与「范围依赖的总开关关了」。
   */
  readonly heightValueLockReason: 'none' | 'mode-off' | 'mode-auto-expand'
}

/**
 * 推导十七行的渲染状态。
 *
 * 七条规则：
 *
 *  1. **操作组开关永不被锁**。它是这组设置里唯一能独立决策的一层；
 *  2. **操作组关闭 → 思考/工具/命令结果/上下文与提示开关被锁**。它们确实不会生效；
 *  3. **开关关闭 → 该层的时机行被锁**，且锁定原因记为 `own`；操作组关闭时
 *     记为 `workGroup`（优先），这样描述里点名的是最近的那一层的控制者；
 *  4. **组级三维逐级门控**：总开关关闭 → 三行全锁（`workGroup`）；时机为
 *     `never` → 条件与策略锁（`never`）；条件为 `no-manual-rows` → 仅策略锁
 *     （`no-manual-rows`）。原因按上层优先上报，见 §7.2；
 *  5. **组级三维不读取思考/工具开关**：即使某类行的自动展开关闭，用户仍可能
 *     手动打开它，条件与策略依然有意义；
 *  6. **高度值只由应用范围锁**：`off`，或 `auto-expand` 且总开关关闭时，
 *     百分比与「不限制高度」都无意义；`all` 永远不受总开关限制。**范围下拉
 *     本身永不锁**——用户要先能改范围，才谈得上让高度值重新生效；
 *  7. **锁住时保留原值，不强制改写**。开关行的 `checked` 原样透出；下拉行
 *     根本不带值（渲染层直接读设置），所以锁定无从抹掉用户的选择。
 *
 * @param values - 当前设置（开关 + 组级收起前两维 + 高度应用范围）。
 * @returns 十七行各自的渲染状态。
 */
export function deriveSettingsCardState(values: SettingsCardValues): SettingsCardState {
  // 开关行的锁定条件：都渲染在 group body 内部，操作组不开就无从生效。
  const innerLocked = !values.groupAutoExpand
  /**
   * 时机行的锁定原因：先看操作组（更上层），再看本层开关。
   * @param enabled - 该层自己的自动展开开关。
   * @returns 锁定原因。
   */
  const timingGate = (enabled: boolean): SelectRowState['gate'] => {
    if (!values.groupAutoExpand) return 'workGroup'
    if (!enabled) return 'own'
    return 'none'
  }
  const reasoningGate = timingGate(values.reasoningAutoExpand)
  const toolGate = timingGate(values.toolAutoExpand)
  const commandGate = timingGate(values.commandAutoExpand)
  const contextGate = timingGate(values.contextAutoExpand)
  /**
   * 组级三维的第一道门：总开关。三行都渲染在操作组分组里，总开关关闭时
   * 整组设置都不生效。
   */
  const groupGate: SelectGate = values.groupAutoExpand ? 'none' : 'workGroup'
  /**
   * 第二道门：时机为 `never` 时没有收起事件，条件无可判断。
   * 上层原因（`workGroup`）优先，与时机行的既有规则一致。
   */
  const conditionGate: SelectGate = groupGate !== 'none'
    ? 'workGroup'
    : values.groupCollapseTiming === 'never' ? 'never' : 'none'
  /**
   * 第三道门：条件为 `no-manual-rows` 时，真正收起必然没有手动行，
   * 策略项无意义。直接继承上一道门，天然保证「上层原因优先」。
   */
  const policyGate: SelectGate = conditionGate !== 'none'
    ? conditionGate
    : values.groupCollapseCondition === 'no-manual-rows' ? 'no-manual-rows' : 'none'
  /**
   * 高度值的锁定公式（设计文档 §5.2）：
   * `off` 恒锁；`auto-expand` 只在总开关关闭时锁；`all` 恒不锁。
   *
   * 这是**唯一**的判据——不要在这里重新引入旧的应用范围布尔，
   * 它只属于迁移层（`settings.ts` 的原始读取）。
   */
  const heightValuesLocked = values.groupHeightMode === 'off'
    || (values.groupHeightMode === 'auto-expand' && !values.groupAutoExpand)
  /**
   * 高度值被锁的具体场景；文案据此区分「范围被关掉」与「总开关关掉」。
   * `all` 与 `auto-expand + 总开关开启` 都不会锁，因此不可能落到后两支。
   */
  const heightValueLockReason: SettingsCardState['heightValueLockReason'] =
    values.groupHeightMode === 'off'
      ? 'mode-off'
      : heightValuesLocked ? 'mode-auto-expand' : 'none'
  return {
    workGroup: { checked: values.groupAutoExpand, locked: false, gatedText: false },
    // 组级三维：逐级门控，只推导锁状态，不碰设置值。
    groupTiming: { locked: groupGate !== 'none', gate: groupGate },
    groupCondition: { locked: conditionGate !== 'none', gate: conditionGate },
    manualRowPolicy: { locked: policyGate !== 'none', gate: policyGate },
    reasoning: {
      checked: values.reasoningAutoExpand,
      locked: innerLocked,
      gatedText: innerLocked,
    },
    reasoningTiming: { locked: reasoningGate !== 'none', gate: reasoningGate },
    tool: {
      checked: values.toolAutoExpand,
      locked: innerLocked,
      gatedText: innerLocked,
    },
    toolTiming: { locked: toolGate !== 'none', gate: toolGate },
    command: {
      checked: values.commandAutoExpand,
      locked: innerLocked,
      gatedText: innerLocked,
    },
    commandTiming: { locked: commandGate !== 'none', gate: commandGate },
    context: {
      checked: values.contextAutoExpand,
      locked: innerLocked,
      gatedText: innerLocked,
    },
    contextTiming: { locked: contextGate !== 'none', gate: contextGate },
    turnNotice: {
      checked: values.turnNoticeAutoExpand,
      locked: false,
      gatedText: false,
    },
    // 隐藏查看按钮：**永不锁死**（用户明确要求它是独立设置）。
    //
    // 但「运行中隐藏」这一档依赖自动展开：`enabled = 工具开关 && 组展开 && 组自动`
    // 为假时没有「运行中」可言，该档实际等同于「不隐藏」。这不是门控——
    // 行照样可操作，只是说明文案要点名原因（`inspectScopeIdle`）。
    inspectScope: { locked: false, gate: 'none' },
    // 优先报操作组（更上层），与时机行的 gate 规则一致。
    inspectScopeIdle: !values.groupAutoExpand ? 'workGroup'
      : !values.toolAutoExpand ? 'own'
        : 'none',
    // 高度第三行（「不限制高度」开关）：只在范围没有生效窗口时锁。
    // `checked` 原样透出——范围从 `off` 改回 `all` 时，用户之前的无上限
    // 选择应原样回来，不能被锁状态抹掉。
    heightUnlimited: {
      checked: values.groupHeightUnlimited,
      locked: heightValuesLocked,
    },
    // 百分比输入框有**两个**锁定来源，按「更直接」优先上报：
    //   1. 「不限制高度」开启 → 数字本来就不参与计算；
    //   2. 应用范围没有生效窗口 → 整个高度值都不生效。
    // 注意这里**不复用** `timingGate()`：它先看大段开关再看本层，
    // 而高度与大段开关的关系只经由 `auto-expand` 这一档，用它会误报。
    heightPercent: values.groupHeightUnlimited
      ? { locked: true, gate: 'unlimited' }
      : heightValuesLocked
        ? { locked: true, gate: 'mode' }
        : { locked: false, gate: 'none' },
    heightValuesLocked,
    heightValueLockReason,
  }
}
