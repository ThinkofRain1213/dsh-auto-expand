/**
 * 浏览器侧的设置源。
 *
 * 设置通过官方 `configForms` 读写（Host 设置文档），因此跨重启保留。
 *
 * 为什么用模块级单例而不是 React Context：
 *  - `AutoGroupSeat` 与 `AutoReasoningRow` 都深埋在克隆组件树里，
 *    用 Context 要逐层透传；
 *  - 本插件每个页面只有一个实例，单例不会串状态；
 *  - 组件通过 `useAutoExpandSettings()` 订阅，快照只在两个布尔真正变化时替换。
 *
 * 生命周期：模块加载时以默认值起步（默认全开），`apply()` 拿到
 * `configForms` 后接管真实值。因此即使设置服务缺失，插件仍以默认行为工作。
 */
import { useSyncExternalStore } from 'react'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { writeOptimistic } from './settings-write.ts'
import type { CollapseTiming } from './collapse-timing.ts'
import {
  DEFAULT_INSPECT_BUTTON_HIDE_SCOPE, type InspectButtonHideScope,
} from './inspect-button-scope.ts'
import {
  DEFAULT_GROUP_HEIGHT_MODE, DEFAULT_GROUP_HEIGHT_PERCENT, type GroupHeightMode,
} from './group-height.ts'
import {
  DEFAULT_GROUP_COLLAPSE_CONDITION, DEFAULT_GROUP_COLLAPSE_TIMING,
  DEFAULT_GROUP_MANUAL_ROW_POLICY,
  type GroupCollapseCondition, type GroupCollapseTiming, type GroupManualRowPolicy,
} from '../shared/group-collapse.ts'
import { isValidGroupHeightPercent } from '../shared/group-height-validation.ts'
import { SETTINGS_NS, en, zh } from './locales.ts'
import type {
  AutoExpandClientContext, ConfigForm, LocaleService,
} from './contract/client-services.d.ts'

/** 本插件设置命名空间（= Host 半边在 `cordis.patch.yml` 里的 entry id）。 */
export const AUTO_EXPAND_NAMESPACE = 'auto-expand'

/** 字段名（与 Host schema 一致）。 */
export const GROUP_AUTO_EXPAND_FIELD = 'groupAutoExpand'
// 三维收起三字段：**在这里再声明一次字面量**，理由同下面的高度字段——
// `contract-consistency` 靠正则匹配 `XXX_FIELD = '...'` 建立字段清单，
// re-export 不带字面量会让这三个字段绕过「两边逐字一致」的检查。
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
// 高度字段：**在这里再声明一次字面量**，而不是从 `group-height.ts` re-export。
//
// `contract-consistency` 的字段清单是靠正则匹配 `XXX_FIELD = '...'` 的，
// re-export 不带字面量，会让这些字段绕过「两边逐字一致」的检查。
// 值必须与 `group-height.ts` 的同名常量相同（有一条测试守住）。
export const GROUP_HEIGHT_MODE_FIELD = 'groupHeightMode'
export const GROUP_HEIGHT_UNLIMITED_FIELD = 'groupHeightUnlimited'
export const GROUP_HEIGHT_PERCENT_FIELD = 'groupHeightPercent'
/** 旧版应用范围布尔，仅作旧配置迁移来源。 */
export const GROUP_HEIGHT_HISTORY_FIELD = 'groupHeightHistory'

/** 默认设置：思考/工具/命令/当前轮提示开启，上下文与提示关闭；行级时机均为「下一条操作出现时」；高度关闭；查看按钮全隐藏。 */
export const DEFAULT_SETTINGS: AutoExpandSettings = {
  groupAutoExpand: true,
  // 操作组 body 的默认组合：group + always + collapse（与 Host schema 同一来源）。
  groupCollapseTiming: DEFAULT_GROUP_COLLAPSE_TIMING,
  groupCollapseCondition: DEFAULT_GROUP_COLLAPSE_CONDITION,
  groupManualRowPolicy: DEFAULT_GROUP_MANUAL_ROW_POLICY,
  reasoningAutoExpand: true,
  toolAutoExpand: true,
  reasoningCollapseTiming: 'next-call',
  toolCollapseTiming: 'next-call',
  inspectButtonHideScope: DEFAULT_INSPECT_BUTTON_HIDE_SCOPE,
  commandAutoExpand: true,
  commandCollapseTiming: 'next-call',
  contextAutoExpand: false,
  contextCollapseTiming: 'next-call',
  turnNoticeAutoExpand: true,
  groupHeightMode: DEFAULT_GROUP_HEIGHT_MODE,
  groupHeightUnlimited: false,
  groupHeightPercent: DEFAULT_GROUP_HEIGHT_PERCENT,
}

/** 本插件设置的可观察快照。 */
export interface AutoExpandSettings {
  readonly groupAutoExpand: boolean
  /** 操作组自动收起的时机（组结束 / 整轮结束 / 不自动收起）。 */
  readonly groupCollapseTiming: GroupCollapseTiming
  /** 操作组自动收起的条件（总是允许 / 仅在没有手动展开行时）。 */
  readonly groupCollapseCondition: GroupCollapseCondition
  /** 实际收起时对本组手动展开行的处理（一并收起 / 保留展开状态）。 */
  readonly groupManualRowPolicy: GroupManualRowPolicy
  readonly reasoningAutoExpand: boolean
  readonly toolAutoExpand: boolean
  /** 思考的收起时机（与工具同一取值集合）。 */
  readonly reasoningCollapseTiming: CollapseTiming
  /** 工具的收起时机（与思考同一取值集合）。 */
  readonly toolCollapseTiming: CollapseTiming
  /** 工具行「查看」按钮的隐藏范围。 */
  readonly inspectButtonHideScope: InspectButtonHideScope
  /** 命令结果是否自动展开（组内行，受操作组总开关门控）。 */
  readonly commandAutoExpand: boolean
  /** 命令结果的收起时机（与思考/工具同一取值集合）。 */
  readonly commandCollapseTiming: CollapseTiming
  /** 上下文与系统提示词是否自动展开（组内行，受操作组总开关门控；默认关闭）。 */
  readonly contextAutoExpand: boolean
  /** 上下文与提示词的收起时机（与思考/工具同一取值集合）。 */
  readonly contextCollapseTiming: CollapseTiming
  /** 当前活跃轮的唤醒与模型重试提示是否自动展开（历史轮保持折叠）。 */
  readonly turnNoticeAutoExpand: boolean
  /** 自定义高度的应用范围。 */
  readonly groupHeightMode: GroupHeightMode
  /** 操作组是否**不限制**高度。 */
  readonly groupHeightUnlimited: boolean
  /** 高度百分比；100 = 官方默认，**逐像素相同**。 */
  readonly groupHeightPercent: number
}

/**
 * `syncFrom` 用来做浅比较的字段清单。
 *
 * 等值链写成 `a === b && c === d && …` 时，新增字段忘记扩展就会**静默失去
 * 通知**：UI 能改、写进 Host 也成功，但渲染层读到的还是旧值——不报错，
 * 只是不生效。把「比较哪些字段」集中到一份清单，并让
 * `tests/host-lifecycle.spec.mjs` 逐字段发布变化来钉住它。
 *
 * 顺序 = Host 设置文档的字段顺序（`tests/contract-consistency.spec.mjs`
 * 会钉住）。
 */
const SETTINGS_KEYS = [
  'groupAutoExpand',
  'groupCollapseTiming',
  'groupCollapseCondition',
  'groupManualRowPolicy',
  'reasoningAutoExpand',
  'toolAutoExpand',
  'reasoningCollapseTiming',
  'toolCollapseTiming',
  'inspectButtonHideScope',
  'commandAutoExpand',
  'commandCollapseTiming',
  'contextAutoExpand',
  'contextCollapseTiming',
  'turnNoticeAutoExpand',
  'groupHeightMode',
  'groupHeightUnlimited',
  'groupHeightPercent',
] as const satisfies readonly (keyof AutoExpandSettings)[]

/**
 * 两份设置快照是否逐字段相等。
 *
 * 只比较 `SETTINGS_KEYS` 里的字段：快照对象上不携带 `status`/`revision`
 * 之类的表单元数据，但集中比较仍然比手写等值链更不容易漏字段。
 * @param left - 一份设置快照。
 * @param right - 另一份设置快照。
 * @returns 所有字段都相等时为真。
 */
function sameSettings(left: AutoExpandSettings, right: AutoExpandSettings): boolean {
  return SETTINGS_KEYS.every(key => left[key] === right[key])
}

/** Host 设置文档的存量形状：除当前字段外还保留旧版布尔用于迁移读取。 */
export interface StoredAutoExpandSettings extends AutoExpandSettings {
  readonly groupHeightHistory?: boolean
}

/**
 * `configForms.get()` 返回的表单契约。
 *
 * 直接复用契约文件里的**真实泛型** `ConfigForm<T>`，不再在本地复制一份
 * 结构（`ConfigFormLike` 曾经是第二份 `ConfigForm`，两处漂移时类型系统
 * 不会报错）。额外带上旧的 `groupHeightHistory` 只供迁移读取。
 */
export type ConfigFormLike = ConfigForm<StoredAutoExpandSettings>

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
  readonly locale: LocaleService
}

/**
 * 模块级设置源。
 *
 * 默认值起步；`attachSettingsForm()` 成功后跟随 Host 的真实值。
 */
export const settingsSource: SnapshotStore<AutoExpandSettings> = createSnapshotStore(DEFAULT_SETTINGS)

/** 已接管的表单，保证重复接管不会叠加订阅。 */
let attached: { form: ConfigFormLike; dispose: () => void } | undefined

/**
 * 单调递增的本地写入序号。
 *
 * 每次 `setAutoExpandSetting` 开始时取号；只有「最新一次本地写入」的失败
 * 结算才有权从 form 快照对账。官方 queue 是串行的：更早的传输失败会在
 * 更新的乐观投影之后才结算，无序号保护的 `syncFrom` 会用旧快照覆盖后者。
 */
let writeSeq = 0

/**
 * 从 form 的当前快照读取本插件设置（缺失字段回落默认值）。
 * @param form - 官方 configForms 表单。
 * @returns 规范化后的设置快照。
 */
function readSettings(form: ConfigFormLike): AutoExpandSettings {
  const value = form.getSnapshot().value
  return {
    groupAutoExpand: value?.groupAutoExpand ?? DEFAULT_SETTINGS.groupAutoExpand,
    groupCollapseTiming:
      value?.groupCollapseTiming ?? DEFAULT_SETTINGS.groupCollapseTiming,
    groupCollapseCondition:
      value?.groupCollapseCondition ?? DEFAULT_SETTINGS.groupCollapseCondition,
    groupManualRowPolicy:
      value?.groupManualRowPolicy ?? DEFAULT_SETTINGS.groupManualRowPolicy,
    reasoningAutoExpand: value?.reasoningAutoExpand ?? DEFAULT_SETTINGS.reasoningAutoExpand,
    toolAutoExpand: value?.toolAutoExpand ?? DEFAULT_SETTINGS.toolAutoExpand,
    reasoningCollapseTiming:
      value?.reasoningCollapseTiming ?? DEFAULT_SETTINGS.reasoningCollapseTiming,
    toolCollapseTiming: value?.toolCollapseTiming ?? DEFAULT_SETTINGS.toolCollapseTiming,
    inspectButtonHideScope:
      value?.inspectButtonHideScope ?? DEFAULT_SETTINGS.inspectButtonHideScope,
    commandAutoExpand:
      value?.commandAutoExpand ?? DEFAULT_SETTINGS.commandAutoExpand,
    commandCollapseTiming:
      value?.commandCollapseTiming ?? DEFAULT_SETTINGS.commandCollapseTiming,
    contextAutoExpand:
      value?.contextAutoExpand ?? DEFAULT_SETTINGS.contextAutoExpand,
    contextCollapseTiming:
      value?.contextCollapseTiming ?? DEFAULT_SETTINGS.contextCollapseTiming,
    turnNoticeAutoExpand:
      value?.turnNoticeAutoExpand ?? DEFAULT_SETTINGS.turnNoticeAutoExpand,
    // 新字段优先；显式旧 true/false 保留原选择，只有完全缺失才使用新默认 off。
    groupHeightMode: value?.groupHeightMode
      ?? (value?.groupHeightHistory === true ? 'all'
        : value?.groupHeightHistory === false ? 'auto-expand'
          : DEFAULT_SETTINGS.groupHeightMode),
    groupHeightUnlimited:
      value?.groupHeightUnlimited ?? DEFAULT_SETTINGS.groupHeightUnlimited,
    // 回到普通的 `??` 回落：百分比现在是纯数字（100 = 官方默认），
    // 不再需要「区分用户清空与从未设置」那套特殊处理。
    groupHeightPercent:
      value?.groupHeightPercent ?? DEFAULT_SETTINGS.groupHeightPercent,
  }
}

/**
 * 用 form 的**当前权威快照**对账 `settingsSource`。
 *
 * 只在设置值真正变化时替换快照，因此 form 的 `status`/`revision` 抖动
 * 不会引起下游重渲染；Host 拒绝路径上官方 `recover` 已经通知过，这里的
 * 等值比较让对账成为 no-op（不产生额外通知）。
 * @param form - 官方 configForms 表单。
 */
function syncFrom(form: ConfigFormLike): void {
  const next = readSettings(form)
  if (sameSettings(next, settingsSource.getSnapshot())) return
  settingsSource.set(next)
}

/**
 * 订阅一个 `configForms` 表单，并在任一设置变化时更新 `settingsSource`。
 *
 * 只在**设置值真正变化**时替换快照，因此表单的 `status`/`revision`
 * 抖动不会引起下游重渲染。
 * @param form - 官方 configForms 表单，命名空间为本插件 entry id。
 * @returns 释放订阅的函数。
 */
export function attachSettingsForm(form: ConfigFormLike): () => void {
  attached?.dispose()

  // 接管时立刻对齐一次：初始快照可能仍是默认值。
  syncFrom(form)
  const unsubscribe = form.subscribe(() => syncFrom(form))
  const dispose = (): void => {
    unsubscribe()
    if (attached?.form === form) attached = undefined
  }
  attached = { form, dispose }
  return dispose
}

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
export function installOptionalSettings(
  ctx: AutoExpandClientContext,
  registerCard: (scope: LocaleScope) => void,
): void {
  // 写入权威：官方 ConfigForm 的串行 queue / writeGeneration / recovery。
  //
  // 回调参数由 `inject` 的泛型从依赖名推导成
  // `AutoExpandClientContext & Pick<AutoExpandServices, 'configForms'>`，
  // 因此直接 `scope.configForms` 即可 —— 不需要（也不允许）`as unknown as`
  // 双重断言把作用域再收窄一次。
  ctx.inject(['configForms'], (scope) => {
    scope.effect(
      () => attachSettingsForm(
        scope.configForms.get<AutoExpandSettings>(AUTO_EXPAND_NAMESPACE),
      ),
      'dsh-auto-expand: 接管设置',
    )
  })

  // 展示：字典 + 卡片，只依赖 locale。
  ctx.inject(['locale'], (scope) => {
    scope.effect(
      () => scope.locale.register(SETTINGS_NS, { zh, en }),
      'dsh-auto-expand: 字典',
    )
    registerCard(scope)
  })
}

/**
 * 一个高度百分比是否是**新的可写值**。
 *
 * ## 为什么拒绝新非法写入的责任在这里，而不在 Host schema
 *
 * Host schema 由 Loader 在**激活期**解析用户已经存着的设置文档。在那里拒绝
 * 非有限值会让存量 `NaN` / `1e308` 直接掐死激活（`apply` 不运行、
 * `configForms` 接管不上，用户连修复入口都没有）。因此 Host schema 保持宽容，
 * 「新写入必须合法」这一半责任落在本模块 —— 它是 UI 的唯一写入口
 * （`settings-card.tsx` 的 `applySetting`）。
 *
 * 判据与渲染层（`groupHeight`）、设置卡草稿（`isInvalidDraft`）**共用同一份**
 * 实现（`shared/group-height-validation.ts`），三处不可能漂移。
 *
 * @param field - 设置字段名。
 * @param value - 待写入的值（运行时来自任意来源）。
 * @returns 可以交给 Host 时为真。
 */
function isWritableSettingValue(field: keyof AutoExpandSettings, value: unknown): boolean {
  // 只有高度百分比是「有限 + 派生乘法有限」的数值契约；其余字段由 schema 的
  // 类型（boolean / 枚举 union）与设置卡的控件保证。
  if (field !== GROUP_HEIGHT_PERCENT_FIELD) return true
  return isValidGroupHeightPercent(value as number)
}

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
export async function setAutoExpandSetting<Field extends keyof AutoExpandSettings>(
  field: Field,
  value: AutoExpandSettings[Field],
): Promise<boolean> {
  if (!isWritableSettingValue(field, value)) return false
  const form = attached?.form
  // 读取当前值只用于判断这次是否是 no-op（真正的比较在 writeOptimistic 里）。
  const noop = settingsSource.getSnapshot()[field] === value
  const seq = noop ? writeSeq : ++writeSeq
  const accepted = await writeOptimistic(settingsSource, form, field, value)
  if (!accepted && form !== undefined && seq === writeSeq) syncFrom(form)
  return accepted
}

/**
 * 订阅本插件的设置。
 * @returns 当前设置快照。
 */
export function useAutoExpandSettings(): AutoExpandSettings {
  return useSyncExternalStore(
    settingsSource.subscribe,
    settingsSource.getSnapshot,
    settingsSource.getSnapshot,
  )
}
