import { type SnapshotStore } from '@deepseek-ai/dsh-client-store';
import type { CollapseTiming } from './collapse-timing.ts';
import { type InspectButtonHideScope } from './inspect-button-scope.ts';
import { type GroupHeightMode } from './group-height.ts';
import { type GroupCollapseCondition, type GroupCollapseTiming, type GroupManualRowPolicy } from '../shared/group-collapse.ts';
import type { AutoExpandClientContext, ConfigForm, LocaleService } from './contract/client-services.d.ts';
/** 本插件设置命名空间（= Host 半边在 `cordis.patch.yml` 里的 entry id）。 */
export declare const AUTO_EXPAND_NAMESPACE = "auto-expand";
/** 字段名（与 Host schema 一致）。 */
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
export declare const GROUP_HEIGHT_MODE_FIELD = "groupHeightMode";
export declare const GROUP_HEIGHT_UNLIMITED_FIELD = "groupHeightUnlimited";
export declare const GROUP_HEIGHT_PERCENT_FIELD = "groupHeightPercent";
/** 旧版应用范围布尔，仅作旧配置迁移来源。 */
export declare const GROUP_HEIGHT_HISTORY_FIELD = "groupHeightHistory";
/** 默认设置：思考/工具/命令/当前轮提示开启，上下文与提示关闭；行级时机均为「下一条操作出现时」；高度关闭；查看按钮全隐藏。 */
export declare const DEFAULT_SETTINGS: AutoExpandSettings;
/** 本插件设置的可观察快照。 */
export interface AutoExpandSettings {
    readonly groupAutoExpand: boolean;
    /** 操作组自动收起的时机（组结束 / 整轮结束 / 不自动收起）。 */
    readonly groupCollapseTiming: GroupCollapseTiming;
    /** 操作组自动收起的条件（总是允许 / 仅在没有手动展开行时）。 */
    readonly groupCollapseCondition: GroupCollapseCondition;
    /** 实际收起时对本组手动展开行的处理（一并收起 / 保留展开状态）。 */
    readonly groupManualRowPolicy: GroupManualRowPolicy;
    readonly reasoningAutoExpand: boolean;
    readonly toolAutoExpand: boolean;
    /** 思考的收起时机（与工具同一取值集合）。 */
    readonly reasoningCollapseTiming: CollapseTiming;
    /** 工具的收起时机（与思考同一取值集合）。 */
    readonly toolCollapseTiming: CollapseTiming;
    /** 工具行「查看」按钮的隐藏范围。 */
    readonly inspectButtonHideScope: InspectButtonHideScope;
    /** 命令结果是否自动展开（组内行，受操作组总开关门控）。 */
    readonly commandAutoExpand: boolean;
    /** 命令结果的收起时机（与思考/工具同一取值集合）。 */
    readonly commandCollapseTiming: CollapseTiming;
    /** 上下文与系统提示词是否自动展开（组内行，受操作组总开关门控；默认关闭）。 */
    readonly contextAutoExpand: boolean;
    /** 上下文与提示词的收起时机（与思考/工具同一取值集合）。 */
    readonly contextCollapseTiming: CollapseTiming;
    /** 当前活跃轮的唤醒与模型重试提示是否自动展开（历史轮保持折叠）。 */
    readonly turnNoticeAutoExpand: boolean;
    /** 自定义高度的应用范围。 */
    readonly groupHeightMode: GroupHeightMode;
    /** 操作组是否**不限制**高度。 */
    readonly groupHeightUnlimited: boolean;
    /** 高度百分比；100 = 官方默认，**逐像素相同**。 */
    readonly groupHeightPercent: number;
}
/** Host 设置文档的存量形状：除当前字段外还保留旧版布尔用于迁移读取。 */
export interface StoredAutoExpandSettings extends AutoExpandSettings {
    readonly groupHeightHistory?: boolean;
}
/**
 * `configForms.get()` 返回的表单契约。
 *
 * 直接复用契约文件里的**真实泛型** `ConfigForm<T>`，不再在本地复制一份
 * 结构（`ConfigFormLike` 曾经是第二份 `ConfigForm`，两处漂移时类型系统
 * 不会报错）。额外带上旧的 `groupHeightHistory` 只供迁移读取。
 */
export type ConfigFormLike = ConfigForm<StoredAutoExpandSettings>;
/**
 * 只注入 `locale` 的作用域。
 *
 * 故意不声明 `configForms`：卡片显示与写入接管互不依赖。
 *
 * 注意 `configForms` 作用域不在这里重复声明：它由
 * `AutoExpandClientContext.inject` 的泛型直接推导（`scope` 参数自动带上
 * `configForms` 成员），因此不需要 `as unknown as` 双重断言。
 */
export interface LocaleScope extends AutoExpandClientContext {
    readonly locale: LocaleService;
}
/**
 * 模块级设置源。
 *
 * 默认值起步；`attachSettingsForm()` 成功后跟随 Host 的真实值。
 */
export declare const settingsSource: SnapshotStore<AutoExpandSettings>;
/**
 * 订阅一个 `configForms` 表单，并在任一设置变化时更新 `settingsSource`。
 *
 * 只在**设置值真正变化**时替换快照，因此表单的 `status`/`revision`
 * 抖动不会引起下游重渲染。
 * @param form - 官方 configForms 表单，命名空间为本插件 entry id。
 * @returns 释放订阅的函数。
 */
export declare function attachSettingsForm(form: ConfigFormLike): () => void;
/**
 * 安装两个**互相独立**的可选注入。
 *
 * 为什么必须拆开：`configForms` 决定「写入权威是否存在」，`locale` 决定
 * 「设置卡片是否显示」。把它们绑在同一个 inject 里，任何一个晚到/缺失都会
 * 连带禁掉另一个：
 *
 *  - 只有 `locale` 晚到 → 写入接管被无谓推迟，用户这段时间的修改没有持久化；
 *  - 只有 `configForms` 缺失 → 卡片也不渲染，用户看不到「默认开启」的选项。
 *
 * 拆分后的降级契约（**缺服务不关闭插件**）：
 *
 *  - `configForms` 缺失 → 不接管表单（`setAutoExpandSetting` 返回 false，本地
 *    快照保持默认值），但插件默认开启的行为不变；
 *  - `locale` 缺失 → 不注册字典/卡片，但写入接管照常生效。
 *
 * 这里**不**使用 `ready=false`、缺服务禁用或超时后禁用：缺服务只降低可配置性，
 * 不改变默认行为。晚到窗口内默认值可能先生效，作为已知限制记录。
 *
 * @param ctx - 客户端 context。
 * @param registerCard - 注册设置卡片的回调（需要 `locale` 与 `slots` 就绪）。
 */
export declare function installOptionalSettings(ctx: AutoExpandClientContext, registerCard: (scope: LocaleScope) => void): void;
/**
 * 写入一个开关。
 *
 * 乐观：先更新本地快照，再写 Host。Host 明确拒绝时官方 `recover` 会通知
 * 对账；传输失败时官方**没有**对账者，因此本函数在写入未被接受后，从 form
 * 的当前权威快照再对账一次。
 *
 * 为什么不是「回滚 previous 快照」：previous 是整份旧快照，会把别的字段已经
 * 成功的写入一起抹掉；`syncFrom(form)` 读的是 form 的当前值，只让真正领先
 * Host 的字段回到 Host 真值。
 *
 * 为什么要 `writeSeq` 守卫：官方 queue 串行，一次传输失败的结算可能晚于
 * 更新的乐观投影；只有最新一次本地写入才有资格对账，过期失败必须放手，
 * 否则会用旧快照覆盖更新的写入。
 *
 * 为什么**同值写入不占序号**：`writeOptimistic` 对「与当前快照相同」的值直接
 * 返回 true（不写 Host）。若它照样递增 `writeSeq`，就会「取代」更早一次
 * 尚未结算的失败——那次失败的 `seq` 落后，失去对账资格，本地快照永远停在
 * 乐观值上，而 Host 从未接受它。no-op 不发起写入，自然也不该有结算权。
 *
 * 为什么**非法高度值在投影之前就返回 false**：`writeOptimistic` 会先把值写进
 * 本地快照再交给 Host。非法值一旦投影，UI 会显示一个 Host 永远不会接受的高度，
 * 而 `groupHeight` 又必须丢弃它——用户看到的是「输入被接受、但没反应」。
 * 拒绝必须早于投影，也必须早于 `form.set`（Host 文档里绝不能出现新的非法值）。
 * @param field - 字段名。
 * @param value - 新值。
 * @returns 写入是否被 Host 接受。
 */
export declare function setAutoExpandSetting<Field extends keyof AutoExpandSettings>(field: Field, value: AutoExpandSettings[Field]): Promise<boolean>;
/**
 * 订阅本插件的设置。
 * @returns 当前设置快照。
 */
export declare function useAutoExpandSettings(): AutoExpandSettings;
