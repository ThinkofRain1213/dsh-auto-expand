/**
 * `cordis_define` 工具视图的受控克隆：只读定义卡片，含 Host / Client 源码
 * 页签与结果输出。
 *
 * 上游版本：`@deepseek-ai/dsh-client-ui-cordis@0.3.0-rc.4`（`CordisDefineRow.tsx`），
 * commit 22a53e17f6。
 *
 * 修改点（仅此一处）：`StartedCordisDefineRow` 原来用本地 `useState(false)` +
 * `useCallback` 管理展开；现在改为调用 props 注入的 `useDisclosure()`，由外层
 * 官方工具树传下来的 hook（本插件在 `AutoToolCallTree` 中替换为
 * `useAutoToolDisclosure`）提供 `expanded` 与 `toggle`，沿用「工具」开关与
 * 收起时机，不新增设置。
 *
 * 保留不动：`selectedSource` 本地页签状态（默认 Client 有源码时选 Client，
 * 否则 Host；不可用的页签禁用）、`activeSource` / `activeCode` 派生、
 * Host / Client 源码视图、输出与错误样式、准备阶段前缀行、inspect 透传、
 * 官方 entry 的 `inject` 注入的 `useInventory` / `useLoaded`、全部 `data-*`
 * 属性与文案键。文案继续走 props 的 `t`，克隆不注册字典。
 */
import { useId, useState } from 'react'
import {
  CodeBlock, DisclosureRow, IconCodeOutlineRegular, InspectButton,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  PreparingToolCall, StartedToolCall, ToolResultNode, ToolViewCommonProps,
} from './types.ts'
import { cordisDefineCard, type CordisToolState } from './card-model.ts'
import type { CordisDefineInjectedProps, CordisLocaleKey } from './cordis-types.ts'
import { cordisVisibleStatus, type CordisVisibleStatus } from './status.ts'
import css from './CordisDefineRow.module.css'
import { CordisPreparingRow } from './CordisPreparingRow.tsx'

type CordisDefineCommonProps = ToolViewCommonProps<CordisLocaleKey> & CordisDefineInjectedProps

/** Full card props composed by the keyed Tool slot. */
export type CordisDefineRowProps =
  | (CordisDefineCommonProps & { readonly phase: 'preparing'; readonly block: PreparingToolCall })
  | (CordisDefineCommonProps & { readonly phase: 'start'; readonly block: StartedToolCall })
  | (CordisDefineCommonProps & { readonly phase: 'result'; readonly block: ToolResultNode })

/** 已开始阶段（`start` / `result`）的 props。 */
type StartedCordisDefineRowProps = Exclude<CordisDefineRowProps, { readonly phase: 'preparing' }>

type CardReading = CordisVisibleStatus | 'removed'
type SourceTab = 'client' | 'host'

const READING_LABELS = {
  idle: 'status.idle',
  'client-pending': 'status.clientPending',
  running: 'status.running',
  removed: 'status.removed',
} as const satisfies Record<CardReading, CordisLocaleKey>

function stateStatus(state: CordisToolState): CordisLocaleKey | null {
  switch (state) {
    case 'running': return 'a11y.defining'
    case 'error': return 'a11y.failed'
    case 'stopped': return 'a11y.stopped'
    default: return null
  }
}

/** Render one immutable Package definition. */
export function CordisDefineRow(props: CordisDefineRowProps) {
  if (props.phase === 'preparing') return <CordisPreparingRow {...props}
    icon={<IconCodeOutlineRegular size={14} />} title={props.t('row.defineTitle')}
    className={css.card} rowClassName={css.row} titleClassName={css.title} />
  return <StartedCordisDefineRow {...props} />
}

function StartedCordisDefineRow({
  callId, block, inspect, useInventory, useLoaded, t, useDisclosure,
}: StartedCordisDefineRowProps) {
  const card = cordisDefineCard(block)
  const inventory = useInventory(snapshot => snapshot)
  const loaded = useLoaded(snapshot => snapshot)
  // 修改点：展开状态来自 props 注入的 disclosure hook（每个 toolview 独立实例），
  // 不再由本组件自己持有 `useState(false)`；外层自动展开 / 收起时机因此直接生效。
  const { expanded, toggle: onToggle } = useDisclosure()
  const [selectedSource, setSelectedSource] = useState<SourceTab>(card.clientCode !== null ? 'client' : 'host')
  const sourcePanelId = useId()

  const row = card.pluginId === null
    ? undefined
    : inventory.rows.find(candidate => candidate.pluginId === card.pluginId)
  const reading: CardReading = card.pluginId !== null && inventory.removed.has(card.pluginId)
    ? 'removed'
    : row !== undefined && card.packageId !== null
      ? cordisVisibleStatus(row, card.packageId, loaded)
      : 'idle'
  const name = card.name ?? callId
  const expandable = card.hostCode !== null || card.clientCode !== null || card.output !== null
  const open = expanded && expandable
  const a11yState = stateStatus(card.state)
  const hasSource = card.clientCode !== null || card.hostCode !== null
  const activeSource: SourceTab = selectedSource === 'client' && card.clientCode !== null
    ? 'client'
    : selectedSource === 'host' && card.hostCode !== null
      ? 'host'
      : card.clientCode !== null ? 'client' : 'host'
  const activeCode = activeSource === 'client' ? card.clientCode : card.hostCode

  return (
    <div
      className={css.card}
      data-inspect-scope
      data-tool="cordis_define"
      data-state={card.state}
      data-terminal={reading === 'removed' || undefined}
      data-cordis-plugin-id={card.pluginId ?? undefined}
      data-cordis-package-id={card.packageId ?? undefined}
      data-cordis-status={reading}
    >
      {a11yState !== null && <span className={css.visuallyHidden}>{t(a11yState)}</span>}
      <DisclosureRow
        rowClassName={css.row}
        titleClassName={css.title}
        chevronClassName={css.chevron}
        icon={<IconCodeOutlineRegular size={14} />}
        title={t('row.defineTitle')}
        open={open}
        expandable={expandable}
        expandOnRowClick
        keepContentWhenOpen
        onToggle={onToggle}
        collapsedContent={(
          <>
            <span className={css.separator} aria-hidden />
            <span className={card.errorSummary === null ? css.name : css.errorSummary}>
              {card.errorSummary ?? name}
            </span>
            {card.errorSummary === null && (
              <span className={css.purpose}>{card.purpose ?? t('purpose.missing')}</span>
            )}
            {card.pluginId !== null && (
              <span className={css.readout}>
                <span className={css.statusLabel}>{t(READING_LABELS[reading])}</span>
              </span>
            )}
          </>
        )}
      >
        <div className={css.bodyWrap}>
          {hasSource && activeCode !== null && (
            <section className={css.sourceCard}>
              <div className={css.sourceTabs} role="tablist" aria-label={t('body.source')}>
                {(['client', 'host'] as const).map((source) => {
                  const available = source === 'client' ? card.clientCode !== null : card.hostCode !== null
                  return (
                    <button
                      key={source}
                      id={`${sourcePanelId}-${source}`}
                      type="button"
                      role="tab"
                      aria-controls={sourcePanelId}
                      aria-selected={activeSource === source}
                      className={activeSource === source ? `${css.sourceTab} ${css.sourceTabActive}` : css.sourceTab}
                      disabled={!available}
                      onClick={() => { setSelectedSource(source) }}
                    >
                      {t(source === 'client' ? 'body.clientCode' : 'body.hostCode')}
                    </button>
                  )
                })}
              </div>
              <div
                id={sourcePanelId}
                className={css.sourcePanel}
                role="tabpanel"
                aria-labelledby={`${sourcePanelId}-${activeSource}`}
              >
                <CodeBlock
                  toolbarLabels={{ codeLabel: t('codeBlock.title'), wrapLabel: t('codeBlock.wrap'), unwrapLabel: t('codeBlock.unwrap') }}
                  code={activeCode}
                  lang="javascript"
                  copyLabel={t('body.copy')}
                  copiedLabel={t('body.copied')}
                  className={css.sourceCode}
                />
              </div>
            </section>
          )}
          {card.output !== null && (
            <section className={css.codeSection}>
              <div className={css.sectionLabel}>{t('body.output')}</div>
              <pre className={css.output} data-error={card.state === 'error' || undefined}>{card.output}</pre>
            </section>
          )}
          {card.pluginId !== null && <div className={css.panelHint}>{t('panel.hint')}</div>}
          {inspect !== undefined && (
            <InspectButton label={t('action.inspect')} onClick={inspect} />
          )}
        </div>
      </DisclosureRow>
    </div>
  )
}
