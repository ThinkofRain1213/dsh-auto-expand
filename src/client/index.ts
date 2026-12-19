/**
 * 浏览器半边的挂载入口。
 *
 * 本插件不注册任何 slot，而是**原地包裹**已注册的渲染组件：
 *
 *  1. `conversation.chat.flow`        —— 第二层（process group body）的展开策略
 *  2. `conversation.chat.node`
 *     key `assistant-step`            —— 第三层（思考块）的展开策略（P3）
 *  3. `conversation.chat.node`
 *     key `tool-call`                 —— 第四层（工具行）的展开策略（P7）
 *
 * 选择原地包裹而非重新注册的原因见 `wrap.ts` 与 `spec/DESIGN.md` 第 4 节：
 * 官方 entry 已声明我们需要的子 slot，重新注册会被 SlotCore 拒绝；而
 * `entriesOfSlot` 对 single slot 只返回首个 entry，第二个注册永远不会渲染。
 *
 * ## 关于工具行（P7）
 *
 * P4 曾尝试接管 `tool-call` 并**回滚**：当时用的是**替换**渲染器，把官方
 * `GenericToolCard` fallback 一并顶掉，导致 `pwsh` 等走 fallback 的工具
 * 退化成纯文本。见 `spec/P4-ROLLBACK.md`。
 *
 * P7 改用**包裹**：官方 `ToolCallTree` 原样渲染在包裹层内部，toolview 分派
 * 与 fallback 全部保留，**无需克隆任何 `ui-tool` 代码**。
 *
 * 当前已用 `useAutoToolDisclosure` 覆盖 `useDisclosure`（并透传
 * `inspectCall`），0.4.0 起还通过 `extra` 目标包裹 11 个新增行/工具视图。
 * 历史 Step 0 验证见 `spec/P7-PLAN.md`；常规工具视图仍不克隆 `ui-tool`。
 */
import type { ComponentType } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { installWrappers, type ExtraWrapperTarget } from './install-wrappers.ts'
import { AutoFlow } from './flow/AutoFlow.tsx'
import { AutoAssistantNodeView } from './assistant/AutoAssistantNodeView.tsx'
import { makeAutoToolCallTree } from './tool/AutoToolCallTree.tsx'
import { AUTO_TOOLVIEW_COMPONENTS } from './tool/toolviews/index.ts'
import { AutoContextNodeView } from './rows/AutoContextNodeView.tsx'
import { AutoSystemPromptNodeView } from './rows/AutoSystemPromptNodeView.tsx'
import { AutoTurnTriggerNodeView } from './rows/AutoTurnTriggerNodeView.tsx'
import { AutoRetryNodeView } from './rows/AutoRetryNodeView.tsx'
import {
  AutoCommandNodeView, AutoTeamCommandRow,
  makeAutoCompactionNodeView, makeAutoManualCompactionNodeView,
} from './command/index.ts'
import { SettingsCard } from './settings-card.tsx'
import { SETTINGS_NS } from './locales.ts'
import { installOptionalSettings } from './settings.ts'
import type { AutoExpandClientContext } from './contract/client-services.d.ts'

/**
 * 本插件依赖的 cordis 服务。
 *
 * `slots` 是硬依赖（包裹目标 + 设置卡片槽位）。`locale` 与 `configForms`
 * 通过可选注入接入：缺失时插件以默认设置与原始 key 文案工作，而不是整体失效。
 */
export const inject = ['slots']

/**
 * 三个包裹目标各自的组件实现。
 *
 * 所有权与重试逻辑在 `install-wrappers.ts` 中，与 React 实现分离，
 * 因此那份逻辑可以被 `node --test` 直接覆盖。
 */
const WRAPPER_COMPONENTS = {
  flow: AutoFlow as unknown as ComponentType<never>,
  assistant: AutoAssistantNodeView as unknown as ComponentType<never>,
  tool: makeAutoToolCallTree,
  extra: [
    // 忽略官方 useDisclosure prop 的自定义 toolview：替换为受控克隆，
    // 仍由 tool-call 包裹层的 useDisclosure prop 与现有「工具」开关控制。
    ...AUTO_TOOLVIEW_COMPONENTS.map(item => ({
      id: `toolview-${item.key}`,
      slot: 'tool.call.toolview',
      key: item.key,
      make: () => item.component as unknown as ComponentType<never>,
    })),
    // 操作组内独立行：使用 context/command 设置与组坐标复用现有自动内核。
    {
      id: 'node-context',
      slot: 'conversation.chat.node',
      key: 'context',
      make: () => AutoContextNodeView as unknown as ComponentType<never>,
    },
    {
      id: 'node-system-prompt',
      slot: 'conversation.chat.node',
      key: 'system-prompt',
      make: () => AutoSystemPromptNodeView as unknown as ComponentType<never>,
    },
    {
      id: 'node-turn-trigger',
      slot: 'conversation.chat.node',
      key: 'turn-trigger',
      make: () => AutoTurnTriggerNodeView as unknown as ComponentType<never>,
    },
    {
      id: 'node-model-retry',
      slot: 'conversation.chat.node',
      key: 'model-retry',
      make: () => AutoRetryNodeView as unknown as ComponentType<never>,
    },
    {
      id: 'node-command',
      slot: 'conversation.chat.node',
      key: 'command',
      make: () => AutoCommandNodeView as unknown as ComponentType<never>,
    },
    {
      id: 'node-manual-compaction',
      slot: 'conversation.chat.node',
      key: 'manual-compaction',
      make: makeAutoManualCompactionNodeView,
    },
    {
      id: 'node-compaction',
      slot: 'conversation.chat.node',
      key: 'compaction',
      make: makeAutoCompactionNodeView,
    },
    {
      id: 'commandview-team',
      slot: 'conversation.chat.commandview',
      key: 'team',
      make: () => AutoTeamCommandRow as unknown as ComponentType<never>,
    },
  ] satisfies ExtraWrapperTarget[],
} as const

/**
 * 挂载浏览器半边。
 *
 * 两件事：
 *  1. 包裹三个渲染组件——**核心功能**，只依赖 `slots`，永远挂载；
 *  2. 设置页——**可选功能**，拆成两个互相独立的 inject（见
 *     `installOptionalSettings`）：`configForms` 就绪才接管写入权威，
 *     `locale` 就绪才注册字典与卡片。
 *
 * 旧实现把两者绑在同一个 `inject(['locale', 'configForms'], …)` 里，任何
 * 一个服务晚到/缺失都会连带禁掉另一个。缺任意一个都应让插件以默认值
 * （全开）工作，而**不是**整体失效；禁止 `ready=false` 式禁用。
 *
 * 用 `ctx.inject(deps, cb)` 而不是 `ctx.get()` 判空：`get()` 在 `apply`
 * 时刻读，服务晚到就永久错过；`inject` 没有这个竞态，且子作用域随父 fiber
 * 一起销毁，不需要手动清理。
 * @param ctx - 客户端 context，携带 slot 注册表。
 */
export function apply(ctx: Context): void {
  const client = ctx as unknown as AutoExpandClientContext

  // ── 核心：渲染包裹 ──────────────────────────────────────────────────
  client.effect(() => installWrappers(client, WRAPPER_COMPONENTS), 'dsh-auto-expand: 包裹 flow、assistant-step 与工具/行级披露')

  // ── 可选：设置页（configForms 接管 与 locale 卡片 各自独立注入） ─────
  installOptionalSettings(client, (scope) => {
    // key 必须是本包的 bundle 名（见 settings-card.tsx 顶部注释）。
    scope.slots.inject('plugins.bundle.config', () => scope.slots.register({
      name: 'plugins.bundle.config',
      key: 'dsh-auto-expand',
      locale: SETTINGS_NS,
    }, SettingsCard))
  })
}
