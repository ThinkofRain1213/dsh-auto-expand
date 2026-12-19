/**
 * 克隆自 `ui-chat/src/client/chat/CommandNodeView.tsx` 的 `CommandNodeView`（25 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 修改点（两处）：
 *   - 用 `RowCoordinatesContext.Provider` 包住 commandview 的 `renderSlot`
 *     与 fallback：官方 owner 只有 `{ node: data }`（命令数据没有坐标），
 *     受控的 commandview（generic 卡、`commandview:team` 的
 *     `AutoTeamCommandRow` 等）需要从外层 ChatNode 读取 `{ step, anchorSeq }`。
 *   - fallback `GenericCommandCard` → `AutoGenericCommandCard`。
 *
 * 保留不动：`entryKey: command.name ?? ''`、`owner` 的 `useMemo`、`css.callRow`、
 * `memo`、其余 props 透传。`ManualCompactionNodeView` / `CompactionNodeView`
 * 的受控包装工厂在 `AutoCompactionNodeViews.tsx`。
 */
import { memo, useMemo } from 'react'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ChatNodeViewProps, CommandRowOwnerProps } from '@deepseek-ai/dsh-client-ui-chat/client'
import { RowCoordinatesContext, nodeRowCoordinates } from '../row-disclosure.ts'
import { AutoGenericCommandCard } from './AutoGenericCommandCard.tsx'
import css from './AutoCommandNodeView.module.css'

type AutoCommandNodeViewProps = ChatNodeViewProps<'command'> & PropsRenderSlots<'conversation.chat.commandview'>

/** 普通命令生命周期渲染器：按命令名分派专用 commandview，缺省用受控 generic 卡。 */
export const AutoCommandNodeView = memo(function AutoCommandNodeView({
  node, renderSlot, t,
}: AutoCommandNodeViewProps) {
  const command = node.data
  const owner = useMemo<CommandRowOwnerProps>(() => ({ node: command }), [command])
  const coordinates = useMemo(() => nodeRowCoordinates(node), [node])
  return (
    <RowCoordinatesContext.Provider value={coordinates}>
      <div className={css.callRow}>
        {renderSlot('conversation.chat.commandview', owner, {
          entryKey: command.name ?? '',
          fallback: <AutoGenericCommandCard {...owner} t={t} />,
        })}
      </div>
    </RowCoordinatesContext.Provider>
  )
})
