/**
 * 克隆自 `chat/turn-trigger.ts`（88 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 只把两个类型导入改到官方 client 面（`ContextMessageNode`、`ChatKey` 均已导出），
 * turnTriggerDetails 与全部上游注释逐字保留。
 */
/** Presentation of durable non-human messages claimed to begin a Turn. */
import type { ChatKey, ContextMessageNode } from '@deepseek-ai/dsh-client-ui-chat/client'

/** Existing primitive glyph selected for a Turn trigger's source family. */
export type TurnTriggerIcon = 'agent' | 'continue' | 'github' | 'goal' | 'job' | 'plugin' | 'request' | 'schedule' | 'subagent' | 'team' | 'webhook'

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function field(source: Record<string, unknown>, key: string): string {
  return typeof source[key] === 'string' ? source[key] : ''
}

/** Missing or malformed historical reasons stay generic; unfamiliar reasons never imply success. */
function subagentTitle(reason: unknown): ChatKey {
  if (typeof reason !== 'string' || reason === '') return 'message.trigger.subagent'
  switch (reason) {
    case 'completed': return 'message.trigger.subagent.completed'
    case 'aborted': return 'message.trigger.subagent.aborted'
    case 'error': return 'message.trigger.subagent.error'
    case 'max-tokens': return 'message.trigger.subagent.maxTokens'
    case 'refusal': return 'message.trigger.subagent.refusal'
    // Backends may extend the recorded reason vocabulary.
    default: return 'message.trigger.subagent.unknown'
  }
}

/**
 * Describe a waking message using its recorded source.
 * @param node - durable context, including the original notification body.
 * @returns localized title, source-family icon, and compact presentation for continuation receipts.
 */
export function turnTriggerDetails(node: ContextMessageNode): {
  title: ChatKey
  icon: TurnTriggerIcon
  compact?: true
} {
  const source = record(node.source)
  const kind = field(source, 'kind')
  let title: ChatKey = 'message.trigger.request'
  let icon: TurnTriggerIcon = 'request'
  switch (kind) {
    case 'retry':
      if (node.content.length === 0) return { title: 'message.continuation.requested', icon: 'continue', compact: true }
      break
    case 'goal': {
      title = 'message.trigger.goal'
      icon = 'goal'
      break
    }
    case 'agent-message':
      title = 'message.trigger.agent'
      icon = 'agent'
      break
    case 'team-message':
      title = 'message.trigger.team'
      icon = 'team'
      break
    case 'subagent-settled':
      title = subagentTitle(source.stopReason)
      icon = 'subagent'
      break
    case 'webhook': {
      const github = field(source, 'provider') === 'github'
      title = github ? 'message.trigger.github' : 'message.trigger.webhook'
      icon = github ? 'github' : 'webhook'
      break
    }
    case 'schedule':
      title = 'message.trigger.schedule'
      icon = 'schedule'
      break
    case 'tool-jobs':
      title = 'message.trigger.job'
      icon = 'job'
      break
    case 'cordis-host-runner':
      title = 'message.trigger.plugin'
      icon = 'plugin'
      break
    default:
      // Custom sources remain visible without attributing unrecorded identity or success.
      break
  }
  return { title, icon }
}
