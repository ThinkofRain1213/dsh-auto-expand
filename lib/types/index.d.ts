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
import type { Context, Volatile } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import { type GroupHeightMode } from './client/group-height.ts';
import { DEFAULT_GROUP_COLLAPSE_CONDITION, DEFAULT_GROUP_COLLAPSE_TIMING, DEFAULT_GROUP_MANUAL_ROW_POLICY, type GroupCollapseCondition, type GroupCollapseTiming, type GroupManualRowPolicy } from './shared/group-collapse.ts';
/** 浏览器读取本插件设置时使用的命名空间（= 本 Loader entry id）。 */
export declare const AUTO_EXPAND_NAMESPACE = "auto-expand";
/** 设置字段名。 */
export declare const GROUP_AUTO_EXPAND_FIELD = "groupAutoExpand";
export declare const GROUP_COLLAPSE_TIMING_FIELD = "groupCollapseTiming";
export declare const GROUP_COLLAPSE_CONDITION_FIELD = "groupCollapseCondition";
export declare const GROUP_MANUAL_ROW_POLICY_FIELD = "groupManualRowPolicy";
export declare const REASONING_AUTO_EXPAND_FIELD = "reasoningAutoExpand";
export declare const TOOL_AUTO_EXPAND_FIELD = "toolAutoExpand";
export declare const REASONING_COLLAPSE_TIMING_FIELD = "reasoningCollapseTiming";
export declare const TOOL_COLLAPSE_TIMING_FIELD = "toolCollapseTiming";
export declare const INSPECT_BUTTON_HIDE_SCOPE_FIELD = "inspectButtonHideScope";
export declare const COMMAND_AUTO_EXPAND_FIELD = "commandAutoExpand";
export declare const COMMAND_COLLAPSE_TIMING_FIELD = "commandCollapseTiming";
export declare const CONTEXT_AUTO_EXPAND_FIELD = "contextAutoExpand";
export declare const CONTEXT_COLLAPSE_TIMING_FIELD = "contextCollapseTiming";
export declare const TURN_NOTICE_AUTO_EXPAND_FIELD = "turnNoticeAutoExpand";
/** 现有三类开关的默认值：默认全开（插件的核心价值）。 */
export declare const DEFAULT_GROUP_AUTO_EXPAND = true;
export declare const DEFAULT_REASONING_AUTO_EXPAND = true;
export declare const DEFAULT_TOOL_AUTO_EXPAND = true;
/** 命令结果与当前轮提示默认展开；上下文与提示词默认收起，避免大段注入刷屏。 */
export declare const DEFAULT_COMMAND_AUTO_EXPAND = true;
export declare const DEFAULT_CONTEXT_AUTO_EXPAND = false;
export declare const DEFAULT_TURN_NOTICE_AUTO_EXPAND = true;
/**
 * 三维收起的默认值：`group + always + collapse`。
 *
 * 定义在 `shared/group-collapse.ts`（Host 与浏览器 bundle 共用同一份）；
 * 这里 re-export，使 Host 侧默认值与字段常量一样可被引用，同时不产生第二份
 * 字面量。
 */
export { DEFAULT_GROUP_COLLAPSE_CONDITION, DEFAULT_GROUP_COLLAPSE_TIMING, DEFAULT_GROUP_MANUAL_ROW_POLICY, };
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
export declare const COLLAPSE_TIMINGS: readonly ["self", "next-call", "next-node", "group"];
/** 收起时机。 */
export type CollapseTiming = typeof COLLAPSE_TIMINGS[number];
/** 思考的收起时机（与工具同一取值集合）。 */
export type ReasoningCollapseTiming = CollapseTiming;
/** 工具的收起时机（与思考同一取值集合）。 */
export type ToolCollapseTiming = CollapseTiming;
/** 命令结果与上下文行的收起时机（与思考/工具共用四档）。 */
export type CommandCollapseTiming = CollapseTiming;
export type ContextCollapseTiming = CollapseTiming;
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
export declare const DEFAULT_REASONING_COLLAPSE_TIMING: ReasoningCollapseTiming;
export declare const DEFAULT_TOOL_COLLAPSE_TIMING: ToolCollapseTiming;
export declare const DEFAULT_COMMAND_COLLAPSE_TIMING: CommandCollapseTiming;
export declare const DEFAULT_CONTEXT_COLLAPSE_TIMING: ContextCollapseTiming;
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
export declare const INSPECT_BUTTON_HIDE_SCOPES: readonly ["off", "current", "all"];
/** 查看按钮的隐藏范围。 */
export type InspectButtonHideScope = typeof INSPECT_BUTTON_HIDE_SCOPES[number];
/**
 * 隐藏范围的默认值：`'all'`（全部隐藏），2026-11-21 按用户当前配置指定。
 */
export declare const DEFAULT_INSPECT_BUTTON_HIDE_SCOPE: InspectButtonHideScope;
/** 操作组自定义高度的字段名（与浏览器半边 `group-height.ts` 同源）。 */
export declare const GROUP_HEIGHT_MODE_FIELD = "groupHeightMode";
export declare const GROUP_HEIGHT_UNLIMITED_FIELD = "groupHeightUnlimited";
export declare const GROUP_HEIGHT_PERCENT_FIELD = "groupHeightPercent";
/** 旧版应用范围布尔，仅为读取旧配置而保留。 */
export declare const GROUP_HEIGHT_HISTORY_FIELD = "groupHeightHistory";
/** 高度百分比的默认值：100 = 官方原公式，逐像素相同。 */
export declare const DEFAULT_GROUP_HEIGHT_PERCENT = 100;
/** 本插件的持久化设置。 */
export interface AutoExpandSettings {
    /** 当前运行的 process group body 是否自动展开。 */
    groupAutoExpand: boolean;
    /** 操作组自动收起的时机（组结束 / 整轮结束 / 不自动收起）。 */
    groupCollapseTiming: GroupCollapseTiming;
    /** 操作组自动收起的条件（总是允许 / 仅在没有手动展开行时）。 */
    groupCollapseCondition: GroupCollapseCondition;
    /** 实际收起时对本组手动展开行的处理（一并收起 / 保留展开状态）。 */
    groupManualRowPolicy: GroupManualRowPolicy;
    /** 流式中的思考块是否自动展开。 */
    reasoningAutoExpand: boolean;
    /** 当前运行的 process group 内的工具行是否自动展开。 */
    toolAutoExpand: boolean;
    /** 思考行的收起时机（与工具同一取值集合）。 */
    reasoningCollapseTiming: ReasoningCollapseTiming;
    /** 工具行的收起时机（与思考同一取值集合）。 */
    toolCollapseTiming: ToolCollapseTiming;
    /** 工具行「查看」按钮的隐藏范围。 */
    inspectButtonHideScope: InspectButtonHideScope;
    /** 操作组内命令结果行是否自动展开。 */
    commandAutoExpand: boolean;
    /** 命令结果行的收起时机（与思考/工具同一取值集合）。 */
    commandCollapseTiming: CommandCollapseTiming;
    /** 操作组内上下文注入、系统提示词等行是否自动展开（默认关闭）。 */
    contextAutoExpand: boolean;
    /** 上下文与提示行的收起时机（与思考/工具同一取值集合）。 */
    contextCollapseTiming: ContextCollapseTiming;
    /** 当前活跃轮的唤醒与模型重试提示是否自动展开（无时机下拉）。 */
    turnNoticeAutoExpand: boolean;
    /** 自定义高度的应用范围；旧存档缺少此字段。 */
    groupHeightMode: GroupHeightMode | undefined;
    /** 操作组是否**不限制**高度。 */
    groupHeightUnlimited: boolean;
    /** 高度百分比；100 = 官方默认，**逐像素相同**。 */
    groupHeightPercent: number;
    /** 旧版应用范围布尔，仅作 Client 迁移来源。 */
    groupHeightHistory: boolean | undefined;
}
/** 运行时设置投影到浏览器。 */
export interface Config {
    groupAutoExpand: Volatile<boolean>;
    groupCollapseTiming: Volatile<GroupCollapseTiming>;
    groupCollapseCondition: Volatile<GroupCollapseCondition>;
    groupManualRowPolicy: Volatile<GroupManualRowPolicy>;
    reasoningAutoExpand: Volatile<boolean>;
    toolAutoExpand: Volatile<boolean>;
    reasoningCollapseTiming: Volatile<ReasoningCollapseTiming>;
    toolCollapseTiming: Volatile<ToolCollapseTiming>;
    inspectButtonHideScope: Volatile<InspectButtonHideScope>;
    commandAutoExpand: Volatile<boolean>;
    commandCollapseTiming: Volatile<CommandCollapseTiming>;
    contextAutoExpand: Volatile<boolean>;
    contextCollapseTiming: Volatile<ContextCollapseTiming>;
    turnNoticeAutoExpand: Volatile<boolean>;
    groupHeightMode: Volatile<GroupHeightMode | undefined>;
    groupHeightUnlimited: Volatile<boolean>;
    groupHeightPercent: Volatile<number>;
    groupHeightHistory: Volatile<boolean | undefined>;
}
/**
 * 设置 schema。
 *
 * 普通字段的 `.default(...)` 在 parse 时生效，因此旧存档（缺字段）会读出默认值。
 * `groupHeightMode` / 旧 `groupHeightHistory` 是例外：两者都保留 `undefined`，
 * Client 才能区分“从未设置”与显式旧 true/false，并正确应用新默认值。
 */
export declare const Config: z<Schemastery.ObjectS<NoInfer<{
    groupAutoExpand: z<boolean, boolean, "volatile-defined">;
    groupCollapseTiming: z<"group" | "turn" | "never", "group" | "turn" | "never", "volatile-defined">;
    groupCollapseCondition: z<"always" | "no-manual-rows", "always" | "no-manual-rows", "volatile-defined">;
    groupManualRowPolicy: z<"collapse" | "preserve", "collapse" | "preserve", "volatile-defined">;
    reasoningAutoExpand: z<boolean, boolean, "volatile-defined">;
    toolAutoExpand: z<boolean, boolean, "volatile-defined">;
    reasoningCollapseTiming: z<"group" | "self" | "next-call" | "next-node", "group" | "self" | "next-call" | "next-node", "volatile-defined">;
    toolCollapseTiming: z<"group" | "self" | "next-call" | "next-node", "group" | "self" | "next-call" | "next-node", "volatile-defined">;
    inspectButtonHideScope: z<"off" | "all" | "current", "off" | "all" | "current", "volatile-defined">;
    commandAutoExpand: z<boolean, boolean, "volatile-defined">;
    commandCollapseTiming: z<"group" | "self" | "next-call" | "next-node", "group" | "self" | "next-call" | "next-node", "volatile-defined">;
    contextAutoExpand: z<boolean, boolean, "volatile-defined">;
    contextCollapseTiming: z<"group" | "self" | "next-call" | "next-node", "group" | "self" | "next-call" | "next-node", "volatile-defined">;
    turnNoticeAutoExpand: z<boolean, boolean, "volatile-defined">;
    groupHeightMode: z<"off" | "auto-expand" | "all", "off" | "auto-expand" | "all", "volatile">;
    groupHeightUnlimited: z<boolean, boolean, "volatile-defined">;
    groupHeightPercent: z<number, number, "volatile-defined">;
    groupHeightHistory: z<boolean, boolean, "volatile">;
}>>, Schemastery.ObjectT<NoInfer<{
    groupAutoExpand: z<boolean, boolean, "volatile-defined">;
    groupCollapseTiming: z<"group" | "turn" | "never", "group" | "turn" | "never", "volatile-defined">;
    groupCollapseCondition: z<"always" | "no-manual-rows", "always" | "no-manual-rows", "volatile-defined">;
    groupManualRowPolicy: z<"collapse" | "preserve", "collapse" | "preserve", "volatile-defined">;
    reasoningAutoExpand: z<boolean, boolean, "volatile-defined">;
    toolAutoExpand: z<boolean, boolean, "volatile-defined">;
    reasoningCollapseTiming: z<"group" | "self" | "next-call" | "next-node", "group" | "self" | "next-call" | "next-node", "volatile-defined">;
    toolCollapseTiming: z<"group" | "self" | "next-call" | "next-node", "group" | "self" | "next-call" | "next-node", "volatile-defined">;
    inspectButtonHideScope: z<"off" | "all" | "current", "off" | "all" | "current", "volatile-defined">;
    commandAutoExpand: z<boolean, boolean, "volatile-defined">;
    commandCollapseTiming: z<"group" | "self" | "next-call" | "next-node", "group" | "self" | "next-call" | "next-node", "volatile-defined">;
    contextAutoExpand: z<boolean, boolean, "volatile-defined">;
    contextCollapseTiming: z<"group" | "self" | "next-call" | "next-node", "group" | "self" | "next-call" | "next-node", "volatile-defined">;
    turnNoticeAutoExpand: z<boolean, boolean, "volatile-defined">;
    groupHeightMode: z<"off" | "auto-expand" | "all", "off" | "auto-expand" | "all", "volatile">;
    groupHeightUnlimited: z<boolean, boolean, "volatile-defined">;
    groupHeightPercent: z<number, number, "volatile-defined">;
    groupHeightHistory: z<boolean, boolean, "volatile">;
}>>, "plain">;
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
export declare function apply(ctx: Context): void;
