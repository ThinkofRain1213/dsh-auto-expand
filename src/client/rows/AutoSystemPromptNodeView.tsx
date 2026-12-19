/**
 * 克隆自 `chat/SystemPromptRow.tsx`（67 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 修改点（两处）：
 *   - `SystemPromptRow` 的 `const [open, setOpen] = useState(false)` + 本地 toggle
 *     → `useAutoGroupRowDisclosure({ category: 'context', node, done: true })`。
 *     系统提示是静态行，视为已完成；坐标取自所属 Chat 节点。
 *   - 新增 `node` prop（由 `AutoSystemPromptNodeView` 传入）供 hook 取坐标。
 *
 * 保留不动：标题（prompt / in-history update）、来源列表摘要（超过两个计数）、
 * `expandOnRowClick`、`keepContentWhenOpen`、`data-system-prompt-body` /
 * `data-system-sources`、OpaqueBody 与 SystemSectionsBody 分支、全部文案 key。
 * 样式复用同一目录下克隆的 `ContextInjectionRow.module.css`（上游即复用）。
 */
import { memo } from 'react'
import type { ChatNodeViewProps, ChatViewSlotProps } from '../contract/slots.ts'
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import { DisclosureRow, IconBrowseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SystemMessageSections } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { useAutoGroupRowDisclosure } from '../row-disclosure.ts'
import { OpaqueBody, SystemSectionsBody } from './ContextBody.tsx'
import css from './ContextInjectionRow.module.css'

/** Props for one complete system prompt disclosure. */
export interface AutoSystemPromptRowProps {
  /** Complete model-visible prompt text. */
  text: string
  /** True when the prompt replaced an earlier one from this position in the history. */
  update?: boolean
  /** Section-attributed reading of an update; without it the body is the opaque text. */
  message?: SystemMessageSections | undefined
  /**
   * 所属 Chat 节点：自动展开 hook 需要它的 `step` / `anchorSeq` 坐标。
   * 这是相对上游新增的唯一 prop。
   */
  node: ChatNode<'system-prompt'>
  /** The owning view's locale seat. */
  t: ChatViewSlotProps['t']
}

/**
 * Render one complete system prompt as a collapsed disclosure whose expanded
 * body is the same opaque context chrome: 141px code-block scrollport and
 * model-facing text with its real line breaks. An in-history update uses the
 * same row under its own title; one carrying section metadata names its sources
 * beside the title and splits the body by source.
 * @param props - Prompt text, whether it is an update, its section reading, the owning node, and the locale seat.
 * @returns The system-prompt disclosure row.
 */
export function AutoSystemPromptRow({ text, update = false, message, node, t }: AutoSystemPromptRowProps) {
  // ── 核心改动：自动展开策略 ──────────────────────────────────────────────
  // 静态 system-prompt 行视为已完成（done: true）；默认开关为关，开启后随
  // 所属操作组的自动窗口展开；手动 toggle 仍可覆盖自动结果。
  const { open, toggle } = useAutoGroupRowDisclosure({ category: 'context', node, done: true })
  const names = message?.changes.map(change => change.name) ?? []
  // Up to two sources are named in the row; more are counted.
  const summary = names.length > 2 ? t('message.systemPromptSections', { count: names.length }) : names.join(', ')
  return (
    <DisclosureRow
      className={css.root}
      icon={<IconBrowseOutlineRegular size={14} />}
      chevronClassName={css.chevron}
      title={t(update ? 'message.systemPromptUpdate' : 'message.systemPrompt')}
      collapsedContent={summary === '' ? undefined : (
        <>
          <span className={css.sep} aria-hidden />
          <span className={css.summary} data-system-sources>{summary}</span>
        </>
      )}
      keepContentWhenOpen
      open={open}
      expandable
      expandOnRowClick
      onToggle={toggle}
    >
      <div className={css.body} data-system-prompt-body>
        {message === undefined
          ? <OpaqueBody content={[{ type: 'text', text }]} source={null} t={t} />
          : <SystemSectionsBody message={message} t={t} />}
      </div>
    </DisclosureRow>
  )
}

/** System-prompt keyed Chat renderer. */
export const AutoSystemPromptNodeView = memo(function AutoSystemPromptNodeView({
  node, t,
}: Pick<ChatNodeViewProps<'system-prompt'>, 'node' | 't'>) {
  return <AutoSystemPromptRow node={node} text={node.data.text} update={node.data.update === true} message={node.data.message} t={t} />
})
