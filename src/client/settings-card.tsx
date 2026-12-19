/**
 * 本插件的设置卡片，渲染在「侧栏 → 插件 → dsh-auto-expand」页面。
 *
 * 槽位 `plugins.bundle.config` 是按 bundle 名分派的 keyed slot，页面把它渲染
 * 在「描述」与「包含的组件」之间。**key 必须是本包的 bundle 名**：
 * `config-ledger.ts` 把这个槽位的 key 投影成 `configured` 标志，
 * key 不匹配则整段不渲染且无任何报错。
 *
 * 样式严格遵循 DPG 的设置页规范（`spec/SETTINGS-SPEC.md`）：
 *  - `.stack` 包装器是必需的：官方 `detailSection` 容器给子元素 12px gap，
 *    若本卡片返回 Fragment，所有块会被塞进那个间隔；
 *  - **十七行、七个分组标题**（页面顶部已有插件名与描述）；
 *  - 字体两级：`.title` 13/500、`.desc` 12/400；
 *  - 行内边距 16px 0，标题↔描述 6px；
 *  - 开关用官方 `Switch`，下拉用官方 `Menu` + 自定义 anchor。
 *
 * ## 十七行按七组排列
 *
 * ```
 *  1 Switch  自动展开操作组
 *  2 下拉    操作组收起时机
 *  3 下拉    操作组收起条件
 *  4 下拉    实际收起时，手动展开行
 *  5 Switch  自动展开思考过程
 *  6 下拉    思考收起时机
 *  7 Switch  自动展开工具结果
 *  8 下拉    工具收起时机
 *  9 下拉    隐藏查看按钮
 * 10 Switch  自动展开命令结果
 * 11 下拉    命令结果收起时机（不含「本条完成时」）
 * 12 Switch  自动展开上下文与提示
 * 13 下拉    上下文与提示收起时机（不含「本条完成时」）
 * 14 Switch  自动展开当前轮提示
 * 15 下拉    自定义高度应用范围
 * 16 数字    展开高度（%）
 * 17 Switch  不限制高度
 * ```
 *
 * 同一对象的开关与时机**相邻**，读起来就是「这一层开不开、什么时候收」。
 * 操作组这一组再按「开关 → 何时收 → 什么条件下收 → 收起时怎么处理手动行」
 * 排序，与门控的层级一致，读起来是一条决策链。
 * 高度组按「先决定应用范围 → 给值 → 是否无上限」排序：范围始终可用，
 * 放在最前，用户可以先选范围，再配置下面两项高度值。
 *
 * ## 门控逐级下推
 *
 * 1. 思考/工具都渲染在 group body **内部**，操作组折叠时不可见 →
 *    操作组开关关闭时，思考/工具/命令/上下文的开关与时机行全部变灰；
 *    思考组因此整组失效，标题一并灰化。**工具组标题不灰化**：第 9 行
 *    「隐藏查看按钮」是独立设置、永不锁死（用户明确要求），所以工具组仍有可用设置；
 * 2. 没有自动展开就没有「什么时候收起」→ 某层开关关闭时，它自己的时机行
 *    也变灰，并在描述里点名控制者；
 * 3. 组级三维逐级门控（设计文档 §7.2）：总开关关闭 → 第 2~4 行全锁；
 *    时机为「不自动收起」→ 条件与手动行处理锁；条件为「仅在没有手动展开
 *    行时」→ 手动行处理锁。锁定只禁止输入，行内始终显示设置里的原值；
 * 4. 高度值只由应用范围锁：`off`，或 `auto-expand` 且总开关关闭时，百分比
 *    与「不限制高度」都变灰；`all` 永远不受总开关限制。**范围下拉始终可用**，
 *    高度分组标题也不因总开关灰化——这一组永远还有有效设置。
 *
 * 不把依赖关系显示出来，UI 就在撒谎——用户会反复拨弄一个毫无反应的控件。
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  IconChevronDownOutlineRegular, IconInfoOutlineRegular, Menu, SettingsValueField, Switch,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
// 引入 `plugins.bundle.config` 的 SlotMap 声明（type-only，无运行时依赖）。
import type {} from './contract/slot-declarations.ts'
import {
  GROUP_AUTO_EXPAND_FIELD,
  GROUP_COLLAPSE_CONDITION_FIELD, GROUP_COLLAPSE_TIMING_FIELD, GROUP_MANUAL_ROW_POLICY_FIELD,
  GROUP_HEIGHT_MODE_FIELD,
  GROUP_HEIGHT_UNLIMITED_FIELD, GROUP_HEIGHT_PERCENT_FIELD,
  INSPECT_BUTTON_HIDE_SCOPE_FIELD,
  COMMAND_AUTO_EXPAND_FIELD, COMMAND_COLLAPSE_TIMING_FIELD,
  CONTEXT_AUTO_EXPAND_FIELD, CONTEXT_COLLAPSE_TIMING_FIELD,
  REASONING_AUTO_EXPAND_FIELD, REASONING_COLLAPSE_TIMING_FIELD,
  TOOL_AUTO_EXPAND_FIELD, TOOL_COLLAPSE_TIMING_FIELD,
  TURN_NOTICE_AUTO_EXPAND_FIELD,
  setAutoExpandSetting, useAutoExpandSettings, type AutoExpandSettings,
} from './settings.ts'
import {
  DEFAULT_GROUP_HEIGHT_PERCENT, GROUP_HEIGHT_MODES, type GroupHeightMode,
} from './group-height.ts'
import {
  MAX_GROUP_HEIGHT_PERCENT, isValidGroupHeightPercent,
} from '../shared/group-height-validation.ts'
import { deriveSettingsCardState, type SelectRowState } from './settings-card-state.ts'
import { COLLAPSE_TIMINGS, type CollapseTiming } from './collapse-timing.ts'
import { INSPECT_BUTTON_HIDE_SCOPES, type InspectButtonHideScope } from './inspect-button-scope.ts'
import {
  GROUP_COLLAPSE_CONDITIONS, GROUP_COLLAPSE_TIMINGS, GROUP_MANUAL_ROW_POLICIES,
  type GroupCollapseCondition, type GroupCollapseTiming, type GroupManualRowPolicy,
} from '../shared/group-collapse.ts'
import type { SettingsKey } from './locales.ts'
import css from './settings-card.module.css'

/** 完整 props：槽位运行时 + locale 座位。 */
export type SettingsCardProps =
  PropsRuntime<'plugins.bundle.config'>
  & PropsLocale<'autoExpand'>

/** 每个时机的文案键。 */
const TIMING_LABEL_KEYS: Record<CollapseTiming, SettingsKey> = {
  self: 'timingSelf',
  'next-call': 'timingNextCall',
  'next-node': 'timingNextNode',
  group: 'timingGroup',
}

/** 每个隐藏范围的文案键。 */
const SCOPE_LABEL_KEYS: Record<InspectButtonHideScope, SettingsKey> = {
  off: 'inspectScopeOff',
  current: 'inspectScopeCurrent',
  all: 'inspectScopeAll',
}

/** 组级收起时机的文案键（顺序由 `GROUP_COLLAPSE_TIMINGS` 决定）。 */
const GROUP_TIMING_LABEL_KEYS: Record<GroupCollapseTiming, SettingsKey> = {
  group: 'groupTimingGroup',
  turn: 'groupTimingTurn',
  never: 'groupTimingNever',
}

/** 组级收起条件的文案键（顺序由 `GROUP_COLLAPSE_CONDITIONS` 决定）。 */
const GROUP_CONDITION_LABEL_KEYS: Record<GroupCollapseCondition, SettingsKey> = {
  always: 'groupConditionAlways',
  'no-manual-rows': 'groupConditionNoManualRows',
}

/** 实际收起时手动行处理的文案键（顺序由 `GROUP_MANUAL_ROW_POLICIES` 决定）。 */
const MANUAL_ROW_POLICY_LABEL_KEYS: Record<GroupManualRowPolicy, SettingsKey> = {
  collapse: 'manualRowPolicyCollapse',
  preserve: 'manualRowPolicyPreserve',
}

/** 高度应用范围的文案键（顺序由 `GROUP_HEIGHT_MODES` 决定）。 */
const HEIGHT_MODE_LABEL_KEYS: Record<GroupHeightMode, SettingsKey> = {
  off: 'heightModeOff',
  'auto-expand': 'heightModeAutoExpand',
  all: 'heightModeAll',
}

/**
 * 低于这个百分比时显示橙色警告。
 *
 * `10%` 对应 `min(40px, 5vh)`，已经容不下一条完整操作行（含渐隐区）。
 * 与设计文档 §6.1.2 一致。
 */
const WARN_BELOW_PERCENT = 10

/**
 * 判断一段草稿是否是「非法数字」。
 *
 * 合法性**只有一份判据**（`shared/group-height-validation.ts`）：非负、有限、
 * 且派生乘法（`* 4`）仍有限。这里不复制 `!Number.isFinite(num) || num < 0`，
 * 因为那份副本会漏掉「1e308 是有限数但乘以 4 溢出」——那正是生成
 * `min(Infinitypx, …)` 无效声明的输入。
 *
 * 单独提出来是因为它还要回答另一个问题：「失焦后能不能用快照里的旧值重同步
 * 草稿？」答案是不能——非法草稿是用户尚未修正的输入，静默换回旧值会让用户
 * 以为输入被吞掉，红字也会一起消失。修正成合法值后，重同步自然恢复。
 * @param draft - 输入框里的原始文本。
 * @returns 草稿非法时为真。
 */
function isInvalidDraft(draft: string): boolean {
  const trimmed = draft.trim()
  if (trimmed === '') return false
  return !isValidGroupHeightPercent(Number(trimmed))
}

/**
 * 一行开关：名称 + 描述 + 右侧 Switch。
 * @param props - 标题、描述、当前值、写入回调，以及可选的"被上层开关锁住"信息。
 * @returns 一行设置。
 */
function SwitchRow({ title, description, checked, onChange, locked }: {
  readonly title: string
  readonly description: string
  readonly checked: boolean
  readonly onChange: (next: boolean) => void
  /** 存在表示该行由另一个开关控制：整体变灰、拒绝输入、描述已换成控制者说明。 */
  readonly locked?: { readonly hint: string }
}) {
  return (
    <div className={css.row}>
      <div className={css.rowText}>
        <div className={locked === undefined ? css.title : `${css.title} ${css.gated}`}>{title}</div>
        <div className={locked === undefined ? css.desc : `${css.desc} ${css.gated}`}>{description}</div>
      </div>
      {/* `Switch` 的 `label` 是无障碍名称，由渲染站点提供。
          官方原语的契约里 `title` 就是"为什么这个开关被锁住"的悬停文本。 */}
      <Switch
        checked={checked}
        onChange={onChange}
        label={title}
        disabled={locked !== undefined}
        {...locked === undefined ? {} : { title: locked.hint }}
      />
    </div>
  )
}

/**
 * 一行下拉：名称 + 描述 + 右侧 selector 按钮。
 *
 * 结构与 DPG 的设置卡片（`dsh-project-groups/src/client/settings-card.tsx:366-397`）
 * 及官方 `PreferenceRow` 一致：左侧文字，右侧一个 pill 按钮 + `Menu` 弹出选项。
 *
 * **`portal` 必须开**：卡片在插件页的滚动 detail 列里，就地展开的列表会被
 * `overflow` 裁剪（DPG 的同款注释）。
 * @param props - 标题、描述、当前值、选项、写入回调，以及可选的锁定信息。
 * @returns 一行设置。
 */
function SelectRow<T extends string>({ title, description, value, options, onChange, locked }: {
  readonly title: string
  readonly description: string
  readonly value: T
  readonly options: readonly { readonly id: T; readonly label: string }[]
  readonly onChange: (next: T) => void
  /** 存在表示该行被上层控制：整体变灰、拒绝输入、描述已换成控制者说明。 */
  readonly locked?: { readonly hint: string }
}) {
  const [open, setOpen] = useState(false)
  const selectedLabel = options.find(option => option.id === value)?.label ?? ''
  /**
   * 行标题与当前值的稳定 id。
   *
   * 两个时机行的**当前值相同**（都可能是「下一批操作出现时」），只靠按钮
   * 文本做 accessible name 时屏幕阅读器无法区分。`aria-labelledby` 把
   * 「行标题 + 当前值」一起算进名称，两行就各不相同。
   */
  const titleId = useId()
  const valueId = useId()
  // X-03：菜单展开期间行被**外部**锁定（例如 Host 快照把操作组关掉）时，
  // 行已 `disabled`，但残留的菜单选项仍可点 —— 点到就会写入一个已被门控的
  // 值。锁定一旦生效就收起菜单。
  useEffect(() => {
    if (locked !== undefined) setOpen(false)
  }, [locked])
  return (
    <div className={css.row}>
      <div className={css.rowText}>
        <div id={titleId} className={locked === undefined ? css.title : `${css.title} ${css.gated}`}>
          {title}
        </div>
        <div className={locked === undefined ? css.desc : `${css.desc} ${css.gated}`}>{description}</div>
      </div>
      <Menu
        open={open}
        onClose={() => { setOpen(false) }}
        items={options.map(option => ({ id: option.id, label: option.label }))}
        selectedId={value}
        onSelect={(id) => { setOpen(false); onChange(id as T) }}
        align="end"
        portal
        anchor={(
          <button
            type="button"
            className={css.selector}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-labelledby={`${titleId} ${valueId}`}
            disabled={locked !== undefined}
            {...locked === undefined ? {} : { title: locked.hint }}
            onClick={() => { setOpen(next => !next) }}
          >
            <span id={valueId}>{selectedLabel}</span>
            <IconChevronDownOutlineRegular className={css.chevron} />
          </button>
        )}
      />
    </div>
  )
}

/**
 * 一行数字输入：标题、满宽输入框、描述行（描述 + 右侧提示）。
 *
 * ## 输入不过滤，完全照搬官方
 *
 * 官方 `SettingsValueField` 的契约写得很明确：
 *
 * > `numeric` only hints the keypad: which drafts a field accepts is decided by
 * > its spec, so **the control never silently rewrites what the user typed**.
 *
 * 因此这里**一个字符都不删**：`abc` 留在框里、`2.5` 保持 `2.5`、全角 `１５０`
 * 也原样保留（它数学上不是数字，会被判为非法——这是照搬官方的代价）。
 * 早先的实现会过滤成 `150` 并丢掉 `abc`，其中 `2.5` → `25` 是**静默篡改**。
 *
 * ## 两类提示，位置都在描述行
 *
 * | 状态 | 显示 | 颜色 |
 * |---|---|---|
 * | 非法（非数字 / 负数） | 官方 `invalid` 通道：替换描述行文字 + 红框 | 红 |
 * | 值过小（< 10） | 描述 + 右侧 ⓘ 警告 | **橙** |
 *
 * 两者互斥：有错误时「过小」没有意义。
 *
 * ## 为什么自己渲染描述行
 *
 * 官方的 `hint` 是**纯字符串**，由组件内部渲染成一个独立的 `<p>`，没有任何插槽
 * 能在它旁边加元素。要做「描述 + 右侧警告」，只能 `hint={undefined}` 并自己渲染
 * 一行 —— 代价见 CSS 里 `.hintRow` 上方的负边距说明。
 *
 * ## 为什么是受控草稿
 *
 * 开关点击即写，但数字输入有中间态：输入 `200` 是 `2` → `20` → `200`。
 * 逐字写入会让中间那个 `2%` 把操作组压到 `min(8px, 1vh)`，用户看到组闪缩三次。
 * 因此键入只改本地 `draft`，失焦才提交。
 * @param props - 标题、描述、当前值、提交回调、锁定信息与文案。
 * @returns 一行设置。
 */
function NumberRow({
  title, description, value, onCommit, locked, warning,
  notNumberLabel, negativeLabel, tooLargeLabel, fieldId, overriddenLabel, resetLabel,
}: {
  readonly title: string
  readonly description: string
  /** 当前百分比。100 = 官方默认。 */
  readonly value: number
  readonly onCommit: (next: number) => void
  /** 存在表示该行被上层控制：整体变灰、拒绝输入、描述已换成控制者说明。 */
  readonly locked?: { readonly hint: string }
  /** 值过小时的提示。 */
  readonly warning: string
  /** 「不是数字」的错误文案。 */
  readonly notNumberLabel: string
  /** 「负数」的错误文案。 */
  readonly negativeLabel: string
  /** 「过大」的错误文案（有限，但派生乘法会溢出）。 */
  readonly tooLargeLabel: string
  /** 官方字段要求稳定 id，用于 label 与控件的关联。 */
  readonly fieldId: string
  /** 「已覆盖」徽章的文案。 */
  readonly overriddenLabel: string
  /** 「恢复默认」按钮的文案。 */
  readonly resetLabel: string
}) {
  const [draft, setDraft] = useState(String(value))
  const [focused, setFocused] = useState(false)
  // 非聚焦时跟随外部值（例如设置被重置，或 Host 对账）。
  // 聚焦时必须保留草稿，否则用户打字打到一半会被外部值覆盖；
  // **非法草稿即使在失焦后也不重同步**——见 `isInvalidDraft`。
  useEffect(() => {
    if (focused) return
    setDraft(current => (isInvalidDraft(current) ? current : String(value)))
  }, [value, focused])
  /**
   * 解析草稿。
   *
   * 「合法」只有共享判据一份（见 `isInvalidDraft`）；这里额外把它拆成三类
   * 以便给出**具体**原因：
   *
   * | 输入 | 原因 | 文案 |
   * |---|---|---|
   * | 空 | 恢复默认 100 | — |
   * | `abc` / `NaN` / `Infinity` | 不是有限数 | `heightPercentNotNumber` |
   * | `-5` | 负数 | `heightPercentNegative` |
   * | `1e308` | 有限但派生乘法溢出 | `heightPercentTooLarge` |
   *
   * 最后一行是这次补的：`1e308` 是有限数，旧判据放行后会生成
   * `min(Infinitypx, …)` —— 浏览器静默忽略整条声明，用户看到「输入没反应」。
   */
  const trimmed = draft.trim()
  const num = trimmed === '' ? null : Number(trimmed)
  const isNegative = Number.isFinite(num) && (num as number) < 0
  const isTooLarge = Number.isFinite(num) && (num as number) > MAX_GROUP_HEIGHT_PERCENT
  const invalid = trimmed !== '' && !isValidGroupHeightPercent(num as number)
  /** 非法时给出的具体原因（负数 / 过大 / 不是数字要分开说）。 */
  const invalidLabel = isNegative
    ? negativeLabel
    : isTooLarge ? tooLargeLabel : notNumberLabel
  /** 合法的数值；非法的草稿不参与「过小」判定。 */
  const validNum = invalid ? null : num
  const tooSmall = locked === undefined && validNum !== null && validNum < WARN_BELOW_PERCENT
  /** 偏离默认值（100%）时显示「已覆盖 / 恢复默认」。 */
  const overridden = value !== DEFAULT_GROUP_HEIGHT_PERCENT
  /**
   * 提交草稿。
   *
   * **空草稿写默认值 100**（不是 0 或旧值）：100 就是官方默认，
   * 「清空」因此等价于「恢复默认」，这是数字字段里最符合直觉的语义。
   *
   * **非法草稿不提交**：官方 invalid 时会禁用保存按钮，那是它的闸门；
   * 我们立即生效，闸门只能放在这里。草稿保留在框里（不删用户输入），
   * 让用户看到自己打的内容和红字提示。
   *
   * ## 为什么由外层 `<div onBlurCapture>` 触发
   *
   * 官方 `SettingsValueField` 只暴露 `onEdit` / `onReset`，没有 `onBlur` 钩子。
   * 但 React 的 `blur` 事件**不冒泡**——所以外层要用 capture 阶段才能收到。
   *
   * ## 提交后把草稿对齐到权威值
   *
   * 提交时立刻把草稿写成 `next`：`"007"` 这类草稿会回到数值形态，而
   * `next === value` 的相等短路也不会留下一个永远不会回正的文本。
   *
   * 真正的权威对账**不在这里**：`writeOptimistic` 只做立即投影，Host 拒绝
   * 由官方 `recover` 对账；未被接受的写入（含传输异常）由
   * `setAutoExpandSetting` 从 form 的**当前权威快照**对账一次，并用写入序号
   * 保证只有最新一次写入的失败才有资格对账。外部值真正变化时，上面的
   * `useEffect` 负责让草稿跟随（非法草稿除外）。
   */
  const commit = (): void => {
    if (invalid) return
    const next = trimmed === '' ? DEFAULT_GROUP_HEIGHT_PERCENT : (num as number)
    setDraft(String(next))
    if (next === value) return
    onCommit(next)
  }
  return (
    /* 外层只负责捕获焦点事件与承载「描述 + 警告」那一行，
       **不能带任何纵向 padding** —— 内部的官方组件自己已有 `.field { padding: 12px 0 }`，
       再包一层带 padding 的容器会让这一行的上下留白比其它行多一倍。

       锁定时加 `.fieldGated`：官方组件只把 `disabled` 传给 `<input>`
       （`fields.module.css` 的 `.input:disabled` 只改文字色），label 与 hint
       不变灰。但本卡片里其它行被锁时是整行变灰的，两类行必须一致。 */
    <div
      className={locked === undefined ? css.fieldSlot : `${css.fieldSlot} ${css.fieldGated}`}
      onFocusCapture={() => { setFocused(true) }}
      onBlurCapture={() => { setFocused(false); commit() }}
    >
      <SettingsValueField
        id={fieldId}
        /* 单位写进标题，不用框内后缀——这是官方字段的标准做法
           （对比「命令超时（毫秒）」）。 */
        label={title}
        /* `hint` 不传：描述行由下面自己渲染，这样才能在它右侧放橙色警告。
           非法时官方仍会显示 `invalidLabel`（红字），因为
           `hasMessage = invalid || hint` —— 不传 hint 不影响错误提示。 */
        text={draft}
        invalid={invalid}
        /* 官方字段的「已覆盖 / 恢复默认」——偏离默认值时才出现。
           走官方通道而不是自己造按钮：几何、hover、disabled 全部由组件提供。 */
        overridden={overridden}
        overriddenLabel={overriddenLabel}
        /* 点「恢复默认」把值写回 100，并立刻对齐草稿。 */
        onReset={() => {
          setDraft(String(DEFAULT_GROUP_HEIGHT_PERCENT))
          onCommit(DEFAULT_GROUP_HEIGHT_PERCENT)
        }}
        resetLabel={resetLabel}
        invalidLabel={invalidLabel}
        numeric
        disabled={locked !== undefined}
        {...locked === undefined ? {} : { title: locked.hint }}
        onEdit={(text) => {
          // **不过滤**：原样存进草稿。见函数头「输入不过滤，完全照搬官方」。
          setDraft(text)
        }}
      />
      {/* 描述行：左侧描述，右侧橙色警告。
          非法时官方已在上方显示红字，这一行整个隐藏，避免两处提示打架。 */}
      {!invalid && (
        <div className={css.hintRow}>
          <span className={css.hintText}>
            {locked === undefined ? description : locked.hint}
          </span>
          {tooSmall && (
            <span className={css.warnBadge} role="img" aria-label={warning} title={warning}>
              <IconInfoOutlineRegular size={14} />
              {warning}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * 一个一级分组：`<h3>` 标题 + 组内各行。
 *
 * ## 为什么定义在模块级而不是 `SettingsCard` 内部
 *
 * 早先它写在 `SettingsCard` 函数体里。那样**每次渲染都会创建新的组件类型**，
 * React 认为整棵子树是全新的，于是**卸载重建**每个分组——表现为：
 *
 * - 开关的切换动画消失（不是更新，是重建）；
 * - 点击开关后页面跳到顶部（DOM 节点被移除又插入，滚动位置丢失）。
 *
 * 组件定义在渲染过程中产生，是 React 里最典型的性能与状态 bug 来源。
 * 挪到模块级后，组件类型稳定，React 走正常的更新路径。
 * @param props - 分组标题、`aria-labelledby` 的锚点 id、是否在顶部画分隔线、组内各行。
 * @returns 一个分节（可能带前置分隔线）。
 */
function Section({ id, title, divider, gated = false, children }: {
  readonly id: string
  readonly title: string
  /**
   * 是否在本组上方画一条分隔线（第一组不画）。
   *
   * 线是**独立元素**而不是 `<section>` 的 `border-top`：`border` 属于某一个块，
   * 会让它的 padding 不对称，线就贴到上方那组的内容上（详见 CSS 的 `.rule` 注释）。
   *
   * 线自身 `margin: 0`，位置由两侧决定：上侧是上一行的 `padding-bottom: 12px`，
   * 下侧是本组标题的 `margin-top: 12px`（由 CSS 的 `.rule + .section > .heading`
   * 提供）。**那个相邻选择器依赖本组件把 `.rule` 放在 `<section>` 之前**，
   * 改结构时要一并检查。
   */
  readonly divider: boolean
  /**
   * 本组是否已无有效设置：只给 `<h3>` 追加 `.gated`，**不动 section 结构**。
   *
   * 标题灰化表达「这一组整体不生效」，不能因为部分行被锁就灰化。
   * 例如工具组总开关关闭时，「隐藏查看按钮」依然可操作，所以工具标题保持原色；
   * 高度组也有始终可用的应用范围下拉，同样不灰化。只有思考组会整体失效。
   */
  readonly gated?: boolean
  readonly children: ReactNode
}) {
  return (
    <>
      {divider && <div className={css.rule} role="presentation" />}
      <section className={css.section} aria-labelledby={id}>
        <h3 className={gated ? `${css.heading} ${css.gated}` : css.heading} id={id}>{title}</h3>
        {children}
      </section>
    </>
  )
}

/**
 * 渲染七个分组、十七个设置项。
 *
 * 没有卡片级标题：插件详情页顶部已经写着插件名和描述。
 *
 * 设置状态来自模块级 `settingsSource`（见 `settings.ts`），因此本卡片与
 * 渲染层的展开策略读的是**同一个**快照，不可能不一致。
 * @param props - 槽位运行时与 locale 座位。
 * @returns 设置卡片。
 */
export function SettingsCard({ t }: SettingsCardProps) {
  const settings = useAutoExpandSettings()
  const state = deriveSettingsCardState(settings)
  /**
   * 最近一次写入是否未被接受（Host 拒绝或传输异常）。
   *
   * 本卡片是**立即生效**的：没有「保存」按钮可以重试，所以失败必须当场
   * 用 `role="alert"` 说出来，不能静默停在乐观值上。下一次写入开始时清除。
   */
  const [saveFailed, setSaveFailed] = useState(false)
  /**
   * 本地写入序号：只有**最新一次**写入的失败才有资格报告错误。
   *
   * 与 `settings.ts` 的 `writeSeq` 同构。快速连点时 A、B 两次写入会先后
   * 结算；若 A 的失败晚于 B 的成功落地，无条件 `setSaveFailed(true)` 会让
   * 一个已经不成立的错误留在页面上。
   */
  const writeSeq = useRef(0)
  /**
   * 所有写入口的唯一通道。
   *
   * **必须 await**：`setAutoExpandSetting` 返回「Host 是否接受」，只有等它
   * 结算完才知道要不要报错。`writeOptimistic` 自身吞掉传输异常并返回
   * `false`，这里再兜一层 `try/catch`，保证任何拒绝/异常都变成可见提示，
   * 而不是未处理的 promise rejection。
   * @param field - 设置字段名。
   * @param value - 新值。
   * @returns 写入结算完成后 resolve（永不 reject）。
   */
  async function applySetting<Field extends keyof AutoExpandSettings>(
    field: Field,
    value: AutoExpandSettings[Field],
  ): Promise<void> {
    const seq = ++writeSeq.current
    setSaveFailed(false)
    let accepted = false
    try {
      accepted = await setAutoExpandSetting(field, value)
    } catch {
      accepted = false
    }
    // 过期的失败放手：更新的写入已经开始，它自己会对结果负责。
    if (!accepted && seq === writeSeq.current) setSaveFailed(true)
  }
  /** 分组标题的 `id` 前缀，用于 `aria-labelledby` 与 `<h3>` 的配对。 */
  const sectionId = useId()
  // 被总开关锁住的行（思考/工具/组级三维）共用这条说明。
  const gatedByWorkGroup = t('gatedByWorkGroup' as SettingsKey)
  /**
   * 不区分本层开关的锁定说明：操作组总开关、组级时机、组级条件三类原因。
   * @param gate - 锁定原因。
   * @returns 描述文本；未锁时为空串（调用方会回退到常规描述）。
   */
  const lockText = (gate: SelectRowState['gate']): string => {
    if (gate === 'workGroup') return gatedByWorkGroup
    if (gate === 'never') return t('gatedByNeverTiming' as SettingsKey)
    if (gate === 'no-manual-rows') return t('gatedByNoManualRows' as SettingsKey)
    return ''
  }
  /**
   * 时机行被锁时的描述：点名最近的那一层控制者。
   * @param gate - 锁定原因。
   * @param ownKey - 本层开关的说明文案键（只有 `own` 用得上）。
   * @returns 描述文本。
   */
  const timingText = (gate: SelectRowState['gate'], ownKey: SettingsKey): string =>
    gate === 'own' ? t(ownKey) : lockText(gate)
  // 两个下拉的选项**相同**：思考与工具都由操作组提供同样的两个坐标
  // （step 批次 / anchorSeq 操作），四个时机对两边都真实成立。
  /** 时机选项；顺序即 `COLLAPSE_TIMINGS`。两个下拉共用。 */
  const timingOptions = COLLAPSE_TIMINGS.map(id => ({
    id, label: t(TIMING_LABEL_KEYS[id]),
  }))
  // 新增的命令结果/上下文与提示行没有可见的「本条完成时」窗口：
  // 静态上下文出现即完成，命令正文也要等结算后才可展开。下拉只提供后三档。
  const rowTimingOptions = COLLAPSE_TIMINGS
    .filter(id => id !== 'self')
    .map(id => ({ id, label: t(TIMING_LABEL_KEYS[id]) }))
  /** 隐藏范围选项；顺序即 `INSPECT_BUTTON_HIDE_SCOPES`（从松到紧）。 */
  const scopeOptions = INSPECT_BUTTON_HIDE_SCOPES.map(id => ({
    id, label: t(SCOPE_LABEL_KEYS[id]),
  }))
  // 组级三维：选项顺序完全由共享常量决定，与 Host 存的枚举值同一来源。
  /** 组级收起时机选项；顺序即 `GROUP_COLLAPSE_TIMINGS`。 */
  const groupTimingOptions = GROUP_COLLAPSE_TIMINGS.map(id => ({
    id, label: t(GROUP_TIMING_LABEL_KEYS[id]),
  }))
  /** 组级收起条件选项；顺序即 `GROUP_COLLAPSE_CONDITIONS`。 */
  const groupConditionOptions = GROUP_COLLAPSE_CONDITIONS.map(id => ({
    id, label: t(GROUP_CONDITION_LABEL_KEYS[id]),
  }))
  /** 手动行处理选项；顺序即 `GROUP_MANUAL_ROW_POLICIES`。 */
  const manualRowPolicyOptions = GROUP_MANUAL_ROW_POLICIES.map(id => ({
    id, label: t(MANUAL_ROW_POLICY_LABEL_KEYS[id]),
  }))
  /** 高度应用范围选项；顺序即 `GROUP_HEIGHT_MODES`（off → auto-expand → all）。 */
  const heightModeOptions = GROUP_HEIGHT_MODES.map(id => ({
    id, label: t(HEIGHT_MODE_LABEL_KEYS[id]),
  }))
  /**
   * 高度值被应用范围锁住时的说明。
   *
   * 两种场景必须分开说：用户自己把范围关掉了，和范围依赖的总开关关了。
   * 同一句「高度值不生效」会让第二种场景的用户找不到原因。
   */
  const heightValueLockText = state.heightValueLockReason === 'mode-off'
    ? t('gatedByHeightModeOff' as SettingsKey)
    : state.heightValueLockReason === 'mode-auto-expand'
      ? t('gatedByHeightModeAutoExpand' as SettingsKey)
      : ''
  /**
   * 百分比框被锁时的说明：先报「不限制高度」（更直接），再报应用范围。
   * 与 `state.heightPercent.gate` 的优先级严格一致。
   */
  const heightPercentLockText = state.heightPercent.gate === 'unlimited'
    ? t('gatedByHeightUnlimited' as SettingsKey)
    : heightValueLockText
  return (
    <div className={css.stack}>
      {/* 保存失败提示：`role="alert"` 让屏幕阅读器立即播报，而不是只有
          视觉用户能看到的一行字。 */}
      {saveFailed && (
        <p className={css.saveError} role="alert">{t('saveFailed' as SettingsKey)}</p>
      )}
      <Section id={`${sectionId}-workgroup`} title={t('groupWorkGroup' as SettingsKey)} divider={false}>
        <SwitchRow
          title={t('workGroupTitle' as SettingsKey)}
          description={t('workGroupDesc' as SettingsKey)}
          checked={state.workGroup.checked}
          onChange={next => { void applySetting(GROUP_AUTO_EXPAND_FIELD, next) }}
          {...state.workGroup.locked ? { locked: { hint: gatedByWorkGroup } } : {}}
        />
        {/* 组级三维：总开关之后按「时机 → 条件 → 手动行处理」排列，
            与门控层级一致（设计文档 §7.1）。三行都只读设置值、不缓存副本，
            因此锁定时显示的一定是用户的真实选择。 */}
        <SelectRow
          title={t('groupTimingTitle' as SettingsKey)}
          description={state.groupTiming.gate === 'none'
            ? t('groupTimingDesc' as SettingsKey)
            : lockText(state.groupTiming.gate)}
          value={settings.groupCollapseTiming}
          options={groupTimingOptions}
          onChange={next => { void applySetting(GROUP_COLLAPSE_TIMING_FIELD, next) }}
          {...state.groupTiming.locked
            ? { locked: { hint: lockText(state.groupTiming.gate) } }
            : {}}
        />
        <SelectRow
          title={t('groupConditionTitle' as SettingsKey)}
          description={state.groupCondition.gate === 'none'
            ? t('groupConditionDesc' as SettingsKey)
            : lockText(state.groupCondition.gate)}
          value={settings.groupCollapseCondition}
          options={groupConditionOptions}
          onChange={next => { void applySetting(GROUP_COLLAPSE_CONDITION_FIELD, next) }}
          {...state.groupCondition.locked
            ? { locked: { hint: lockText(state.groupCondition.gate) } }
            : {}}
        />
        <SelectRow
          title={t('manualRowPolicyTitle' as SettingsKey)}
          description={state.manualRowPolicy.gate === 'none'
            ? t('manualRowPolicyDesc' as SettingsKey)
            : lockText(state.manualRowPolicy.gate)}
          value={settings.groupManualRowPolicy}
          options={manualRowPolicyOptions}
          onChange={next => { void applySetting(GROUP_MANUAL_ROW_POLICY_FIELD, next) }}
          {...state.manualRowPolicy.locked
            ? { locked: { hint: lockText(state.manualRowPolicy.gate) } }
            : {}}
        />
      </Section>

      <Section
        id={`${sectionId}-reasoning`}
        title={t('groupReasoning' as SettingsKey)}
        divider
        gated={state.reasoning.locked}
      >
        <SwitchRow
          title={t('reasoningTitle' as SettingsKey)}
          description={state.reasoning.gatedText ? gatedByWorkGroup : t('reasoningDesc' as SettingsKey)}
          checked={state.reasoning.checked}
          onChange={next => { void applySetting(REASONING_AUTO_EXPAND_FIELD, next) }}
          {...state.reasoning.locked ? { locked: { hint: gatedByWorkGroup } } : {}}
        />
        <SelectRow
          title={t('reasoningTimingTitle' as SettingsKey)}
          description={state.reasoningTiming.gate === 'none'
            ? t('reasoningTimingDesc' as SettingsKey)
            : timingText(state.reasoningTiming.gate, 'gatedByReasoning')}
          value={settings.reasoningCollapseTiming}
          options={timingOptions}
          onChange={next => { void applySetting(REASONING_COLLAPSE_TIMING_FIELD, next) }}
          {...state.reasoningTiming.locked
            ? { locked: { hint: timingText(state.reasoningTiming.gate, 'gatedByReasoning') } }
            : {}}
        />
      </Section>

      <Section
        id={`${sectionId}-tool`}
        title={t('groupTool' as SettingsKey)}
        divider
      >
        <SwitchRow
          title={t('toolTitle' as SettingsKey)}
          description={state.tool.gatedText ? gatedByWorkGroup : t('toolDesc' as SettingsKey)}
          checked={state.tool.checked}
          onChange={next => { void applySetting(TOOL_AUTO_EXPAND_FIELD, next) }}
          {...state.tool.locked ? { locked: { hint: gatedByWorkGroup } } : {}}
        />
        <SelectRow
          title={t('toolTimingTitle' as SettingsKey)}
          description={state.toolTiming.gate === 'none'
            ? t('toolTimingDesc' as SettingsKey)
            : timingText(state.toolTiming.gate, 'gatedByTool')}
          value={settings.toolCollapseTiming}
          options={timingOptions}
          onChange={next => { void applySetting(TOOL_COLLAPSE_TIMING_FIELD, next) }}
          {...state.toolTiming.locked
            ? { locked: { hint: timingText(state.toolTiming.gate, 'gatedByTool') } }
            : {}}
        />
        {/* P9：查看按钮的隐藏范围。它只影响工具行，因此归在「工具」组。
            **永不锁死**（独立设置）。 */}
        <SelectRow
          title={t('inspectScopeTitle' as SettingsKey)}
          description={scopeDescription(settings.inspectButtonHideScope, state.inspectScopeIdle, t)}
          value={settings.inspectButtonHideScope}
          options={scopeOptions}
          onChange={next => { void applySetting(INSPECT_BUTTON_HIDE_SCOPE_FIELD, next) }}
        />
      </Section>

      <Section
        id={`${sectionId}-command`}
        title={t('groupCommand' as SettingsKey)}
        divider
        gated={state.command.locked}
      >
        <SwitchRow
          title={t('commandTitle' as SettingsKey)}
          description={state.command.gatedText ? gatedByWorkGroup : t('commandDesc' as SettingsKey)}
          checked={state.command.checked}
          onChange={next => { void applySetting(COMMAND_AUTO_EXPAND_FIELD, next) }}
          {...state.command.locked ? { locked: { hint: gatedByWorkGroup } } : {}}
        />
        <SelectRow
          title={t('commandTimingTitle' as SettingsKey)}
          description={state.commandTiming.gate === 'none'
            ? t('commandTimingDesc' as SettingsKey)
            : timingText(state.commandTiming.gate, 'gatedByCommand')}
          value={settings.commandCollapseTiming}
          options={rowTimingOptions}
          onChange={next => { void applySetting(COMMAND_COLLAPSE_TIMING_FIELD, next) }}
          {...state.commandTiming.locked
            ? { locked: { hint: timingText(state.commandTiming.gate, 'gatedByCommand') } }
            : {}}
        />
      </Section>

      <Section
        id={`${sectionId}-context`}
        title={t('groupContext' as SettingsKey)}
        divider
        gated={state.context.locked}
      >
        <SwitchRow
          title={t('contextTitle' as SettingsKey)}
          description={state.context.gatedText ? gatedByWorkGroup : t('contextDesc' as SettingsKey)}
          checked={state.context.checked}
          onChange={next => { void applySetting(CONTEXT_AUTO_EXPAND_FIELD, next) }}
          {...state.context.locked ? { locked: { hint: gatedByWorkGroup } } : {}}
        />
        <SelectRow
          title={t('contextTimingTitle' as SettingsKey)}
          description={state.contextTiming.gate === 'none'
            ? t('contextTimingDesc' as SettingsKey)
            : timingText(state.contextTiming.gate, 'gatedByContext')}
          value={settings.contextCollapseTiming}
          options={rowTimingOptions}
          onChange={next => { void applySetting(CONTEXT_COLLAPSE_TIMING_FIELD, next) }}
          {...state.contextTiming.locked
            ? { locked: { hint: timingText(state.contextTiming.gate, 'gatedByContext') } }
            : {}}
        />
      </Section>

      <Section
        id={`${sectionId}-turn-notice`}
        title={t('groupTurnNotice' as SettingsKey)}
        divider
      >
        <SwitchRow
          title={t('turnNoticeTitle' as SettingsKey)}
          description={t('turnNoticeDesc' as SettingsKey)}
          checked={state.turnNotice.checked}
          onChange={next => { void applySetting(TURN_NOTICE_AUTO_EXPAND_FIELD, next) }}
        />
      </Section>

      {/* 高度组**不因总开关灰化**：应用范围下拉始终有意义，所以标题保持原色。 */}
      <Section id={`${sectionId}-height`} title={t('groupHeight' as SettingsKey)} divider>
        {/* 顺序严格为「应用范围 → 百分比 → 不限制高度」：先决定这套高度
            应用到哪些组，再给值，最后决定是否无上限。范围下拉永不传 locked，
            是用户把下面两行从锁定状态里救回来的入口。 */}
        <SelectRow
          title={t('heightModeTitle' as SettingsKey)}
          description={t('heightModeDesc' as SettingsKey)}
          value={settings.groupHeightMode}
          options={heightModeOptions}
          onChange={next => { void applySetting(GROUP_HEIGHT_MODE_FIELD, next) }}
        />
        <NumberRow
          title={t('heightPercentTitle' as SettingsKey)}
          fieldId={`${sectionId}-height-percent`}
          description={state.heightPercent.gate === 'none'
            ? t('heightPercentDesc' as SettingsKey)
            : heightPercentLockText}
          value={settings.groupHeightPercent}
          warning={t('heightPercentTooSmall' as SettingsKey)}
          notNumberLabel={t('heightPercentNotNumber' as SettingsKey)}
          negativeLabel={t('heightPercentNegative' as SettingsKey)}
          tooLargeLabel={t('heightPercentTooLarge' as SettingsKey)}
          overriddenLabel={t('heightOverridden' as SettingsKey)}
          resetLabel={t('heightReset' as SettingsKey)}
          onCommit={next => { void applySetting(GROUP_HEIGHT_PERCENT_FIELD, next) }}
          {...state.heightPercent.locked
            ? { locked: { hint: heightPercentLockText } }
            : {}}
        />
        {/* 「不限制高度」只在应用范围没有生效窗口时锁：锁定时保留 checked
            原值，用户改回 `all` 后之前的选择应原样回来。 */}
        <SwitchRow
          title={t('heightUnlimitedTitle' as SettingsKey)}
          description={state.heightUnlimited.locked
            ? heightValueLockText
            : t('heightUnlimitedDesc' as SettingsKey)}
          checked={state.heightUnlimited.checked}
          onChange={next => { void applySetting(GROUP_HEIGHT_UNLIMITED_FIELD, next) }}
          {...state.heightUnlimited.locked
            ? { locked: { hint: heightValueLockText } }
            : {}}
        />
      </Section>
    </div>
  )
}

/**
 * 选一条说明文案。
 *
 * 只有「运行中隐藏」才需要额外解释：它依赖自动展开，开关一关就没有「运行中」
 * 可言，此时该档等同于「不隐藏」。其余两档与开关无关，用基础说明即可。
 * @param scope - 当前档位。
 * @param idle - 「运行中」档失效的原因。
 * @param t - 本地化函数。
 * @returns 说明文案。
 */
function scopeDescription(
  scope: InspectButtonHideScope,
  idle: 'none' | 'workGroup' | 'own',
  t: (key: SettingsKey) => string,
): string {
  if (scope !== 'current') return t('inspectScopeDesc')
  if (idle === 'workGroup') return t('inspectScopeDescCurrentWorkGroupOff')
  if (idle === 'own') return t('inspectScopeDescCurrentToolOff')
  return t('inspectScopeDescCurrent')
}
