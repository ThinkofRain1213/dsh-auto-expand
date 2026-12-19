/**
 * 克隆自 `ui-chat/src/client/chat/CommandStatusRow.tsx`（60 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 修改点（一处）：
 *   - 官方 `useState(false)` → `useAutoGroupRowDisclosure({ category: 'command',
 *     done: state !== 'running' })`。行坐标由外层 `AutoCommandNodeView` /
 *     压缩节点 wrapper 的 `RowCoordinatesContext.Provider` 提供；自动展开继续走
 *     autoOpenFor 判据（设置卡对命令结果只提供三档，无「本条完成时」）、手动
 *     override、Turn reset 与手动行登记核心。没有 Provider 时
 *     `GroupOpenContext` 的默认 `auto` 为假，保持官方恒折叠行为。
 *
 * 保留不动：`open = expanded && body !== null`、`expandable = body !== null`、
 * `onToggle`、`running`、state 文案、错误样式、`TextShimmer`、全部 `data-*`、
 * a11y 播报与 `memo`。
 */
import { memo, useMemo } from 'react'
import type { ChatViewSlotProps } from '../contract/slots.ts'
import { DisclosureRow, IconApiOutlineRegular, TextShimmer } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useAutoGroupRowDisclosure } from '../row-disclosure.ts'
import a11yCss from '../flow/accessibility.module.css'
import css from './AutoCommandStatusRow.module.css'

/** 命令行状态（官方同值）。 */
export type CommandRowState = 'running' | 'ok' | 'error'

const COMMAND_ICON = <IconApiOutlineRegular size={14} />

/** `AutoCommandStatusRow` 的 props（官方 `CommandStatusRowProps`）。 */
export interface AutoCommandStatusRowProps {
  title: string
  state: CommandRowState
  summary: string
  body: string | null
  t: ChatViewSlotProps['t']
}

/**
 * 渲染运行中或已结算的命令状态，支持可选的多行详情自动展开。
 * @param props - 本地化文案、状态与可展开正文。
 * @returns 状态行。
 */
export const AutoCommandStatusRow = memo(function AutoCommandStatusRow({
  title, state, summary, body, t,
}: AutoCommandStatusRowProps) {
  // 核心改动：官方恒折叠的 useState 换成组内命令行的自动 disclosure。
  const { open: expanded, toggle } = useAutoGroupRowDisclosure({
    category: 'command',
    done: state !== 'running',
  })
  const running = state === 'running'
  const open = expanded && body !== null
  const collapsedContent = useMemo(() => (
    <>
      <span className={css.separator} data-shimmer-decoration aria-hidden />
      <span className={css.summary} data-error={state === 'error' || undefined}>
        <TextShimmer>{summary}</TextShimmer>
      </span>
    </>
  ), [state, summary])
  const content = useMemo(() => open
    ? <pre className={css.body} data-error={state === 'error' || undefined}>{body}</pre>
    : undefined, [body, open, state])
  return (
    <div className={css.root} data-variant="others" data-state={state}>
      {state === 'running' && <span className={a11yCss.visuallyHidden}>{t('row.running')}</span>}
      {state === 'error' && <span className={a11yCss.visuallyHidden}>{t('row.failed')}</span>}
      <DisclosureRow
        leadingClassName={css.leading}
        titleClassName={css.title}
        icon={COMMAND_ICON}
        title={title}
        running={running}
        open={open}
        expandable={body !== null}
        expandOnRowClick
        keepContentWhenOpen
        onToggle={toggle}
        collapsedContent={collapsedContent}
      >
        {content}
      </DisclosureRow>
    </div>
  )
})
