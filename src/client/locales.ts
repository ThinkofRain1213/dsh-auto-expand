/**
 * 设置卡片与插件元数据的本地化文案。
 *
 * 命名空间 `autoExpand` 由本插件注册，只服务设置卡片；插件页的标题与描述
 * 走 `locale/*.json` 的 `meta` 字段（由 Plugin Manager 直接读取）。
 *
 * ## 术语（2026-10-23 统一）
 *
 * UI 文案里只用这四个词，且各有确定所指：
 *
 * | 词 | 指什么 | 例子 |
 * |---|---|---|
 * | **本条** | 当前这一行 | 「本条完成时」 |
 * | **操作** | 操作组里的一个节点（一次工具调用 / 一次模型输出） | 「下一条操作出现时」 |
 * | **批次** | 一次模型输出派发的全部操作 | 「下一批操作出现时」 |
 * | **操作组** | 当前轮里连续的一段工作过程 | 「随操作组收起」 |
 *
 * 「节点 / node」是底层实现叫法，**不进 UI 文案**——它在前端语境里同时被用来
 * 指 DOM 节点、AST 节点、Chat Node，读者无从分辨。设计文档与代码注释仍用
 * 「节点」，因为它们需要与上游源码的 `ChatNode` 对齐。
 *
 * 其它约定：
 * - 中文一律「操作组」，英文一律 `process group`；
 * - 三个开关的标题动词统一为「自动展开」/ `Auto-expand`；
 * - 时机的四个选项，思考与工具**共用同一套文案**。
 *
 * ## 上游契约（`@deepseek-ai/dsh-client-ui-slots@0.3.0-rc.4`，commit 22a53e17f6）
 *
 * `LocaleNamespaceMap` 词法上声明在 `@deepseek-ai/dsh-client-ui-slots/client`
 * （`ui-slots/src/client/index.ts:39`，入口模块直接声明而不经 re-export，才能被
 * `declare module` 合并）。rc.4 把仓库内所有增强目标从包根迁到 `/client`：
 * `ui-slots` 自己的测试 `module-augmentation.client.spec.ts` 明确只在 `/client`
 * 上做 `SlotMap` 增强，`locale/src/client/index.ts` 对 `LocaleNamespaceMap.common`
 * 的增强也已改为 `/client`。本文件因此只增强 `/client`（见文件末尾）。
 * 文案键与 `SETTINGS_NS` 不涉及上游 rc.4 变更。
 */
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'

/** 设置卡片的 locale 命名空间。 */
export const SETTINGS_NS = 'autoExpand'

/** 中文文案。 */
export const zh = {
  workGroupTitle: '自动展开操作组',
  // 总开关的描述**不得写死收起时机**：时机可选「本轮回答完成时」与
  // 「不自动收起」，写死「结束后自动收起」时三种取值里有两种与描述矛盾
  // （Task 2 审查路由的 spec 缺口）。这里只说明「会收起」与「时机在下方」。
  workGroupDesc: '当前运行的一轮里，操作组默认展开，并按下方收起时机自动收起。',
  // 组级收起三维：总开关之后依次是「时机 → 条件 → 手动行处理」，
  // 与门控层级一致。选项顺序由 shared/group-collapse.ts 的常量决定。
  groupTimingTitle: '操作组收起时机',
  // 描述同样必须与三个选项都相容：不能写「每个操作组结束后，是否…」，
  // 那会把 `turn` / `never` 读成「仍是按组结束」。中性说法是「什么时候」。
  groupTimingDesc: '操作组什么时候自动收起。',
  groupTimingGroup: '每个操作组结束时',
  groupTimingTurn: '本轮回答完成时',
  groupTimingNever: '不自动收起',
  groupConditionTitle: '操作组收起条件',
  groupConditionDesc: '到达收起时机后，组内仍有手动展开的行时是否仍收起。',
  groupConditionAlways: '总是允许',
  groupConditionNoManualRows: '仅在没有手动展开行时',
  manualRowPolicyTitle: '实际收起时，手动展开行',
  manualRowPolicyDesc: '组真正收起时，对手动展开的行如何处理。',
  manualRowPolicyCollapse: '一并收起',
  manualRowPolicyPreserve: '保留展开状态',
  reasoningTitle: '自动展开思考过程',
  reasoningDesc: '思考内容默认展开；按下方时机自动折叠。',
  toolTitle: '自动展开工具结果',
  toolDesc: '工具调用的结果默认展开；按下方时机自动折叠。',
  commandTitle: '自动展开命令结果',
  commandDesc: '操作组内的多行命令结果、/team 与压缩进度错误默认展开；按下方时机自动折叠。',
  commandTimingTitle: '命令结果收起时机',
  commandTimingDesc: '这条命令结果什么时候收起。',
  contextTitle: '自动展开上下文与提示',
  contextDesc: '开启后，上下文注入、系统提示词及其更新默认展开；按下方时机自动折叠。',
  contextTimingTitle: '上下文与提示收起时机',
  contextTimingDesc: '这些上下文与提示行什么时候收起。',
  turnNoticeTitle: '自动展开当前轮提示',
  turnNoticeDesc: '当前活跃轮的唤醒提示与模型重试状态默认展开；历史轮保持折叠，没有单独的收起时机。',
  // 思考/工具开关关闭时替换对应描述的文案。它点名**控制者**，这样灰掉的
  // 开关不会读作坏掉的开关（DPG 同款做法，见 spec/SETTINGS-SPEC.md 第 7.3 节）。
  //
  // ⚠️ 这条文案里嵌着 `workGroupTitle` 的原文：改标题必须同步改这里，
  // 否则界面会显示一个已经不存在的开关名。
  //
  // 键名用 `gatedByWorkGroup` 而非 `reasoningGated`：现在被多行共用
  // （思考/工具/组级三维都受总开关门控）。
  reasoningTimingTitle: '思考收起时机',
  reasoningTimingDesc: '这条思考什么时候收起。',
  toolTimingTitle: '工具收起时机',
  toolTimingDesc: '这条工具结果什么时候收起。',
  // 时机选项。下拉里**不含「关闭」**——关闭是上面那个 Switch 的职责。
  // 顺序即 `COLLAPSE_TIMINGS` 的展示顺序 = 收起由早到晚。
  //
  // 四个选项对思考与工具**完全相同**：两者都由操作组提供同样的两个坐标，
  // 四个时机的语义在两边逐字一致（见 collapse-timing.ts 头部）。
  timingSelf: '本条完成时',
  timingNextCall: '下一条操作出现时',
  timingNextNode: '下一批操作出现时',
  // 行级 `group` 时机：指该行所属操作组的生命周期结束，而非视觉收起动作。
  // 新增组级时机后，「随操作组收起」会被误读成新设置的收起动作。
  timingGroup: '所属操作组结束时',
  // P9：查看按钮的隐藏范围。三档从松到紧，「不隐藏」是默认值 = 行为不变。
  //
  // 「运行中隐藏」的判据是「这一行按**收起时机**是否还展开着」，不是「操作组
  // 是否 closed」。它依赖自动展开：工具行开关或操作组开关关掉时没有「运行中」
  // 可言，该档等同于「不隐藏」——那两条专门的说明文案见下。
  inspectScopeTitle: '隐藏查看按钮',
  inspectScopeDesc: '只影响工具行，思考行没有这个按钮。',
  inspectScopeDescCurrent: '只影响工具行。工具行收起后不再控制，交回官方默认行为。',
  inspectScopeDescCurrentWorkGroupOff: '「运行中」依赖操作组自动展开，当前已关闭；选此档等同于「不隐藏」。',
  inspectScopeDescCurrentToolOff: '「运行中」依赖工具行自动展开，当前已关闭；选此档等同于「不隐藏」。',
  inspectScopeOff: '不隐藏',
  inspectScopeCurrent: '仅运行中隐藏',
  inspectScopeAll: '全部隐藏',
  gatedByWorkGroup: '由「自动展开操作组」控制，现已关闭',
  gatedByReasoning: '由「自动展开思考过程」控制，现已关闭',
  gatedByTool: '由「自动展开工具结果」控制，现已关闭',
  gatedByCommand: '由「自动展开命令结果」控制，现已关闭',
  gatedByContext: '由「自动展开上下文与提示」控制，现已关闭',
  // 组级三维的两种上层锁定原因：必须说清「为什么这一项没有意义」，
  // 否则灰掉的下拉只会被读成坏掉的控件（设计文档 §7.2）。
  //
  // `gatedByNeverTiming` 由「收起条件」与「手动行处理」**两行共用**，所以
  // 说明必须与位置无关：点名那两项本身，不用「此项」「下面一项」这类
  // 依赖渲染顺序的说法（同一段文字在两行里各出现一次）。
  gatedByNeverTiming: '收起时机为「不自动收起」，没有收起事件，收起条件与手动行处理两项都无意义',
  gatedByNoManualRows: '收起条件为「仅在没有手动展开行时」，真正收起时必无手动行，此项无意义',
  heightUnlimitedTitle: '不限制高度',
  // 百分比现在排在开关**之前**，所以描述里不能说「下面的百分比」。
  heightUnlimitedDesc: '操作组内容全部展开，随对话滚动；开启时百分比不生效。',
  heightPercentTitle: '展开高度（%）',
  heightPercentDesc: '按官方高度的百分比缩放；100 等于官方默认。',
  heightPercentTooSmall: '高度过小，内容几乎不可见',
  heightPercentNotNumber: '请填数字',
  heightPercentNegative: '请填非负数',
  // 1e308 是**有限数**，但派生乘法会溢出成 Infinity（无效 CSS）。
  // 说「请填数字」是错的，必须单独说「过大」。
  heightPercentTooLarge: '数值过大，无法生成有效高度',
  heightOverridden: '已覆盖',
  heightReset: '恢复默认',
  // 三档应用范围取代旧的「历史轮次也应用」布尔。选项顺序由
  // `GROUP_HEIGHT_MODES` 决定，这里只给标签；中文名与设计文档 §4 逐字一致。
  heightModeTitle: '自定义高度应用范围',
  heightModeDesc: '自定义高度应用到哪些操作组；高度值由下方两项决定。',
  heightModeOff: '关闭自定义高度',
  heightModeAutoExpand: '仅自动展开',
  heightModeAll: '全部应用',
  gatedByHeightUnlimited: '「不限制高度」已开启，百分比不生效',
  // 高度值被范围锁住的两种场景：用户自己关掉范围，或范围依赖的总开关关了。
  // 同一句「不生效」会让第二种场景的用户找不到原因。
  gatedByHeightModeOff: '「自定义高度应用范围」为「关闭自定义高度」，高度值不生效',
  gatedByHeightModeAutoExpand: '「自动展开操作组」已关闭，范围「仅自动展开」没有生效窗口，高度值暂不生效',
  // 卡片级保存失败提示。写入是**立即生效**的：Host 拒绝或传输异常时没有
  // 官方表单的「保存」按钮可以重试，只能在这里说明「这次修改没有落地」。
  saveFailed: '设置未能保存，请重试',
  groupWorkGroup: '操作组',
  groupReasoning: '思考',
  groupTool: '工具',
  groupCommand: '命令结果',
  groupContext: '上下文与提示',
  groupTurnNotice: '当前轮提示',
  groupHeight: '高度',
} as const

/** 英文文案。 */
export const en = {
  workGroupTitle: 'Auto-expand process groups',
  // 与中文同步：只说明「会收起」与「时机在下方」，不写死任何一种时机。
  workGroupDesc: 'Show each process group in the running turn; it folds at the collapse timing set below.',
  groupTimingTitle: 'Process group collapse timing',
  groupTimingDesc: 'When process groups collapse automatically.',
  groupTimingGroup: 'When each process group ends',
  groupTimingTurn: 'When the turn completes',
  groupTimingNever: 'Never collapse automatically',
  groupConditionTitle: 'Process group collapse condition',
  groupConditionDesc: 'Whether a group still collapses when it holds rows you expanded manually.',
  groupConditionAlways: 'Always allow',
  groupConditionNoManualRows: 'Only when no manually expanded rows',
  manualRowPolicyTitle: 'Manually expanded rows on collapse',
  manualRowPolicyDesc: 'How rows you expanded manually are handled when the group actually collapses.',
  manualRowPolicyCollapse: 'Collapse them too',
  manualRowPolicyPreserve: 'Keep them expanded',
  reasoningTitle: 'Auto-expand reasoning',
  reasoningDesc: 'Show reasoning by default; fold it at the timing below.',
  toolTitle: 'Auto-expand tool results',
  toolDesc: 'Show tool results by default; fold them at the timing below.',
  commandTitle: 'Auto-expand command results',
  commandDesc: 'Multiline command output, /team results, and compaction errors inside a process group expand by default; they fold at the timing below.',
  commandTimingTitle: 'Command result collapse timing',
  commandTimingDesc: 'When this command result row folds.',
  contextTitle: 'Auto-expand context & prompts',
  contextDesc: 'When enabled, context injections, system prompts, and prompt updates expand by default; they fold at the timing below.',
  contextTimingTitle: 'Context & prompt collapse timing',
  contextTimingDesc: 'When these context and prompt rows fold.',
  turnNoticeTitle: 'Auto-expand current-turn notices',
  turnNoticeDesc: 'Wake-up notices and model retries in the active turn expand by default; older turns stay folded, with no separate collapse timing.',
  reasoningTimingTitle: 'Reasoning collapse timing',
  reasoningTimingDesc: 'When this reasoning row folds.',
  toolTimingTitle: 'Tool collapse timing',
  toolTimingDesc: 'When this tool row folds.',
  timingSelf: 'When this row finishes',
  timingNextCall: 'When the next operation appears',
  timingNextNode: 'When the next batch appears',
  timingGroup: 'When its process group ends',
  inspectScopeTitle: 'Hide the Inspect button',
  inspectScopeDesc: 'Only affects tool rows — reasoning rows have no such button.',
  inspectScopeDescCurrent: 'Only affects tool rows. Once a row folds, the plugin stops controlling it and official behavior returns.',
  inspectScopeDescCurrentWorkGroupOff: '"While running" needs auto-expanded process groups, which are off. This option currently behaves like "Do not hide".',
  inspectScopeDescCurrentToolOff: '"While running" needs auto-expanded tool rows, which are off. This option currently behaves like "Do not hide".',
  inspectScopeOff: 'Do not hide',
  inspectScopeCurrent: 'While running',
  inspectScopeAll: 'Always',
  gatedByWorkGroup: 'Controlled by "Auto-expand process groups"; currently off',
  gatedByReasoning: 'Controlled by "Auto-expand reasoning"; currently off',
  gatedByTool: 'Controlled by "Auto-expand tool results"; currently off',
  gatedByCommand: 'Controlled by "Auto-expand command results"; currently off',
  gatedByContext: 'Controlled by "Auto-expand context & prompts"; currently off',
  gatedByNeverTiming: 'Collapse timing is "Never collapse automatically", so there is no collapse event and both the collapse condition and the manual-row handling have no effect',
  gatedByNoManualRows: 'Collapse condition is "Only when no manually expanded rows", so no manual rows exist when the group actually collapses and this setting has no effect',
  heightUnlimitedTitle: 'No height limit',
  // The percentage now sits **above** this switch, so it cannot say "below".
  heightUnlimitedDesc: 'Show the whole group, scrolling with the conversation; the percentage is ignored.',
  heightPercentTitle: 'Expanded height (%)',
  heightPercentDesc: 'A percentage of the official height; 100 equals the official default.',
  heightPercentTooSmall: 'Too small — content is barely visible',
  heightPercentNotNumber: 'Enter a number',
  heightPercentNegative: 'Enter a non-negative number',
  heightPercentTooLarge: 'Too large to produce a valid height',
  heightOverridden: 'Overridden',
  heightReset: 'Reset',
  heightModeTitle: 'Custom height scope',
  heightModeDesc: 'Which process groups use the custom height; the values below decide the height itself.',
  heightModeOff: 'Turn off custom height',
  heightModeAutoExpand: 'Auto-expanded only',
  heightModeAll: 'All groups',
  gatedByHeightUnlimited: '"No height limit" is on, so the percentage has no effect',
  gatedByHeightModeOff: 'Custom height scope is "Turn off custom height", so the height values have no effect',
  gatedByHeightModeAutoExpand: '"Auto-expand process groups" is off, so the "Auto-expanded only" scope has no window and the height values have no effect yet',
  saveFailed: 'The setting could not be saved; try again',
  groupWorkGroup: 'Process group',
  groupReasoning: 'Reasoning',
  groupTool: 'Tools',
  groupCommand: 'Command results',
  groupContext: 'Context & prompts',
  groupTurnNotice: 'Current-turn notices',
  groupHeight: 'Height',
} as const satisfies Record<SettingsKey, string>

/** 本命名空间的文案键。 */
export type SettingsKey = keyof typeof zh

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** 本插件设置卡片的文案。 */
    autoExpand: SettingsKey
  }
}
