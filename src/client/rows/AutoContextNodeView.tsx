/**
 * 克隆自 `chat/MessageItem.tsx` 中的 `ContextMessageNodeView`（403-415 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 修改点（一处）：把 `node` 一并传给 `AutoContextInjectionRow`，供自动展开 hook
 * 读取该节点的 `step` / `anchorSeq` 坐标。其余 props 透传与原组件完全一致。
 *
 * 入口兼容性：官方 entry 把完整的 `ChatNodeViewProps<'context'>` 传入；本组件
 * 只消费其中的 `node` 与 `t`（其余 props 忽略），可直接写回
 * `conversation.chat.node` 的 `context` entry.component，无需工厂或额外注入。
 */
import { memo } from 'react'
import type { ChatNodeViewProps } from '../contract/slots.ts'
import { AutoContextInjectionRow } from './ContextInjectionRow.tsx'

/** Injected-context keyed Chat renderer. */
export const AutoContextNodeView = memo(function AutoContextNodeView({
  node, t,
}: Pick<ChatNodeViewProps<'context'>, 'node' | 't'>) {
  const data = node.data
  return (
    <AutoContextInjectionRow
      node={node}
      content={data.content}
      source={data.source}
      producer={data.producer}
      form={data.form}
      t={t}
    />
  )
})
