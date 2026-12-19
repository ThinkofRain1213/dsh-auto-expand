/**
 * 上游克隆清单 —— 漂移检测的唯一事实源。
 *
 * 本插件用「整份克隆官方组件 + 原地替换 component」的方式接管渲染，因此
 * 上游一旦改动，克隆就会**静默**偏离。这份清单把每个克隆文件指回它的上游
 * 出处，配合 `record-upstream.mjs` / `check-drift.mjs` 使用：
 *
 *   pnpm drift           # 检查上游是否变了（DSH 升级后第一件事）
 *   pnpm drift:record    # 人工确认克隆已对齐后，刷新记录
 *
 * ## kind 的含义
 *
 * - `verbatim`：整份克隆，只改了头部注释说明的地方。上游变化 = 必须逐行重新
 *   对照（可能漏掉了新分支，这正是 P4 事故的成因）。
 * - `partial`：只摘取上游文件的一部分，或重新实现其中最少的逻辑。上游变化 =
 *   需人工复核被摘取的片段，不必然需要改代码。
 *
 * ## 清单覆盖什么
 *
 * 除了整份克隆，本插件还**按官方契约重实现**了一些最小逻辑（例如
 * `slot-declarations.ts` 只保留 `plugins.bundle.config` 一个槽位声明、
 * `AutoToolCallTree.tsx` 只包裹官方 `ToolCallTree`）。这些文件同样依赖上游
 * 的文件形状与私有实现细节，上游一改就可能静默失效，因此也登记为 `partial`。
 *
 * 新增克隆/重实现文件时**必须**在这里加一条，否则漂移检测看不到它。
 *
 * ## 来源格式
 *
 * `sources` 用 `<包短名>:<源码根内相对路径>` 表示；同一个本地文件可能有多个
 * 上游来源（摘取多处拼成）。解析与校验统一走 {@link normalizeSource}：
 * 未知短名、原型键、绝对路径、`..`、缺冒号都会**受控失败**，不会静默通过。
 */
import { join } from 'node:path'

/** 上游包与其源码根（相对 checkout 根目录）。 */
export const PACKAGES = {
  '@deepseek-ai/dsh-client-ui-chat': {
    version: '0.3.0-rc.4',
    sourceRoot: 'packages/client/ui-chat/src/client',
  },
  '@deepseek-ai/dsh-client-ui-conversation': {
    version: '0.3.0-rc.4',
    sourceRoot: 'packages/client/ui-conversation/src/client',
  },
  // ── 插件实际依赖、但只重实现最小契约的官方包 ──────────────────────────
  // 这些包不整份克隆，但本地重实现与官方文件的形状/私有实现绑定：
  // 上游一改，包裹层或类型镜像就可能静默失效。登记版本与源码根后，
  // `pnpm drift` 会在升级时把它们一并报出来。
  '@deepseek-ai/dsh-client-ui-tool': {
    version: '0.3.0-rc.4',
    sourceRoot: 'packages/client/ui-tool/src/client',
  },
  '@deepseek-ai/dsh-client-ui-slots': {
    version: '0.3.0-rc.4',
    sourceRoot: 'packages/client/ui-slots/src/client',
  },
  '@deepseek-ai/dsh-client-ui-settings': {
    version: '0.3.0-rc.4',
    sourceRoot: 'packages/client/ui-settings/src/client',
  },
  '@deepseek-ai/dsh-client-ui-plugin-manager': {
    version: '0.3.0-rc.4',
    sourceRoot: 'packages/client/ui-plugin-manager/src/client',
  },
  '@deepseek-ai/dsh-client-ui-primitives': {
    version: '0.3.0-rc.4',
    sourceRoot: 'packages/client/ui-primitives/src/client',
  },
  // `client-services.d.ts` 镜像的 `LocaleService.register(ns, dicts)` 上游声明。
  // 它不是 ui-settings 的一部分：真实实现在 locale 包的 client/index.ts
  // （`LocaleRuntime.register` 的两个重载）。
  '@deepseek-ai/dsh-client-locale': {
    version: '0.3.0-rc.4',
    sourceRoot: 'packages/client/locale/src/client',
  },
  // ── 行级披露补齐新增的克隆来源 ─────────────────────────────────────
  '@deepseek-ai/dsh-client-ui-skill': {
    version: '0.3.0-rc.4',
    sourceRoot: 'packages/client/ui-skill/src/client',
  },
  '@deepseek-ai/dsh-client-ui-deliverables': {
    version: '0.3.0-rc.4',
    sourceRoot: 'packages/client/ui-deliverables/src/client',
  },
  '@deepseek-ai/dsh-client-ui-agent-team': {
    version: '0.3.0-rc.4',
    sourceRoot: 'packages/client/ui-agent-team/src/client',
  },
  '@deepseek-ai/dsh-client-ui-cordis': {
    version: '0.3.0-rc.4',
    sourceRoot: 'packages/extensions/ui-cordis/src/client',
  },
}

/** 记录的上游 commit（= 克隆时对照的 checkout HEAD）。 */
export const UPSTREAM_COMMIT = '22a53e17f6'

/**
 * 每个克隆文件的上游出处。
 *
 * `sources` 用 `<包短名>:<源码根内相对路径>` 表示；同一个本地文件可能有多个
 * 上游来源（摘取多处拼成）。
 */
export const ENTRIES = [
  // ── assistant 层（P3：思考块）────────────────────────────────────────
  {
    local: 'src/client/assistant/AutoAssistantMarkdown.tsx',
    sources: ['ui-chat:chat/AssistantMarkdown.tsx'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/assistant/AutoAssistantMarkdown.module.css',
    sources: ['ui-chat:chat/AssistantMarkdown.module.css'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/assistant/AutoAssistantNodeView.tsx',
    sources: ['ui-chat:chat/AssistantNodeView.tsx'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/assistant/AutoReasoningRow.tsx',
    sources: ['ui-chat:chat/ReasoningRow.tsx'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/assistant/AutoReasoningRow.module.css',
    sources: ['ui-chat:chat/ReasoningRow.module.css'],
    kind: 'verbatim',
  },
  {
    // rc.1 新增：剥离 `<signature>` 协议块。整份克隆，未改动。
    local: 'src/client/assistant/reasoning-text.ts',
    sources: ['ui-chat:reasoning-text.ts'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/assistant/markdown-labels.ts',
    sources: ['ui-chat:markdown-labels.ts'],
    kind: 'verbatim',
  },

  // ── flow 层（P2：group body）────────────────────────────────────────
  {
    local: 'src/client/flow/AutoFlow.tsx',
    sources: ['ui-chat:chat/ChatFlow.tsx'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/flow/AutoGroupSeat.tsx',
    sources: ['ui-chat:chat/ChatGroupSeat.tsx'],
    // 五处改动（见文件头部清单）：自动展开、滚动定位、GroupOpenContext、
    // realign 解构、body 内联 style（自定义高度）。
    kind: 'verbatim',
  },
  {
    local: 'src/client/flow/AutoGroupSeat.module.css',
    sources: ['ui-chat:chat/ChatGroupSeat.module.css'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/flow/AutoNodeSeat.tsx',
    sources: ['ui-chat:chat/ChatNodeSeat.tsx'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/flow/accessibility.module.css',
    sources: ['ui-chat:chat/accessibility.module.css'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/flow/use-process-scroll.ts',
    sources: ['ui-chat:chat/use-process-scroll.ts'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/flow/use-scroll-follow.ts',
    sources: ['ui-chat:chat/use-scroll-follow.ts'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/flow/use-calendar-day.ts',
    sources: ['ui-chat:chat/use-calendar-day.ts'],
    kind: 'verbatim',
  },

  // ── 消息外壳 ────────────────────────────────────────────────────────
  {
    local: 'src/client/flow/message-chrome.ts',
    sources: ['ui-chat:chat/message-chrome.ts'],
    // 未克隆 `formatTokensPerSecond`（全仓无引用）；`formatRunDuration` 与
    // `LIVE_RUN_CLOCK_INTERVAL_MS` 挪到了 flow-utils。
    kind: 'partial',
  },
  {
    local: 'src/client/flow/RunningStatus.tsx',
    sources: ['ui-chat:chat/RunningStatus.tsx'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/flow/RunningWhaleTail.tsx',
    sources: ['ui-chat:chat/RunningWhaleTail.tsx'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/flow/PendingIconActions.tsx',
    sources: ['ui-chat:chat/MessageIconActions.tsx'],
    // 裁掉了 branch / `[data-unavailable]` / extraActions / usageAction。
    // pending 气泡只传 `clock="start"`（MessageItem.tsx:234/287），
    // 因此这些分支在本插件这条路径上不可达——但上游新增分支时要复核。
    kind: 'partial',
  },

  // ── 部分摘取 / 重实现 ───────────────────────────────────────────────
  {
    local: 'src/client/flow/pending-bubbles.tsx',
    sources: ['ui-chat:chat/MessageItem.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/flow/pending-bubbles.module.css',
    sources: ['ui-chat:chat/MessageItem.module.css', 'ui-chat:chat/MessageIconActions.module.css'],
    kind: 'partial',
  },
  {
    local: 'src/client/flow/chat-flow.module.css',
    sources: ['ui-chat:chat/ChatView.module.css'],
    kind: 'partial',
  },
  {
    local: 'src/client/flow/flow-utils.ts',
    sources: [
      'ui-chat:chat/render-entry.ts',
      'ui-chat:chat/flow-motion.ts',
      'ui-chat:chat/step-process.ts',
      'ui-chat:chat/message-chrome.ts',
    ],
    kind: 'partial',
  },
  {
    local: 'src/client/contract/chat-contract.ts',
    sources: [
      'ui-chat:contract/group-tree.ts',
      'ui-chat:contract/turn-process.ts',
      'ui-chat:stores.ts',
      // rc.1 新增：`hasAssistantReplyContent`，决定 foldedReplies='all' 时
      // 哪些助理行留在折叠之外。漏登记会让上游改动被静默吞掉。
      'ui-chat:contract/assistant-content.ts',
    ],
    kind: 'partial',
  },

  // ── 依赖的官方契约（ui-tool / ui-slots / ui-settings / ui-plugin-manager /
  //    ui-primitives）────────────────────────────────────────────────────
  // 这些文件不是整份克隆，而是按官方契约重实现的最小逻辑。它们与官方文件的
  // 形状、私有实现细节或样式数值绑定，上游一改就可能静默失效。
  {
    // 只保留 `plugins.bundle.config` 一个槽位声明；官方整份 slot-contract.ts
    // 还声明了其它槽位，本插件不用。
    local: 'src/client/contract/slot-declarations.ts',
    sources: ['ui-plugin-manager:slot-contract.ts'],
    kind: 'partial',
  },
  {
    // 只镜像 `ConfigForms.get` 与 `ConfigForm`/`ConfigFormSnapshot` 的
    // 最小字段，避免拖入整棵 ui-settings 依赖树；`LocaleService.register` 的
    // 声明来自 locale 包（不是 ui-settings，也不是 ui-plugin-manager 的
    // slot-contract.ts——本文件没有镜像后者的任何类型）。
    local: 'src/client/contract/client-services.d.ts',
    sources: [
      'ui-settings:config-form-types.ts',
      'ui-settings:config-form.ts',
      'locale:index.ts',
    ],
    kind: 'partial',
  },
  {
    // 官方 `ToolCallTree` 原样渲染在包裹层里：读取 `props.node`、覆盖
    // `useDisclosure` 与 `inspectCall` 两个 prop，其余原样透传。memo 依赖
    // （`useDisclosure` 进 `useMemo`）来自 ToolCallTree.tsx；`ToolTreeProps`
    // 的字段形状（`node`/`inspectCall`/`useDisclosure`）声明在
    // ui-tool 的 contract/slots.ts。
    local: 'src/client/tool/AutoToolCallTree.tsx',
    sources: ['ui-tool:tool/ToolCallTree.tsx', 'ui-tool:contract/slots.ts'],
    kind: 'partial',
  },
  {
    // 实现官方 `UseDisclosure` 契约（无参、每次调用独立状态），并依赖官方
    // `ToolRow` 的无条件调用与 `ToolCallTree` 的 memo 依赖。
    local: 'src/client/tool/use-tool-disclosure.ts',
    sources: ['ui-tool:tool/components/ToolRow.tsx', 'ui-tool:tool/ToolCallTree.tsx'],
    kind: 'partial',
  },
  {
    // 依赖官方 SlotCore 的私有注册语义（重复声明子 slot 会抛错），
    // 因此只能原地改写 `entry.component`。
    local: 'src/client/wrap.ts',
    sources: ['ui-slots:index.ts'],
    kind: 'partial',
  },
  {
    // 合并 `LocaleNamespaceMap` 命名空间；接口由官方 slots 包声明。
    local: 'src/client/locales.ts',
    sources: ['ui-slots:index.ts'],
    kind: 'partial',
  },
  {
    // 订阅官方 configForms 快照并委托 `ConfigForm.set` 写入。
    local: 'src/client/settings.ts',
    sources: ['ui-settings:config-form.ts'],
    kind: 'partial',
  },
  {
    // 重实现官方 `ConfigFormController` 的乐观投影/回滚语义（串行 queue 与
    // writeGeneration 仍由官方实现负责）。
    local: 'src/client/settings-write.ts',
    sources: ['ui-settings:config-form.ts'],
    kind: 'partial',
  },
  {
    // 行内边距/字号等数值照抄官方设置字段样式；上游改数值时必须复核。
    local: 'src/client/settings-card.module.css',
    sources: ['ui-primitives:settings-form/fields.module.css'],
    kind: 'partial',
  },
  // ── 行级披露补齐：上下文与当前轮提示 ─────────────────────────────────
  {
    local: 'src/client/rows/ContextBody.tsx',
    sources: ['ui-chat:chat/ContextBody.tsx'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/rows/ContextBody.module.css',
    sources: ['ui-chat:chat/ContextBody.module.css'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/rows/ContextInjectionRow.tsx',
    sources: ['ui-chat:chat/ContextInjectionRow.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/rows/ContextInjectionRow.module.css',
    sources: ['ui-chat:chat/ContextInjectionRow.module.css'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/rows/AutoContextNodeView.tsx',
    sources: ['ui-chat:chat/MessageItem.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/rows/AutoSystemPromptNodeView.tsx',
    sources: ['ui-chat:chat/SystemPromptRow.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/rows/AutoTurnTriggerNodeView.tsx',
    sources: ['ui-chat:chat/TurnTriggerNodeView.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/rows/TurnTriggerNodeView.module.css',
    sources: ['ui-chat:chat/TurnTriggerNodeView.module.css'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/rows/turn-trigger.ts',
    sources: ['ui-chat:chat/turn-trigger.ts'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/rows/AutoRetryNodeView.tsx',
    sources: ['ui-chat:chat/MessageItem.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/rows/AutoRetryNodeView.module.css',
    sources: ['ui-chat:chat/MessageItem.module.css'],
    kind: 'partial',
  },
  // ── 行级披露补齐：命令结果与压缩行 ───────────────────────────────────
  {
    local: 'src/client/command/AutoCommandStatusRow.tsx',
    sources: ['ui-chat:chat/CommandStatusRow.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/command/AutoCommandStatusRow.module.css',
    sources: ['ui-chat:chat/CommandStatusRow.module.css'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/command/AutoGenericCommandCard.tsx',
    sources: ['ui-chat:chat/GenericCommandCard.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/command/AutoCompactionCommandCard.tsx',
    sources: ['ui-chat:chat/CompactionCommandCard.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/command/AutoCompactionNodeViews.tsx',
    sources: ['ui-chat:chat/CommandNodeView.tsx', 'ui-chat:chat/MessageItem.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/command/AutoCommandNodeView.tsx',
    sources: ['ui-chat:chat/CommandNodeView.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/command/AutoCommandNodeView.module.css',
    sources: ['ui-chat:chat/ChatView.module.css'],
    kind: 'partial',
  },
  {
    local: 'src/client/command/AutoTeamCommandRow.tsx',
    sources: ['ui-agent-team:TeamCommandRow.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/command/AutoTeamCommandRow.module.css',
    sources: ['ui-agent-team:TeamCommandRow.module.css'],
    kind: 'verbatim',
  },
  // ── 行级披露补齐：忽略 useDisclosure 的三个工具视图 ─────────────────
  {
    local: 'src/client/tool/toolviews/SkillRow.tsx',
    sources: ['ui-skill:SkillRow.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/tool/toolviews/SkillRow.module.css',
    sources: ['ui-skill:SkillRow.module.css'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/tool/toolviews/PresentRow.tsx',
    sources: ['ui-deliverables:PresentRow.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/tool/toolviews/PresentRow.module.css',
    sources: ['ui-deliverables:PresentRow.module.css'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/tool/toolviews/CordisDefineRow.tsx',
    sources: ['ui-cordis:CordisDefineRow.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/tool/toolviews/CordisDefineRow.module.css',
    sources: ['ui-cordis:CordisDefineRow.module.css'],
    kind: 'verbatim',
  },
  {
    local: 'src/client/tool/toolviews/CordisPreparingRow.tsx',
    sources: ['ui-cordis:CordisPreparingRow.tsx'],
    kind: 'partial',
  },
  {
    local: 'src/client/tool/toolviews/card-model.ts',
    sources: ['ui-cordis:card-model.ts'],
    kind: 'partial',
  },
  {
    local: 'src/client/tool/toolviews/status.ts',
    sources: ['ui-cordis:status.ts'],
    kind: 'partial',
  },
  {
    local: 'src/client/tool/toolviews/cordis-types.ts',
    sources: [
      'ui-cordis:events.ts', 'ui-cordis:dynamic-port.ts', 'ui-cordis:inventory.ts',
      'ui-cordis:slots.ts', 'ui-cordis:locales.ts',
    ],
    kind: 'partial',
  },
  {
    local: 'src/client/tool/toolviews/types.ts',
    sources: ['ui-tool:contract/slots.ts'],
    kind: 'partial',
  },
]

/** 包名 → 短名（清单里用短名书写）。 */
export const PACKAGE_ALIASES = {
  'ui-chat': '@deepseek-ai/dsh-client-ui-chat',
  'ui-conversation': '@deepseek-ai/dsh-client-ui-conversation',
  'ui-tool': '@deepseek-ai/dsh-client-ui-tool',
  'ui-slots': '@deepseek-ai/dsh-client-ui-slots',
  'ui-settings': '@deepseek-ai/dsh-client-ui-settings',
  'ui-plugin-manager': '@deepseek-ai/dsh-client-ui-plugin-manager',
  'ui-primitives': '@deepseek-ai/dsh-client-ui-primitives',
  'ui-skill': '@deepseek-ai/dsh-client-ui-skill',
  'ui-deliverables': '@deepseek-ai/dsh-client-ui-deliverables',
  'ui-agent-team': '@deepseek-ai/dsh-client-ui-agent-team',
  'ui-cordis': '@deepseek-ai/dsh-client-ui-cordis',
  locale: '@deepseek-ai/dsh-client-locale',
}

/**
 * 解析并校验一个来源。
 *
 * 校验是**受控失败**：所有非法输入都抛出带中文原因的 `Error`，调用方可以
 * 聚合报告，而不是让 `TypeError: Cannot read properties of undefined` 之类
 * 的崩溃穿透到用户面前。拒绝的情况：
 *
 *  - 非字符串 / 缺冒号 / 空短名 / 空路径；
 *  - 未知短名（包括 `__proto__`、`constructor` 等原型键——用 `Object.hasOwn`，
 *    绝不走原型链查找）；
 *  - 首尾空白（绝不静默 `trim()`：同一条来源若有两种写法，身份比较会假阴性、
 *    哈希定位也可能指错文件。内部空格仍允许——文件名可以含空格）；
 *  - 绝对路径（`/…`、`C:\…`、`\\server\…`）；
 *  - `..` 路径段（防止逃出源码根）；
 *  - 路径内的冒号（Windows 上非法，且会与来源分隔符混淆）。
 *
 * 反斜杠与 `.` 段会被规范化成正斜杠路径；规范化后的形式同时用于身份比较。
 * @param source - `<短名>:<相对路径>`。
 * @returns 解析结果：`alias`、`package`、`relative`、`sourceRoot`、规范化 `source`。
 */
export function normalizeSource(source) {
  if (typeof source !== 'string') {
    throw new TypeError(`来源必须是字符串：${String(source)}`)
  }
  if (source !== source.trim()) {
    throw new Error(`来源格式错误（不能包含首尾空白）：${JSON.stringify(source)}`)
  }
  const separator = source.indexOf(':')
  if (separator === -1) {
    throw new Error(`来源格式错误（应为 <包短名>:<路径>）：${source}`)
  }
  // 不 trim：短名与路径各自的首尾空白都必须拒绝，而不是在拼接处吞掉。
  const alias = source.slice(0, separator)
  if (alias.trim() === '') {
    throw new Error(`来源格式错误（包短名为空）：${source}`)
  }
  if (alias !== alias.trim()) {
    throw new Error(`来源格式错误（短名不能包含首尾空白）：${JSON.stringify(source)}`)
  }
  if (!Object.hasOwn(PACKAGE_ALIASES, alias)) {
    throw new Error(`未知的包短名：${alias}`)
  }
  const pkg = PACKAGE_ALIASES[alias]
  if (!Object.hasOwn(PACKAGES, pkg)) {
    throw new Error(`包短名 ${alias} 指向未在 PACKAGES 声明的包：${pkg}`)
  }
  const sourceRoot = PACKAGES[pkg].sourceRoot
  if (typeof sourceRoot !== 'string' || !sourceRoot.startsWith('packages/')) {
    throw new Error(`包 ${pkg} 的 sourceRoot 不合法：${String(sourceRoot)}`)
  }

  const raw = source.slice(separator + 1)
  if (raw !== raw.trim()) {
    throw new Error(`来源格式错误（路径不能包含首尾空白）：${JSON.stringify(source)}`)
  }
  const unix = raw.replace(/\\/g, '/')
  if (unix === '') {
    throw new Error(`来源格式错误（路径为空）：${source}`)
  }
  if (unix.startsWith('/') || /^[A-Za-z]:/.test(unix)) {
    throw new Error(`来源格式错误（路径不能是绝对路径）：${source}`)
  }
  if (unix.includes(':')) {
    throw new Error(`来源格式错误（路径不能包含冒号）：${source}`)
  }
  const segments = unix.split('/')
  if (segments.includes('..')) {
    throw new Error(`来源格式错误（路径不能包含 ..）：${source}`)
  }
  const relative = segments.filter(segment => segment !== '' && segment !== '.').join('/')
  if (relative === '') {
    throw new Error(`来源格式错误（路径为空）：${source}`)
  }

  return { alias, package: pkg, relative, sourceRoot, source: `${alias}:${relative}` }
}

/**
 * 把清单里的 `sources` 条目解析成绝对路径。
 * @param source - `<短名>:<相对路径>`。
 * @param checkoutRoot - 上游 checkout 根目录。
 * @returns 上游文件的绝对路径与包名。
 */
export function resolveSource(source, checkoutRoot) {
  const normalized = normalizeSource(source)
  return {
    alias: normalized.alias,
    pkg: normalized.package,
    relative: normalized.relative,
    sourceRoot: normalized.sourceRoot,
    source: normalized.source,
    path: join(checkoutRoot, normalized.sourceRoot, normalized.relative),
  }
}

/**
 * 规范化一组来源并排序（来源是集合，顺序不构成身份）。
 * @param sources - 原始来源列表。
 * @param label - 报错时用于定位的标签。
 * @returns 规范化后的来源数组（已排序）。
 */
function canonicalSources(sources, label) {
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new Error(`${label}条目没有上游来源`)
  }
  return sources.map(source => normalizeSource(source).source).sort()
}

/**
 * 判断两个已排序来源数组是否相同。
 * @param left - 左侧来源。
 * @param right - 右侧来源。
 * @returns 是否完全相同。
 */
function sameSources(left, right) {
  if (left.length !== right.length) return false
  return left.every((source, index) => source === right[index])
}

/**
 * 预检清单条目的来源是否合法。
 *
 * `compareIdentities` 对清单是**编程输入**：非法来源直接抛错。但脚本入口不
 * 应该把原始堆栈甩给用户——`check-drift` 先调用本函数，把非法条目聚合成受控
 * 报告后以约定退出码结束。
 * @param entries - 清单条目（`ENTRIES`）。
 * @returns `invalid`：每条非法条目的本地路径与中文原因。
 */
export function validateManifestEntries(entries) {
  const invalid = []
  for (const entry of entries ?? []) {
    const local = typeof entry?.local === 'string' && entry.local !== '' ? entry.local : '(未知)'
    try {
      canonicalSources(entry?.sources, `清单 ${local} `)
    } catch (error) {
      invalid.push({ local, reason: error.message })
    }
  }
  return { invalid }
}

/**
 * 比较清单与记录的**完整来源身份**。
 *
 * 只比对 `local` 会漏掉三类漂移：只改了来源路径、只改了 kind、或者增删了
 * 一个来源。这里把三者一起比较，并按原因分类返回，供 `check-drift` 聚合报告。
 *
 * 清单是编程输入：非法来源直接抛错。记录是外部数据：非法来源受控收集到
 * `invalidSources`，同时把该条目计入 `changed`（身份已不可信）。
 *
 * 同一侧出现重复 `local` 时**不能静默折叠**（`new Map` 会保留最后一条，
 * 让重复行看起来像一条）：重复项进入 `duplicates`，比较以第一条为准。
 * @param entries - 清单条目（`ENTRIES`）。
 * @param recordFiles - 记录里的文件行（`record.files`）。
 * @returns `notRecorded`、`orphaned`、`changed`、`invalidSources`、`duplicates`。
 */
export function compareIdentities(entries, recordFiles) {
  const expected = entries.map(entry => ({
    local: entry.local,
    kind: entry.kind,
    sources: canonicalSources(entry.sources, `清单 ${String(entry.local)} `),
  }))

  const records = (recordFiles ?? []).map((file) => {
    const sources = []
    const invalid = []
    for (const item of Array.isArray(file?.sources) ? file.sources : []) {
      try {
        sources.push(normalizeSource(item?.source).source)
      } catch (error) {
        invalid.push({ source: item?.source, reason: error.message })
      }
    }
    sources.sort()
    return { local: file?.local, kind: file?.kind, sources, invalid }
  })

  /** 同一侧的重复 `local`（清单或记录）；同一个 local 只报一次。 */
  const duplicates = []
  const duplicateSeen = new Set()
  const pushDuplicate = (side, local) => {
    const key = `${side}\u0000${String(local)}`
    if (duplicateSeen.has(key)) return
    duplicateSeen.add(key)
    duplicates.push({ side, local })
  }

  const expectedByLocal = new Map()
  for (const entry of expected) {
    if (expectedByLocal.has(entry.local)) pushDuplicate('manifest', entry.local)
    else expectedByLocal.set(entry.local, entry)
  }
  const recordsByLocal = new Map()
  for (const record of records) {
    if (recordsByLocal.has(record.local)) pushDuplicate('record', record.local)
    else recordsByLocal.set(record.local, record)
  }

  const notRecorded = expected
    .filter(entry => !recordsByLocal.has(entry.local))
    .map(entry => entry.local)
  const orphaned = records
    .filter(record => !expectedByLocal.has(record.local))
    .map(record => record.local)

  const changed = []
  const invalidSources = []
  for (const entry of expected) {
    const record = recordsByLocal.get(entry.local)
    if (record === undefined) continue

    const reasons = []
    if (entry.kind !== record.kind) reasons.push('kind')
    if (!sameSources(entry.sources, record.sources)) reasons.push('sources')
    for (const item of record.invalid) {
      invalidSources.push({ local: entry.local, source: item.source, reason: item.reason })
      if (!reasons.includes('sources')) reasons.push('sources')
    }
    if (reasons.length === 0) continue

    changed.push({
      local: entry.local,
      kind: entry.kind,
      sources: entry.sources,
      recordedKind: record.kind,
      recordedSources: record.sources,
      reasons,
    })
  }

  return { notRecorded, orphaned, changed, invalidSources, duplicates }
}

/**
 * 统计身份不一致涉及的**唯一本地文件数**。
 *
 * 同一个 `local` 可能同时命中 `notRecorded` / `changed` / `invalidSources` /
 * `duplicates`（例如一条记录行的来源格式非法时，它既进入 `changed` 又进入
 * `invalidSources`）。逐类相加会把同一个文件重复计数，让报告数字虚高。
 * @param identity - `compareIdentities` 的结果。
 * @returns 去重后的本地文件数。
 */
export function countIdentityIssues(identity) {
  const locals = new Set()
  for (const local of identity?.notRecorded ?? []) locals.add(local)
  for (const local of identity?.orphaned ?? []) locals.add(local)
  for (const item of identity?.changed ?? []) locals.add(item.local)
  for (const item of identity?.invalidSources ?? []) locals.add(item.local)
  for (const item of identity?.duplicates ?? []) locals.add(item.local)
  return locals.size
}

/**
 * 比较记录里的包与清单声明的包。
 *
 * 记录是外部数据，任何一项都不得静默跳过：缺包、孤儿包、live 版本不可读、
 * live 版本错配、记录的 `recorded`/`sourceRoot` 过期都要显式返回。
 * @param recordPackages - 记录的 `packages` 段。
 * @param packages - 清单的 `PACKAGES`。
 * @param readLiveVersion - 读取某个包 live 版本的回调；不可读返回 `null`。
 * @returns 各类差异。
 */
export function compareRecordPackages(recordPackages, packages, readLiveVersion) {
  const record = recordPackages ?? {}
  const missing = []
  const orphaned = []
  const unreadable = []
  const mismatched = []
  const stale = []

  for (const name of Object.keys(packages)) {
    if (!Object.hasOwn(record, name)) {
      missing.push(name)
      continue
    }
    const info = record[name] ?? {}
    const expected = packages[name]

    const staleFields = []
    // 旧记录没有 `recorded` 字段时按 `version` 兼容处理。
    const recordedVersion = info.recorded ?? info.version
    if (recordedVersion !== expected.version) staleFields.push('recorded')
    if (info.sourceRoot !== expected.sourceRoot) staleFields.push('sourceRoot')
    if (staleFields.length > 0) stale.push({ name, fields: staleFields })

    let live
    try {
      live = readLiveVersion(name)
    } catch {
      live = null
    }
    if (live === null || live === undefined) {
      unreadable.push({ name, reason: '包版本不可读' })
      continue
    }
    if (live !== info.version) {
      mismatched.push({ name, recorded: info.version, live })
    }
  }

  for (const name of Object.keys(record)) {
    if (!Object.hasOwn(packages, name)) orphaned.push(name)
  }

  return { missing, orphaned, unreadable, mismatched, stale }
}
