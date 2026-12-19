/**
 * Host 半边：本插件的持久化设置。
 *
 * 本插件的行为全部发生在浏览器渲染层，唯一的 Host 职责是**保存设置**：
 * 三个自动展开开关，以及思考 / 工具各自的收起时机。它们跨重启保留，并被
 * 浏览器通过 `configForms` 读到。
 *
 * 机制说明（与 `ui-chat` 同构）：
 *  - 导出的 `Config` 是本 Loader entry 的设置 schema，Host 据此建立一个
 *    以 entry id 为命名空间的设置段落；
 *  - `settings.configure({ auto: false })` 只是**关闭自动生成的设置页**
 *    （我们有自己的卡片），不影响 schema 本身；
 *  - 浏览器端用 `ctx.configForms.get(entryId)` 读写这个命名空间。
 *
 * 不导出 `Config` 的话，`configForms.get()` 会拿到空 schema，写操作被拒。
 */
import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import {
  GROUP_HEIGHT_MODES, type GroupHeightMode,
} from './client/group-height.ts'
import {
  DEFAULT_GROUP_COLLAPSE_CONDITION, DEFAULT_GROUP_COLLAPSE_TIMING,
  DEFAULT_GROUP_MANUAL_ROW_POLICY, GROUP_COLLAPSE_CONDITIONS, GROUP_COLLAPSE_TIMINGS,
  GROUP_MANUAL_ROW_POLICIES,
  type GroupCollapseCondition, type GroupCollapseTiming, type GroupManualRowPolicy,
} from './shared/group-collapse.ts'

/** 浏览器读取本插件设置时使用的命名空间（= 本 Loader entry id）。 */
export const AUTO_EXPAND_NAMESPACE = 'auto-expand'

/** 设置字段名。 */
export const GROUP_AUTO_EXPAND_FIELD = 'groupAutoExpand'
// 三维收起字段（操作组 body 的时机 / 条件 / 手动行策略）。
//
// 字段名在这里**再声明一次字面量**，而不是从 `shared/group-collapse.ts` re-export：
// `contract-consistency` 的字段清单靠正则匹配 `XXX_FIELD = '...'`，`re-export`
// 不带字面量会让这三个字段绕过「Host / Client 逐字一致」的检查。
export const GROUP_COLLAPSE_TIMING_FIELD = 'groupCollapseTiming'
export const GROUP_COLLAPSE_CONDITION_FIELD = 'groupCollapseCondition'
export const GROUP_MANUAL_ROW_POLICY_FIELD = 'groupManualRowPolicy'
export const REASONING_AUTO_EXPAND_FIELD = 'reasoningAutoExpand'
export const TOOL_AUTO_EXPAND_FIELD = 'toolAutoExpand'
export const REASONING_COLLAPSE_TIMING_FIELD = 'reasoningCollapseTiming'
export const TOOL_COLLAPSE_TIMING_FIELD = 'toolCollapseTiming'
export const INSPECT_BUTTON_HIDE_SCOPE_FIELD = 'inspectButtonHideScope'
export const COMMAND_AUTO_EXPAND_FIELD = 'commandAutoExpand'
export const COMMAND_COLLAPSE_TIMING_FIELD = 'commandCollapseTiming'
export const CONTEXT_AUTO_EXPAND_FIELD = 'contextAutoExpand'
export const CONTEXT_COLLAPSE_TIMING_FIELD = 'contextCollapseTiming'
export const TURN_NOTICE_AUTO_EXPAND_FIELD = 'turnNoticeAutoExpand'

/** 现有三类开关的默认值：默认全开（插件的核心价值）。 */
export const DEFAULT_GROUP_AUTO_EXPAND = true
export const DEFAULT_REASONING_AUTO_EXPAND = true
export const DEFAULT_TOOL_AUTO_EXPAND = true
/** 命令结果与当前轮提示默认展开；上下文与提示词默认收起，避免大段注入刷屏。 */
export const DEFAULT_COMMAND_AUTO_EXPAND = true
export const DEFAULT_CONTEXT_AUTO_EXPAND = false
export const DEFAULT_TURN_NOTICE_AUTO_EXPAND = true

/**
 * 三维收起的默认值：`group + always + collapse`。
 *
 * 定义在 `shared/group-collapse.ts`（Host 与浏览器 bundle 共用同一份）；
 * 这里 re-export，使 Host 侧默认值与字段常量一样可被引用，同时不产生第二份
 * 字面量。
 */
export {
  DEFAULT_GROUP_COLLAPSE_CONDITION,
  DEFAULT_GROUP_COLLAPSE_TIMING,
  DEFAULT_GROUP_MANUAL_ROW_POLICY,
}

/**
 * 收起时机的全部取值，**顺序 = 收起由早到晚**（与下拉展示顺序一致）。
 *
 * 思考与工具**共用这一份**：两者都由操作组提供同样的两个坐标（`step` 批次 /
 * `anchorSeq` 操作），四个时机对两方都真实成立。此前曾给思考裁掉
 * `'next-call'`，那是人为制造的不对称，已废弃（2026-10-23）。
 *
 * 与浏览器半边的 `src/client/collapse-timing.ts` 必须逐字一致——两份常量分属
 * 两个 bundle，没有类型系统能把它们串起来（`contract-consistency` 测试会守住）。
 */
export const COLLAPSE_TIMINGS = ['self', 'next-call', 'next-node', 'group'] as const

/** 收起时机。 */
export type CollapseTiming = typeof COLLAPSE_TIMINGS[number]

/** 思考的收起时机（与工具同一取值集合）。 */
export type ReasoningCollapseTiming = CollapseTiming

/** 工具的收起时机（与思考同一取值集合）。 */
export type ToolCollapseTiming = CollapseTiming

/** 命令结果与上下文行的收起时机（与思考/工具共用四档）。 */
export type CommandCollapseTiming = CollapseTiming
export type ContextCollapseTiming = CollapseTiming

/**
 * 默认时机：思考与工具**都默认「下一条操作出现时」**（`'next-call'`，
 * 2026-11-21 按用户当前配置指定）。
 *
 * 语义：该行保持可见，直到组内出现下一条已开始的操作才收起；
 * 同一批并行操作中只保留最新一条。
 *
 * ⚠️ 这两个默认值**不等于 P8 之前的旧行为**（旧行为是思考 `'self'`、工具
 * `'group'`）。改默认值会让已安装用户的行为发生变化，因此必须是用户的明确决定。
 */
export const DEFAULT_REASONING_COLLAPSE_TIMING: ReasoningCollapseTiming = 'next-call'
export const DEFAULT_TOOL_COLLAPSE_TIMING: ToolCollapseTiming = 'next-call'
export const DEFAULT_COMMAND_COLLAPSE_TIMING: CommandCollapseTiming = 'next-call'
export const DEFAULT_CONTEXT_COLLAPSE_TIMING: ContextCollapseTiming = 'next-call'

/**
 * 「查看」按钮的隐藏范围取值，**顺序 = 下拉展示顺序 = 从松到紧**。
 *
 * - `'off'`：不隐藏，逐字等价于未安装本插件；
 * - `'current'`：仅当前轮隐藏，历史操作组保持官方行为；
 * - `'all'`：全部轮次隐藏（**默认**）。
 *
 * 与浏览器半边的 `src/client/inspect-button-scope.ts` 必须逐字一致
 * （`contract-consistency` 测试会守住）。
 */
export const INSPECT_BUTTON_HIDE_SCOPES = ['off', 'current', 'all'] as const

/** 查看按钮的隐藏范围。 */
export type InspectButtonHideScope = typeof INSPECT_BUTTON_HIDE_SCOPES[number]

/**
 * 隐藏范围的默认值：`'all'`（全部隐藏），2026-11-21 按用户当前配置指定。
 */
export const DEFAULT_INSPECT_BUTTON_HIDE_SCOPE: InspectButtonHideScope = 'all'

/** 操作组自定义高度的字段名（与浏览器半边 `group-height.ts` 同源）。 */
export const GROUP_HEIGHT_MODE_FIELD = 'groupHeightMode'
export const GROUP_HEIGHT_UNLIMITED_FIELD = 'groupHeightUnlimited'
export const GROUP_HEIGHT_PERCENT_FIELD = 'groupHeightPercent'
/** 旧版应用范围布尔，仅为读取旧配置而保留。 */
export const GROUP_HEIGHT_HISTORY_FIELD = 'groupHeightHistory'

/** 高度百分比的默认值：100 = 官方原公式，逐像素相同。 */
export const DEFAULT_GROUP_HEIGHT_PERCENT = 100

/** 本插件的持久化设置。 */
export interface AutoExpandSettings {
  /** 当前运行的 process group body 是否自动展开。 */
  groupAutoExpand: boolean
  /** 操作组自动收起的时机（组结束 / 整轮结束 / 不自动收起）。 */
  groupCollapseTiming: GroupCollapseTiming
  /** 操作组自动收起的条件（总是允许 / 仅在没有手动展开行时）。 */
  groupCollapseCondition: GroupCollapseCondition
  /** 实际收起时对本组手动展开行的处理（一并收起 / 保留展开状态）。 */
  groupManualRowPolicy: GroupManualRowPolicy
  /** 流式中的思考块是否自动展开。 */
  reasoningAutoExpand: boolean
  /** 当前运行的 process group 内的工具行是否自动展开。 */
  toolAutoExpand: boolean
  /** 思考行的收起时机（与工具同一取值集合）。 */
  reasoningCollapseTiming: ReasoningCollapseTiming
  /** 工具行的收起时机（与思考同一取值集合）。 */
  toolCollapseTiming: ToolCollapseTiming
  /** 工具行「查看」按钮的隐藏范围。 */
  inspectButtonHideScope: InspectButtonHideScope
  /** 操作组内命令结果行是否自动展开。 */
  commandAutoExpand: boolean
  /** 命令结果行的收起时机（与思考/工具同一取值集合）。 */
  commandCollapseTiming: CommandCollapseTiming
  /** 操作组内上下文注入、系统提示词等行是否自动展开（默认关闭）。 */
  contextAutoExpand: boolean
  /** 上下文与提示行的收起时机（与思考/工具同一取值集合）。 */
  contextCollapseTiming: ContextCollapseTiming
  /** 当前活跃轮的唤醒与模型重试提示是否自动展开（无时机下拉）。 */
  turnNoticeAutoExpand: boolean
  /** 自定义高度的应用范围；旧存档缺少此字段。 */
  groupHeightMode: GroupHeightMode | undefined
  /** 操作组是否**不限制**高度。 */
  groupHeightUnlimited: boolean
  /** 高度百分比；100 = 官方默认，**逐像素相同**。 */
  groupHeightPercent: number
  /** 旧版应用范围布尔，仅作 Client 迁移来源。 */
  groupHeightHistory: boolean | undefined
}

/** 运行时设置投影到浏览器。 */
export interface Config {
  groupAutoExpand: Volatile<boolean>
  groupCollapseTiming: Volatile<GroupCollapseTiming>
  groupCollapseCondition: Volatile<GroupCollapseCondition>
  groupManualRowPolicy: Volatile<GroupManualRowPolicy>
  reasoningAutoExpand: Volatile<boolean>
  toolAutoExpand: Volatile<boolean>
  reasoningCollapseTiming: Volatile<ReasoningCollapseTiming>
  toolCollapseTiming: Volatile<ToolCollapseTiming>
  inspectButtonHideScope: Volatile<InspectButtonHideScope>
  commandAutoExpand: Volatile<boolean>
  commandCollapseTiming: Volatile<CommandCollapseTiming>
  contextAutoExpand: Volatile<boolean>
  contextCollapseTiming: Volatile<ContextCollapseTiming>
  turnNoticeAutoExpand: Volatile<boolean>
  groupHeightMode: Volatile<GroupHeightMode | undefined>
  groupHeightUnlimited: Volatile<boolean>
  groupHeightPercent: Volatile<number>
  groupHeightHistory: Volatile<boolean | undefined>
}

/**
 * 设置 schema。
 *
 * 普通字段的 `.default(...)` 在 parse 时生效，因此旧存档（缺字段）会读出默认值。
 * `groupHeightMode` / 旧 `groupHeightHistory` 是例外：两者都保留 `undefined`，
 * Client 才能区分“从未设置”与显式旧 true/false，并正确应用新默认值。
 */
export const Config = z.object({
  [GROUP_AUTO_EXPAND_FIELD]: z.boolean().default(DEFAULT_GROUP_AUTO_EXPAND).volatile(),
  // 三维收起：旧存档缺字段时由 `.default(...)` 读出 `group + always + collapse`。
  // 取值列表来自共享模块，Host 不复制第二份枚举。
  [GROUP_COLLAPSE_TIMING_FIELD]: z.union([...GROUP_COLLAPSE_TIMINGS])
    .default(DEFAULT_GROUP_COLLAPSE_TIMING).volatile(),
  [GROUP_COLLAPSE_CONDITION_FIELD]: z.union([...GROUP_COLLAPSE_CONDITIONS])
    .default(DEFAULT_GROUP_COLLAPSE_CONDITION).volatile(),
  [GROUP_MANUAL_ROW_POLICY_FIELD]: z.union([...GROUP_MANUAL_ROW_POLICIES])
    .default(DEFAULT_GROUP_MANUAL_ROW_POLICY).volatile(),
  [REASONING_AUTO_EXPAND_FIELD]: z.boolean().default(DEFAULT_REASONING_AUTO_EXPAND).volatile(),
  [TOOL_AUTO_EXPAND_FIELD]: z.boolean().default(DEFAULT_TOOL_AUTO_EXPAND).volatile(),
  // enum 写法照官方 `ui-chat/src/chat-settings.ts:75`。
  // 两个字段**共用同一取值集合**（思考与工具的真实坐标相同）。
  [REASONING_COLLAPSE_TIMING_FIELD]: z.union([...COLLAPSE_TIMINGS])
    .default(DEFAULT_REASONING_COLLAPSE_TIMING).volatile(),
  [TOOL_COLLAPSE_TIMING_FIELD]: z.union([...COLLAPSE_TIMINGS])
    .default(DEFAULT_TOOL_COLLAPSE_TIMING).volatile(),
  [INSPECT_BUTTON_HIDE_SCOPE_FIELD]: z.union([...INSPECT_BUTTON_HIDE_SCOPES])
    .default(DEFAULT_INSPECT_BUTTON_HIDE_SCOPE).volatile(),
  [COMMAND_AUTO_EXPAND_FIELD]: z.boolean().default(DEFAULT_COMMAND_AUTO_EXPAND).volatile(),
  [COMMAND_COLLAPSE_TIMING_FIELD]: z.union([...COLLAPSE_TIMINGS])
    .default(DEFAULT_COMMAND_COLLAPSE_TIMING).volatile(),
  [CONTEXT_AUTO_EXPAND_FIELD]: z.boolean().default(DEFAULT_CONTEXT_AUTO_EXPAND).volatile(),
  [CONTEXT_COLLAPSE_TIMING_FIELD]: z.union([...COLLAPSE_TIMINGS])
    .default(DEFAULT_CONTEXT_COLLAPSE_TIMING).volatile(),
  [TURN_NOTICE_AUTO_EXPAND_FIELD]: z.boolean().default(DEFAULT_TURN_NOTICE_AUTO_EXPAND).volatile(),
  // 不得加 `.default()`：缺省 `undefined` 是旧 `groupHeightHistory` 迁移的判别条件。
  [GROUP_HEIGHT_MODE_FIELD]: z.union([...GROUP_HEIGHT_MODES]).volatile(),
  [GROUP_HEIGHT_UNLIMITED_FIELD]: z.boolean().default(false).volatile(),
  // 百分比接受**小数**（`2.5` → `min(10px, 1.25vh)`，是合法 CSS）。
  //
  // ## 为什么这里**故意不校验**（曾经的 `z.transform` 已撤销）
  //
  // 这里一度用 `z.transform` + `z.ValidationError` 拒绝 `NaN` / `±Infinity` /
  // `1e308` / 负数。**那是一次回归**：schema 由 Loader 在**激活期**解析用户
  // **已经存着**的设置文档，而旧版本（`z.number().min(0)`）本来就把 `NaN` /
  // `+Infinity` / `1e308` / `MAX_VALUE` 写了进去 —— 它们正是最需要修复的那批。
  // 解析抛错 → Host 半边激活失败 → `apply` 不运行 → `configForms` 接管不上
  // → 设置页空着，用户**连改成 100 的入口都没有**。
  //
  // `.min(0)` 同样不能恢复：它拒绝 `-1` / `-Infinity`，而那两类值也可能被
  // 其它写入方（手改 JSON、别的插件）留在文档里，同样会阻断激活。
  //
  // 现在的分工（三处消费同一份判据，见 `shared/group-height-validation.ts`）：
  //
  //  1. **Host schema 宽容解析**：只做类型与默认值，绝不在激活期抛错；
  //  2. **写入边界**：`setAutoExpandSetting`（`src/client/settings.ts`）在
  //     **乐观投影之前**用共享判据拒绝新的非法高度值；
  //  3. **渲染层兜底**：`groupHeight()` 对存量非法值不生成任何内联样式，
  //     官方 CSS 原样生效 —— 界面照常可用、可编辑。
  //
  // ## 已知代价（接受）
  //
  // 绕过客户端直接写 Host 文档（另一个插件、改 JSON）仍能存进非法值。
  // 后果只是「该字段不生效」：不会生成无效 CSS，也不会让插件无法加载。
  // 激活可用性优先于「Host 必须拒绝一切」的洁癖 —— 拒绝不了的价值，
  // 远小于把用户锁在设置页外面的代价。
  [GROUP_HEIGHT_PERCENT_FIELD]: z.number().default(DEFAULT_GROUP_HEIGHT_PERCENT).volatile(),
  // 旧字段不设默认值：缺省 `undefined` 是 Client 区分“从未设置”和显式旧选择的条件。
  [GROUP_HEIGHT_HISTORY_FIELD]: z.boolean().volatile(),
})

/**
 * Host 半边用到的 context 形状。
 *
 * cordis 的 `Context` 是动态代理：`inject`/`effect`/`fiber`/`settings` 由反射层
 * 在运行时提供，不在静态类型上（见 `cordis/lib/types/context.d.ts`），因此这里
 * 显式声明。官方插件在各自主机入口里用的是同样的处理。
 */
interface AutoExpandHostContext {
  /** 可选依赖注入：`settings` 就绪后才执行回调。 */
  inject(deps: readonly string[], callback: (scope: AutoExpandHostContext) => void): unknown
  /** 注册由本 fiber 拥有的副作用。 */
  effect(callback: () => () => void, label?: string): () => void
  /** 本插件的 fiber，作为设置页策略的归属。 */
  fiber: unknown
  /** 官方设置服务（只用 `configure`）。 */
  settings: {
    /**
     * 注册本插件的设置页策略。
     * @param presentation - `auto: false` 表示不生成自动设置页。
     * @param owner - 策略归属的 fiber。
     * @returns 注销函数。
     */
    configure(presentation: { auto?: boolean }, owner?: unknown): () => void
  }
}

/**
 * 挂载 Host 半边。
 *
 * 只做一件事：注册一条页面策略，声明本插件的设置**不使用**自动生成的设置页
 * ——因为它有自己的卡片（浏览器的 `plugins.bundle.config` 槽位）。
 *
 * 用 `ctx.inject(['settings'], ...)` 而不是 `ctx.get('settings')` 判空：
 * 后者在 `apply` 那一刻读取，`settings` 晚到就永久错过，结果是插件详情页
 * 同时出现官方自动设置页和本插件的卡片。`inject` 没有这个竞态。
 * @param ctx - 插件 context。
 */
export function apply(ctx: Context): void {
  const host = ctx as unknown as AutoExpandHostContext
  host.inject(['settings'], (scope) => {
    scope.effect(
      () => scope.settings.configure({ auto: false }, host.fiber),
      'dsh-auto-expand: 设置页策略',
    )
  })
}
