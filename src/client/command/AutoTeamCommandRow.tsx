/**
 * 克隆自 `ui-agent-team/src/client/TeamCommandRow.tsx`（66 行）与
 * `TeamCommandRow.module.css`（44 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-agent-team@0.3.0-rc.4，commit 22a53e17f6
 *
 * 修改点（一处）：
 *   - 官方 `useState(false)` → `useAutoGroupRowDisclosure({ category: 'command',
 *     done: !running })`。行坐标由外层 `AutoCommandNodeView` 的
 *     `RowCoordinatesContext.Provider` 提供。
 *
 * 保留不动：标题/摘要/错误样式/`TextShimmer`/`data-team-command`/`data-state`/
 * `aria-busy`、`expandable = body !== undefined && body !== '' && (failed ||
 * body.includes('\n'))`、`open = expanded && expandable`、`onToggle`、正文 pre。
 * `t` 仍由 entry 保留的 ui-agent-team locale 注入（本文件不 import 其 locale，
 * 也不值 import `@deepseek-ai/dsh-util-values`）。
 */
import { DisclosureRow, IconAgentsOutlineRegular, TextShimmer } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { CommandNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import { useAutoGroupRowDisclosure } from '../row-disclosure.ts'
import css from './AutoTeamCommandRow.module.css'

/**
 * ui-agent-team 命名空间里命令行用到的翻译函数最小结构。
 * 官方 `PropsLocale<'agent-team'>['t']` 接受更宽的键集合，可赋给此类型。
 */
export type AutoTeamCommandTranslate = (
  key: 'command.title' | 'command.running' | 'command.done' | 'command.failed' | 'command.failedReason',
  params?: Record<string, unknown>,
) => string

/** `AutoTeamCommandRow` 的 props（对应官方 `Pick<TeamCommandRowProps, 'node' | 't'>`）。 */
export interface AutoTeamCommandRowProps {
  readonly node: CommandNode
  readonly t: AutoTeamCommandTranslate
}

const TEAM_ICON = <IconAgentsOutlineRegular size={14} />

/**
 * 官方 `assertNever` 的本地最小替代（避免值 import 非平台包）。
 * @param value - 不可能到达的联合分支值。
 * @returns 永不返回。
 */
function assertNever(value: never): never {
  throw new Error(`Unexpected Team command outcome: ${String(value)}`)
}

/**
 * 生成团队命令摘要（官方同逻辑）。
 * @param node - 命令数据。
 * @param t - ui-agent-team 注入的翻译函数。
 * @returns 折叠态摘要。
 */
function commandSummary(node: CommandNode, t: AutoTeamCommandTranslate): string {
  const outcome = node.outcome
  if (outcome === null) return t('command.running')
  switch (outcome.kind) {
    case 'success':
      return outcome.text || t('command.done')
    case 'error': {
      const reason = outcome.text?.trim().split(/\r?\n/u)[0]
      return reason ? t('command.failedReason', { reason }) : t('command.failed')
    }
    /* v8 ignore next -- CommandNode restricts outcomes to success or error. */
    default: return assertNever(outcome.kind)
  }
}

/**
 * 渲染记录的团队命令：共享智能体图标与受控 disclosure。
 * @param props - 命令记录与本地化 Team 文案。
 * @returns 结果行；已记录的失败与多行输出保持可展开。
 */
export function AutoTeamCommandRow({ node, t }: AutoTeamCommandRowProps) {
  const running = node.outcome === null
  // 核心改动：官方恒折叠的 useState 换成组内命令行的自动 disclosure。
  const { open: expanded, toggle: toggleExpanded } = useAutoGroupRowDisclosure({
    category: 'command',
    done: !running,
  })
  const failed = node.outcome?.kind === 'error'
  const summary = commandSummary(node, t)
  const body = node.outcome?.text
  const expandable = body !== undefined && body !== '' && (failed || body.includes('\n'))
  return (
    <div
      className={css.root}
      data-team-command
      data-state={running ? 'running' : failed ? 'error' : 'ok'}
      aria-busy={running || undefined}
    >
      <DisclosureRow
        icon={TEAM_ICON}
        title={t('command.title')}
        titleClassName={css.title}
        running={running}
        open={expanded && expandable}
        expandable={expandable}
        expandOnRowClick
        keepContentWhenOpen
        onToggle={toggleExpanded}
        collapsedContent={(
          <>
            <span className={css.separator} data-shimmer-decoration aria-hidden />
            <span className={css.summary} data-error={failed || undefined}>
              <TextShimmer>{summary}</TextShimmer>
            </span>
          </>
        )}
      >
        <pre className={css.body} data-error={failed || undefined}>{body}</pre>
      </DisclosureRow>
    </div>
  )
}
