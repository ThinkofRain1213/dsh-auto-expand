/**
 * 克隆自 `chat/ContextInjectionRow.tsx`（95 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 修改点（唯一的行为改动）：
 *   - `const [open, setOpen] = useState(false)` + 本地 toggle
 *     → `useAutoGroupRowDisclosure({ category: 'context', node, done: true })`。
 *     静态注入的上下文行视为已完成；自动判据读取节点自身的 step/anchorSeq
 *     与所属操作组（GroupOpenContext）的状态。
 *   - 新增 `node` prop（由 `AutoContextNodeView` 传入）供上面的 hook 取坐标。
 *
 * 保留不动（关键）：
 *   - `open && single === undefined`：单个 tool-addition/tool-removal 行不可展开，
 *     此时即使 hook 判为自动展开，DisclosureRow 拿到的 `open` 仍是 false，
 *     `expandable` 也是 false。
 *   - `keepContentWhenOpen`、`expandOnRowClick`、全部 data-* / aria / 文案 key、
 *     图标与 collapsedContent 结构。
 */
import type { ChatViewSlotProps } from '../contract/slots.ts'
import type { ChatNode, ContextMessageNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import { DisclosureRow, IconBrowseOutlineRegular, IconContextInjectionOutlineRegular, ReferenceIconRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useAutoGroupRowDisclosure } from '../row-disclosure.ts'
import { contextBody } from './ContextBody.tsx'
import css from './ContextInjectionRow.module.css'

/** Props for the logged non-user message presentation. */
export interface AutoContextInjectionRowProps {
  content: ContextMessageNode['content']
  source: ContextMessageNode['source']
  /** Role and producer name projected from the durable source. */
  producer: ContextMessageNode['producer']
  /** Producer-declared information form; null renders the opaque body. */
  form: ContextMessageNode['form']
  /**
   * 所属 Chat 节点：自动展开 hook 需要它的 `step` / `anchorSeq` 坐标。
   * 这是相对上游新增的唯一 prop。
   */
  node: ChatNode<'context'>
  /** The owning view's locale seat, passed down as a plain prop. */
  t: ChatViewSlotProps['t']
}

/**
 * Render logged context with the Tool calls disclosure chrome from Figma.
 *
 * The header names the role the context plays and, beside it, the producer the
 * durable source identifies, so a reader can tell an injected skill catalog
 * from a workspace instruction file or a recalled session without expanding.
 * The expanded body follows the producer-declared form; an absent or unknown
 * form renders the opaque body.
 * @param props - Durable content, its projected producer role/name and form, the owning node, and the locale seat.
 * @returns A collapsed context row with a bounded, form-specific body.
 */
export function AutoContextInjectionRow({ content, source, producer, form, node, t }: AutoContextInjectionRowProps) {
  // ── 核心改动：自动展开策略 ──────────────────────────────────────────────
  // 静态 context 行视为已完成（done: true）；是否展开由设置开关、收起时机、
  // 所属操作组状态与节点坐标共同决定。手动 toggle 仍会覆盖自动结果。
  const { open, toggle } = useAutoGroupRowDisclosure({ category: 'context', node, done: true })
  // Resolved rather than declared: a form whose fields are unreadable renders
  // the opaque body, and the marker must say what the row actually shows.
  const { rendered, summary, body } = contextBody(form, { content, source, t })

  const toolBlocks = content.length > 0
    && content.every(block => block.type === 'tool-addition' || block.type === 'tool-removal')
    ? content : undefined
  const added = toolBlocks?.flatMap(block => block.type === 'tool-addition' ? [block.toolName] : []) ?? []
  const removed = toolBlocks?.flatMap(block => block.type === 'tool-removal' ? [block.toolName] : []) ?? []
  const single = toolBlocks?.length === 1 ? toolBlocks[0] : undefined
  const toolSummary = toolBlocks === undefined || single !== undefined ? null
    : added.length > 0 && removed.length > 0
      ? t('message.toolsChanged', { added: added.length, removed: removed.length })
      : added.length > 0
        ? t('message.toolsAddedCount', { count: added.length })
        : t('message.toolsRemovedCount', { count: removed.length })

  return (
    <DisclosureRow
      className={css.root}
      icon={toolBlocks !== undefined ? <IconBrowseOutlineRegular size={14} /> : producer.role === 'recall'
        ? <span data-context-recall-icon><ReferenceIconRegular kind="session" /></span>
        : <IconContextInjectionOutlineRegular size={14} />}
      chevronClassName={css.chevron}
      title={single !== undefined ? t(single.type === 'tool-addition' ? 'message.toolAdded' : 'message.toolRemoved', { name: single.toolName }) : t(toolBlocks !== undefined ? 'message.toolsUpdated' : producer.role === 'recall' ? 'message.contextRecall' : 'message.contextInjection')}
      collapsedContent={toolSummary !== null ? (
        <>
          <span className={css.sep} aria-hidden />
          <span className={css.summary}>{toolSummary}</span>
        </>
      ) : toolBlocks !== undefined || producer.label === null ? undefined : (
        /* ToolRow's separator shape: an aria-hidden dot, so the accessible name
           stays the two readable parts and the two disclosure rows expose one
           name shape. A source that names no producer drops the dot with it. */
        <>
          <span className={css.sep} aria-hidden />
          <span className={css.source} data-context-source>{producer.label}</span>
          {summary !== null && (
            <>
              <span className={css.sep} aria-hidden />
              <span className={css.summary} data-context-summary>{summary}</span>
            </>
          )}
        </>
      )}
      keepContentWhenOpen
      open={open && single === undefined}
      expandable={single === undefined}
      expandOnRowClick
      onToggle={toggle}
    >
      <div className={css.body} data-context-injection-body data-context-form={rendered ?? undefined}>
        {toolBlocks === undefined ? body : (
          <div className={css.toolChanges}>
            {added.length > 0 && <div>{t('message.toolsAdded', { names: added.join(', ') })}</div>}
            {removed.length > 0 && <div>{t('message.toolsRemoved', { names: removed.join(', ') })}</div>}
          </div>
        )}
      </div>
    </DisclosureRow>
  )
}
