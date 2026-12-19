/**
 * 克隆自 `ui-chat/src/client/chat/CompactionCommandCard.tsx`（28 行），
 * 只保留 manual-compaction 的 **fallback**（`compaction === undefined`）分支。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 为什么不克隆 `compaction !== undefined` 分支：该分支渲染官方
 * `CompactionItem`（结构化摘要的侧栏导航），本任务明确不接管它。有结构化
 * 压缩时，`makeAutoManualCompactionNodeView` 直接委托官方 inner；只有
 * `compaction === null` 的纯命令生命周期才进入本卡。
 *
 * 修改点：`CommandStatusRow` → `AutoCommandStatusRow`（经
 * `AutoGenericCommandCard`）；保留运行中/已结算两条 generic 路径与
 * `message.compaction.running` 运行中文案。
 */
import type { ChatViewSlotProps, CommandNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import { AutoGenericCommandCard } from './AutoGenericCommandCard.tsx'

/** `AutoCompactionCommandCard` 的 props：只接受无结构化压缩的 fallback 路径。 */
export interface AutoCompactionCommandCardProps {
  node: CommandNode
  t: ChatViewSlotProps['t']
  /** 官方卡片形状的兼容字段；generic 路径不渲染侧栏导航按钮，因此不使用。 */
  openCompaction?: unknown
  /** 结构化压缩由 wrapper 委托官方 inner；本卡禁止接收。 */
  compaction?: undefined
}

/**
 * 渲染未形成结构化压缩的手动压缩命令生命周期。
 * @param props - 命令与 locale。
 * @returns generic 命令卡片。
 */
export function AutoCompactionCommandCard({ node, t }: AutoCompactionCommandCardProps) {
  if (node.outcome !== null) return <AutoGenericCommandCard node={node} t={t} />
  return <AutoGenericCommandCard node={node} t={t} runningSummary={t('message.compaction.running')} />
}
