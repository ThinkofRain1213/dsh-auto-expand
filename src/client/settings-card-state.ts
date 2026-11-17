/**
 * 设置卡片十二行的状态推导：四个开关 + 五个下拉 + 高度三行。
 *
 * 具体为：操作组（1 开关 + 组级收起三维 3 下拉）、思考（1 开关 + 1 下拉）、
 * 工具（1 开关 + 时机 + 隐藏范围 2 下拉）、高度（1 开关 + 1 数字 + 1 开关）。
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
 */

import type {
  GroupCollapseCondition, GroupCollapseTiming,
} from '../shared/group-collapse.ts'

/** 三个开关的当前值。 */
export interface SwitchValues {
  readonly groupAutoExpand: boolean
  readonly reasoningAutoExpand: boolean
  readonly toolAutoExpand: boolean
  /** 高度第一行：是否**不限制**高度。**永不被锁。** */
  readonly groupHeightUnlimited: boolean
  /** 高度第三行：历史轮次是否也应用。 */
  readonly groupHeightHistory: boolean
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
 * `unlimited` 是高度百分比框唯一的锁定来源：无上限时那个数字没有意义。
 */
export interface NumberRowState {
  readonly locked: boolean
  readonly gate: 'none' | 'unlimited'
}

/**
 * 被门控的**开关行**：既带值（`checked`）又带锁定原因。
 *
 * `SwitchRowState` 只有 `locked` 没有 `gate`，而高度第三行需要知道「被谁锁」；
 * `SelectRowState` 有 `gate` 却没有 `checked`，而且是下拉的语义。
 * 两者都不合适，因此单独一个类型。
 */
export interface GatedSwitchRowState {
  readonly checked: boolean
  readonly locked: boolean
  readonly gate: 'none'
}

/** 整张卡片的十二行状态。 */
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
   * 高度第一行（开关「不限制高度」）。**永不锁死**，与操作组开关同级。
   *
   * 它是高度这一组里唯一能独立决策的控件，因此没有任何上层控制者。
   */
  readonly heightUnlimited: SwitchRowState
  /** 高度第二行（百分比输入框），**只被「不限制高度」锁**。 */
  readonly heightPercent: NumberRowState
  /**
   * 高度第三行（**开关**，不是下拉）。**不受任何门控。**
   *
   * 用 {@link GatedSwitchRowState} 而不是 `SelectRowState`：后者是下拉行的类型，
   * 用在开关上会让后来者以为这一行是下拉。`checked` 也在这里给出，
   * 避免「值从 settings 取、状态从这里取」的双来源。
   *
   * `gate` 恒为 `'none'`：它表达的是「高度设置的应用范围」，与「高度值是多少」
   * 正交 —— 无论用户选了百分比还是无上限，都可以决定是否延伸到历史组。
   */
  readonly heightHistory: GatedSwitchRowState
  /**
   * 「操作组自动展开」关闭时，高度设置**可编辑但不生效**。
   *
   * 这不是门控——行照样能操作，只是说明文案要点名原因。与
   * `inspectScopeIdle` 是同一套做法：不锁行，只在描述里解释。
   */
  readonly groupHeightIdle: boolean
}

/**
 * 推导十二行的渲染状态。
 *
 * 六条规则：
 *
 *  1. **操作组开关永不被锁**。它是这组设置里唯一能独立决策的一层；
 *  2. **操作组关闭 → 思考/工具开关被锁**。它们确实不会生效；
 *  3. **开关关闭 → 该层的时机行被锁**，且锁定原因记为 `own`；操作组关闭时
 *     记为 `workGroup`（优先），这样描述里点名的是最近的那一层的控制者；
 *  4. **组级三维逐级门控**：总开关关闭 → 三行全锁（`workGroup`）；时机为
 *     `never` → 条件与策略锁（`never`）；条件为 `no-manual-rows` → 仅策略锁
 *     （`no-manual-rows`）。原因按上层优先上报，见 §7.2；
 *  5. **组级三维不读取思考/工具开关**：即使某类行的自动展开关闭，用户仍可能
 *     手动打开它，条件与策略依然有意义；
 *  6. **锁住时保留原值，不强制改写**。开关行的 `checked` 原样透出；下拉行
 *     根本不带值（渲染层直接读设置），所以锁定无从抹掉用户的选择。
 *
 * @param values - 当前设置（开关 + 组级收起前两维）。
 * @returns 十二行各自的渲染状态。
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
    // 高度第一行（「不限制高度」开关）：高度组里唯一能独立决策的控件，
    // **永不被锁**——即使大段开关关闭，用户「我想要无上限」的意图仍然有效，
    // 关掉再打开时应原样回来。强行灰化会让用户以为设置丢了。
    // 大段关闭时高度确实不生效，但那由 `groupHeightIdle` 用文案说明，不锁行
    // ——与第六行（隐藏查看按钮）同一套做法。
    heightUnlimited: {
      checked: values.groupHeightUnlimited,
      locked: false,
      gatedText: false,
    },
    // 百分比输入框**只被「不限制高度」锁**：无上限时那个数字没有意义。
    // 注意这里**不复用** `timingGate()`：那个函数先看大段开关再看本层，
    // 而高度行与大段开关的关系是「不锁、只说明」，用它会错误报成 `workGroup`。
    heightPercent: values.groupHeightUnlimited
      ? { locked: true, gate: 'unlimited' }
      : { locked: false, gate: 'none' },
    // 历史开关**不受任何门控**：它表达的是「应用范围」，与「高度值是多少」正交。
    // 无论用户选百分比还是无上限，都可以决定是否延伸到历史组。
    // `checked` 从这里给出（读 `values.groupHeightHistory`），而不是让渲染层
    // 直接从 settings 取 —— 那样这一行就有两个数据来源。
    heightHistory: {
      checked: values.groupHeightHistory,
      locked: false,
      gate: 'none',
    },
    groupHeightIdle: !values.groupAutoExpand,
  }
}