/**
 * 操作组三维自动收起的共享判据。
 *
 * 本模块是 **Host 与 Client 两个 bundle 的单一数据源**：取值列表、类型与默认值
 * 都在这里定义，`src/index.ts` 与 `src/client/settings.ts` 各自 import，不再复写。
 * 两份 bundle 没有类型系统能把字面量串起来，`contract-consistency` 测试守住
 * 「取值列表只在共享模块里出现一次」。
 *
 * 本模块必须保持**零依赖**（不 import React、不 import Host 服务）：它同时被
 * 浏览器 bundle 与 Node bundle 打包。
 *
 * 语义（设计文档 §8.2）：
 *
 *  - `due`：时机为 `'group'` 取组结束信号，`'turn'` 取整轮结束信号，
 *    `'never'` 恒假；
 *  - `conditionAllows`：`'always'` 恒真，`'no-manual-rows'` 仅当本组没有
 *    手动展开行（`open && !following`）时为真；
 *  - `shouldCollapse = groupAutoExpand && due && conditionAllows`；
 *  - `resetRows`：只有**实际收起**且策略为 `'collapse'` 时才清行 override。
 *
 * 只有 `shouldCollapse` 为真才执行组级收起、组 reset 与焦点交接。
 */

/** 操作组收起时机，**顺序 = 下拉展示顺序**。 */
export const GROUP_COLLAPSE_TIMINGS = ['group', 'turn', 'never'] as const

/** 操作组收起时机。 */
export type GroupCollapseTiming = typeof GROUP_COLLAPSE_TIMINGS[number]

/** 操作组收起条件，**顺序 = 下拉展示顺序**。 */
export const GROUP_COLLAPSE_CONDITIONS = ['always', 'no-manual-rows'] as const

/** 操作组收起条件。 */
export type GroupCollapseCondition = typeof GROUP_COLLAPSE_CONDITIONS[number]

/** 实际收起时对手动展开行的处理，**顺序 = 下拉展示顺序**。 */
export const GROUP_MANUAL_ROW_POLICIES = ['collapse', 'preserve'] as const

/** 实际收起时对手动展开行的处理。 */
export type GroupManualRowPolicy = typeof GROUP_MANUAL_ROW_POLICIES[number]

/**
 * 三个默认值：`group + always + collapse`。
 *
 * 旧存档缺字段时由 Host schema 的 `.default(...)` 读出这三个值，无需迁移。
 */
export const DEFAULT_GROUP_COLLAPSE_TIMING: GroupCollapseTiming = 'group'
export const DEFAULT_GROUP_COLLAPSE_CONDITION: GroupCollapseCondition = 'always'
export const DEFAULT_GROUP_MANUAL_ROW_POLICY: GroupManualRowPolicy = 'collapse'

/**
 * 判据输入（每个操作组分别计算）。
 *
 * `groupClosed` 来自 `group.data.closed === true`；`turnClosed` 来自官方
 * `presentation.turnClosed === true`；`manualOpenCount` 是本组当前
 * `open === true && following === false` 的行数。
 */
export interface GroupCollapseInput {
  readonly timing: GroupCollapseTiming
  readonly condition: GroupCollapseCondition
  readonly manualRowPolicy: GroupManualRowPolicy
  readonly groupAutoExpand: boolean
  readonly groupClosed: boolean
  readonly turnClosed: boolean
  readonly manualOpenCount: number
}

/** 判据输出；四个字段各自可断言，控制器与测试都直接消费。 */
export interface GroupCollapseDecision {
  /** 收起时机是否已到达。 */
  readonly due: boolean
  /** 手动行条件是否允许收起。 */
  readonly conditionAllows: boolean
  /** 是否应执行组级自动收起。 */
  readonly shouldCollapse: boolean
  /** 是否应递增行 reset（清除手动行 override）。 */
  readonly resetRows: boolean
}

/**
 * 按三维设置计算一个操作组的收起判定。
 * @param input - 该组的时机、条件、策略与当前状态信号。
 * @returns 组级收起判定。
 */
export function decideGroupCollapse(input: GroupCollapseInput): GroupCollapseDecision {
  const due = input.timing === 'group'
    ? input.groupClosed
    : input.timing === 'turn'
      ? input.turnClosed
      : false
  const conditionAllows = input.condition === 'always'
    ? true
    : input.manualOpenCount === 0
  const shouldCollapse = input.groupAutoExpand && due && conditionAllows
  return {
    due,
    conditionAllows,
    shouldCollapse,
    // 'no-manual-rows' 下实际收起时必然没有手动行；策略此时被设置页锁死，
    // 这里仍按公式计算，不发明额外语义。
    resetRows: shouldCollapse && input.manualRowPolicy === 'collapse',
  }
}
