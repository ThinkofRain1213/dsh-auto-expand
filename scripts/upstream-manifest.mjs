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
    version: '0.2.2-rc.1',
    sourceRoot: 'packages/client/ui-chat/src/client',
  },
  '@deepseek-ai/dsh-client-ui-conversation': {
    version: '0.2.2-rc.1',
    sourceRoot: 'packages/client/ui-conversation/src/client',
  },
  // ── 插件实际依赖、但只重实现最小契约的官方包 ──────────────────────────
  // 这些包不整份克隆，但本地重实现与官方文件的形状/私有实现绑定：
  // 上游一改，包裹层或类型镜像就可能静默失效。登记版本与源码根后，
  // `pnpm drift` 会在升级时把它们一并报出来。
  '@deepseek-ai/dsh-client-ui-tool': {
    version: '0.2.2-rc.1',
    sourceRoot: 'packages/client/ui-tool/src/client',
  },
  '@deepseek-ai/dsh-client-ui-slots': {
    version: '0.2.2-rc.1',
    sourceRoot: 'packages/client/ui-slots/src',
  },
  '@deepseek-ai/dsh-client-ui-settings': {
    version: '0.2.2-rc.1',
    sourceRoot: 'packages/client/ui-settings/src/client',
  },
  '@deepseek-ai/dsh-client-ui-plugin-manager': {
    version: '0.2.2-rc.1',
    sourceRoot: 'packages/client/ui-plugin-manager/src/client',
  },
  '@deepseek-ai/dsh-client-ui-primitives': {
    version: '0.2.2-rc.1',
    sourceRoot: 'packages/client/ui-primitives/src',
  },
}

/** 记录的上游 commit（= 克隆时对照的 checkout HEAD）。 */
export const UPSTREAM_COMMIT = '66491b05e3'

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
    // 最小字段，避免拖入整棵 ui-settings 依赖树。
    local: 'src/client/contract/client-services.d.ts',
    sources: [
      'ui-settings:config-form-types.ts',
      'ui-settings:config-form.ts',
      'ui-plugin-manager:slot-contract.ts',
    ],
    kind: 'partial',
  },
  {
    // 官方 `ToolCallTree` 原样渲染在包裹层里，只覆盖 `useDisclosure` 与
    // `inspectCall` 两个 prop；props 形状与 memo 依赖来自官方组件。
    local: 'src/client/tool/AutoToolCallTree.tsx',
    sources: ['ui-tool:tool/ToolCallTree.tsx'],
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
  const separator = source.indexOf(':')
  if (separator === -1) {
    throw new Error(`来源格式错误（应为 <包短名>:<路径>）：${source}`)
  }
  const alias = source.slice(0, separator).trim()
  if (alias === '') {
    throw new Error(`来源格式错误（包短名为空）：${source}`)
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

  const unix = source.slice(separator + 1).replace(/\\/g, '/').trim()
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
 * 比较清单与记录的**完整来源身份**。
 *
 * 只比对 `local` 会漏掉三类漂移：只改了来源路径、只改了 kind、或者增删了
 * 一个来源。这里把三者一起比较，并按原因分类返回，供 `check-drift` 聚合报告。
 *
 * 清单是编程输入：非法来源直接抛错。记录是外部数据：非法来源受控收集到
 * `invalidSources`，同时把该条目计入 `changed`（身份已不可信）。
 * @param entries - 清单条目（`ENTRIES`）。
 * @param recordFiles - 记录里的文件行（`record.files`）。
 * @returns `notRecorded`、`orphaned`、`changed`、`invalidSources`。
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

  const expectedByLocal = new Map(expected.map(entry => [entry.local, entry]))
  const recordsByLocal = new Map(records.map(record => [record.local, record]))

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

  return { notRecorded, orphaned, changed, invalidSources }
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
