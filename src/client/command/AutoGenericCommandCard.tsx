/**
 * 克隆自 `ui-chat/src/client/chat/GenericCommandCard.tsx`（28 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 修改点（一处）：`CommandStatusRow` → `AutoCommandStatusRow`（受控自动展开）。
 * 保留不动：title/state/summary/body 推导、`runningSummary`、memo 与 props 形状。
 */
import { memo } from 'react'
import type { ChatViewSlotProps, CommandRowOwnerProps } from '@deepseek-ai/dsh-client-ui-chat/client'
import { AutoCommandStatusRow } from './AutoCommandStatusRow.tsx'

/** 卡片 props：命令 owner 载荷加渲染座位的 locale（普通 prop）。 */
export interface AutoGenericCommandCardProps extends CommandRowOwnerProps {
  t: ChatViewSlotProps['t']
  /** 命令专用的运行中文案；缺省用通用命令运行文案。 */
  runningSummary?: string | undefined
}

/**
 * 渲染命令摘要与按需挂载的多行输出。
 * @param props - 命令、locale 与可选运行中文案。
 * @returns 命令 disclosure。
 */
export const AutoGenericCommandCard = memo(function AutoGenericCommandCard({
  node, t, runningSummary,
}: AutoGenericCommandCardProps) {
  const text = node.outcome?.text
  const summary = node.outcome === null
    ? runningSummary ?? t('command.running')
    : text ?? (node.outcome.kind === 'error' ? t('command.failed') : t('command.done'))
  // 摘要已经承载结算文案，标题只用裸命令名（官方同逻辑）。
  const title = node.name ?? t('command.title')
  const state = node.outcome === null ? 'running' : node.outcome.kind === 'error' ? 'error' : 'ok'
  const body = text !== undefined && text.includes('\n') ? text : null
  return <AutoCommandStatusRow title={title} state={state} summary={summary} body={body} t={t} />
})
