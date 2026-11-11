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
import { DEFAULT_GROUP_HEIGHT_PERCENT } from './group-height.ts'
import { SETTINGS_NS, en, zh } from './locales.ts'
import type {
  AutoExpandClientContext, ConfigFormsService, LocaleService,
} from './contract/client-services.d.ts'

/** 本插件设置命名空间（= Host 半边在 `cordis.patch.yml` 里的 entry id）。 */
export const AUTO_EXPAND_NAMESPACE = 'auto-expand'

/** 字段名（与 Host schema 一致）。 */
export const GROUP_AUTO_EXPAND_FIELD = 'groupAutoExpand'
export const REASONING_AUTO_EXPAND_FIELD = 'reasoningAutoExpand'
export const TOOL_AUTO_EXPAND_FIELD = 'toolAutoExpand'
export const REASONING_COLLAPSE_TIMING_FIELD = 'reasoningCollapseTiming'
export const TOOL_COLLAPSE_TIMING_FIELD = 'toolCollapseTiming'
export const INSPECT_BUTTON_HIDE_SCOPE_FIELD = 'inspectButtonHideScope'
// 高度三字段：**在这里再声明一次字面量**，而不是从 `group-height.ts` re-export。
//
// `contract-consistency` 的字段清单是靠正则匹配 `XXX_FIELD = '...'` 的，
// re-export 不带字面量，会让这三个字段绕过「两边逐字一致」的检查。
// 值必须与 `group-height.ts` 的同名常量相同（有一条测试守住）。
export const GROUP_HEIGHT_UNLIMITED_FIELD = 'groupHeightUnlimited'
export const GROUP_HEIGHT_PERCENT_FIELD = 'groupHeightPercent'
export const GROUP_HEIGHT_HISTORY_FIELD = 'groupHeightHistory'

/** 默认设置：三个开关默认全开；两个时机默认「下一批操作出现时」；查看按钮不隐藏。 */
export const DEFAULT_SETTINGS: AutoExpandSettings = {
  groupAutoExpand: true,
  reasoningAutoExpand: true,
  toolAutoExpand: true,
  reasoningCollapseTiming: 'next-node',
  toolCollapseTiming: 'next-node',
  inspectButtonHideScope: DEFAULT_INSPECT_BUTTON_HIDE_SCOPE,
  groupHeightUnlimited: false,
  groupHeightPercent: DEFAULT_GROUP_HEIGHT_PERCENT,
  groupHeightHistory: false,
}

/** 本插件设置的可观察快照。 */
export interface AutoExpandSettings {
  readonly groupAutoExpand: boolean
  readonly reasoningAutoExpand: boolean
  readonly toolAutoExpand: boolean
  /** 思考的收起时机（与工具同一取值集合）。 */
  readonly reasoningCollapseTiming: CollapseTiming
  /** 工具的收起时机（与思考同一取值集合）。 */
  readonly toolCollapseTiming: CollapseTiming
  /** 工具行「查看」按钮的隐藏范围。 */
  readonly inspectButtonHideScope: InspectButtonHideScope
  /** 操作组是否**不限制**高度。 */
  readonly groupHeightUnlimited: boolean
  /** 高度百分比；100 = 官方默认，**逐像素相同**。 */
  readonly groupHeightPercent: number
  /** 历史轮次的操作组是否也应用自定义高度。 */
  readonly groupHeightHistory: boolean
}

/** `configForms.get()` 返回的最小契约（只取本插件用到的部分）。 */
export interface ConfigFormLike {
  /** @returns 当前同步快照；首次 Host 视图到达前 `value` 为 `undefined`。 */
  getSnapshot(): { readonly value?: Partial<AutoExpandSettings> | undefined }
  subscribe(listener: () => void): () => void
  set(field: string, value: unknown): Promise<boolean>
}

/**
 * 只注入 `configForms` 的作用域。
 *
 * 故意**不**声明 `locale`：写入权威与展示文案是两件独立的事，见
 * `installOptionalSettings`。
 */
export interface ConfigFormsScope extends AutoExpandClientContext {
  readonly configForms: ConfigFormsService
}

/**
 * 只注入 `locale` 的作用域。
 *
 * 同样故意不声明 `configForms`：卡片显示与写入接管互不依赖。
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
 * 订阅一个 `configForms` 表单，并在任一设置变化时更新 `settingsSource`。
 *
 * 只在**设置值真正变化**时替换快照，因此表单的 `status`/`revision`
 * 抖动不会引起下游重渲染。
 * @param form - 官方 configForms 表单，命名空间为本插件 entry id。
 * @returns 释放订阅的函数。
 */
export function attachSettingsForm(form: ConfigFormLike): () => void {
  attached?.dispose()

  const read = (): AutoExpandSettings => {
    const value = form.getSnapshot().value
    return {
      groupAutoExpand: value?.groupAutoExpand ?? DEFAULT_SETTINGS.groupAutoExpand,
      reasoningAutoExpand: value?.reasoningAutoExpand ?? DEFAULT_SETTINGS.reasoningAutoExpand,
      toolAutoExpand: value?.toolAutoExpand ?? DEFAULT_SETTINGS.toolAutoExpand,
      reasoningCollapseTiming:
        value?.reasoningCollapseTiming ?? DEFAULT_SETTINGS.reasoningCollapseTiming,
      toolCollapseTiming: value?.toolCollapseTiming ?? DEFAULT_SETTINGS.toolCollapseTiming,
      inspectButtonHideScope:
        value?.inspectButtonHideScope ?? DEFAULT_SETTINGS.inspectButtonHideScope,
      groupHeightUnlimited:
        value?.groupHeightUnlimited ?? DEFAULT_SETTINGS.groupHeightUnlimited,
      // 回到普通的 `??` 回落：百分比现在是纯数字（100 = 官方默认），
      // 不再需要「区分用户清空与从未设置」那套特殊处理。
      groupHeightPercent:
        value?.groupHeightPercent ?? DEFAULT_SETTINGS.groupHeightPercent,
      groupHeightHistory: value?.groupHeightHistory ?? DEFAULT_SETTINGS.groupHeightHistory,
    }
  }

  const sync = (): void => {
    const next = read()
    const current = settingsSource.getSnapshot()
    if (next.groupAutoExpand === current.groupAutoExpand
      && next.reasoningAutoExpand === current.reasoningAutoExpand
      && next.toolAutoExpand === current.toolAutoExpand
      && next.reasoningCollapseTiming === current.reasoningCollapseTiming
      && next.toolCollapseTiming === current.toolCollapseTiming
      && next.inspectButtonHideScope === current.inspectButtonHideScope
      && next.groupHeightUnlimited === current.groupHeightUnlimited
      && next.groupHeightPercent === current.groupHeightPercent
      && next.groupHeightHistory === current.groupHeightHistory) return
    settingsSource.set(next)
  }

  // 接管时立刻对齐一次：初始快照可能仍是默认值。
  sync()
  const unsubscribe = form.subscribe(sync)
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
  ctx.inject(['configForms'], (scope) => {
    const forms = scope as unknown as ConfigFormsScope
    forms.effect(
      () => attachSettingsForm(
        forms.configForms.get<Partial<AutoExpandSettings>>(AUTO_EXPAND_NAMESPACE),
      ),
      'dsh-auto-expand: 接管设置',
    )
  })

  // 展示：字典 + 卡片，只依赖 locale。
  ctx.inject(['locale'], (scope) => {
    const localized = scope as unknown as LocaleScope
    localized.effect(
      () => localized.locale.register(SETTINGS_NS, { zh, en }),
      'dsh-auto-expand: 字典',
    )
    registerCard(localized)
  })
}

/**
 * 写入一个开关。
 *
 * 乐观：先更新本地快照，再写 Host。之后的对账（接受/拒绝/抛错）由官方
 * `ConfigForm` 的 recovery 与订阅完成，插件不再回滚第二次。具体规则见
 * `settings-write.ts`（那里是可单测的纯逻辑）。
 * @param field - 字段名。
 * @param value - 新值。
 * @returns 写入是否被 Host 接受。
 */
export async function setAutoExpandSetting<Field extends keyof AutoExpandSettings>(
  field: Field,
  value: AutoExpandSettings[Field],
): Promise<boolean> {
  return writeOptimistic(settingsSource, attached?.form, field, value)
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
