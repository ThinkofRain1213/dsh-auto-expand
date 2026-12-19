/**
 * 克隆自 `chat/MessageItem.tsx` 中的 `RetryNodeView`、`ModelRetryItem` 及其
 * 最小 helper（`retrySeconds` / `RetryCountdown` / `failureMessage` / `retryIcon`，
 * 上游 47-159 行与 452-459 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 修改点（一处）：`ModelRetryItem` 的 `const [open, setOpen] = useState(false)`
 * + 本地 toggle → `useAutoTurnNoticeDisclosure()` 的 `open` / `toggle`。
 * model-retry 是组外当前轮独立行：仅当前活跃轮自动展开，历史轮折叠；默认开关
 * `turnNoticeAutoExpand` 为开，手动 toggle 仍可覆盖自动结果。
 *
 * 保留不动（关键）：
 *   - 倒计时：deadline 锚定在首次渲染、仅在 `active` 时启动 250ms interval、
 *     到 1 秒即停的 effect，以及 `RetryCountdown` 的派生；
 *   - `active` / `inFlight` / `failed` / `grouped` 的派生与 `retrying` 合并标签；
 *   - `DisclosureRow` 的全部属性（`running` / `open` / `expandable` /
 *     `expandOnRowClick` / `keepContentWhenOpen` / 各 className / collapsedContent）；
 *   - `data-retry-row`、`data-inspect-scope`、`data-active`、`data-failed`；
 *   - 状态文案 key、失败码映射、图标分派、`InspectButton` 与 `inspectRequest` 透传。
 *
 * 样式：所需的重试类名逐字复制到 `AutoRetryNodeView.module.css`（见该文件头部）。
 *
 * 入口兼容性：官方 entry 传入完整 `ChatNodeViewProps<'model-retry'>`；本组件消费
 * `node` / `t` / `inspectRequest` / `stepRunsGrouped`，可直接写回
 * `conversation.chat.node` 的 `model-retry` entry.component，无需工厂或额外注入。
 */
import { memo, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { ModelRetryNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import {
  DisclosureRow, IconWarningOutlineRegular, IconWifiOffOutlineRegular, IconWifiOutlineRegular,
  InspectButton,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ChatNodeViewProps, ChatViewSlotProps } from '../contract/slots.ts'
import { useAutoTurnNoticeDisclosure } from '../row-disclosure.ts'
import a11yCss from '../flow/accessibility.module.css'
import css from './AutoRetryNodeView.module.css'

function retrySeconds(milliseconds: number): number {
  return Math.max(1, Math.ceil(milliseconds / 1_000))
}

interface RetryCountdown {
  deadline: number
  seconds: number
}

function failureMessage(
  message: string,
  code: unknown,
  t: ChatViewSlotProps['t'],
): string {
  if (code === 'ACCOUNT_SIGNED_OUT') return t('message.failure.accountSignedOut')
  if (code === 'INTERRUPTED') return t('message.failure.interrupted')
  if (code === 'ACCOUNT_SIGN_IN_REQUIRED') return t('message.failure.accountSignInRequired')
  if (code === 'QUOTA' || code === 'ACCOUNT_QUOTA') return t('message.failure.quota')
  return code === 'AUTH' ? t('message.failure.auth') : message
}

/** The retry glyph: an empty model answer is a warning; other failures read as connection trouble. */
function retryIcon(node: ModelRetryNode, failed: boolean): ReactNode {
  if (node.failure.code === 'EMPTY_RESPONSE') return <IconWarningOutlineRegular />
  return failed ? <IconWifiOffOutlineRegular /> : <IconWifiOutlineRegular />
}

function ModelRetryItem({ node, active, inFlight, failed, grouped, inspect, t }: {
  node: ModelRetryNode
  /** The retry is waiting out its delay; the countdown runs. */
  active: boolean
  /** The retried request is in flight; the row still reads as retrying, without a countdown. */
  inFlight: boolean
  failed: boolean
  /** Whether the row sits beside step-group headers and uses their type size. */
  grouped: boolean
  inspect: (() => void) | undefined
  t: ChatViewSlotProps['t']
}) {
  // ── 核心改动：自动展开策略 ──────────────────────────────────────────────
  // 仅当前活跃轮（AutoNodeSeat 提供的 TurnAutoOpenContext.turnOpen）自动展开；
  // 历史轮保持折叠，手动 toggle 仍可覆盖。
  const { open, toggle } = useAutoTurnNoticeDisclosure()
  // Anchor the host-scheduled delay to this browser's first render of the
  // retry node. Host event time and Date.now() may belong to different clocks.
  const deadline = useMemo(() => Date.now() + node.delayMs, [node.delayMs, node.seq])
  const scheduledSeconds = retrySeconds(node.delayMs)
  const maximum = node.mode === 'normal' ? node.maxRetries : '∞'
  const [countdown, setCountdown] = useState<RetryCountdown>(() => ({
    deadline,
    seconds: retrySeconds(deadline - Date.now()),
  }))
  const remainingSeconds = countdown.deadline === deadline
    ? countdown.seconds
    : retrySeconds(deadline - Date.now())

  useEffect(() => {
    if (!active) return
    const updateCountdown = (): number => {
      const next = retrySeconds(deadline - Date.now())
      setCountdown(current => (
        current.deadline === deadline && current.seconds === next
          ? current
          : { deadline, seconds: next }
      ))
      return next
    }
    if (updateCountdown() === 1) return
    const timer = window.setInterval(() => {
      if (updateCountdown() === 1) window.clearInterval(timer)
    }, 250)
    return () => { window.clearInterval(timer) }
  }, [active, deadline])

  // The row keeps one retrying state from the delay through the in-flight request, so the label and
  // shimmer do not flip to the settled text for the frames between two attempts.
  const retrying = active || inFlight
  const label = retrying
    ? t('message.retry.active')
    : node.retryState === 'cancelled'
      ? t('message.retry.cancelled')
      : node.retryState === 'started'
        ? t('message.retry.started')
        : t('message.retry.scheduled')
  const seconds = active ? remainingSeconds : scheduledSeconds

  const status = t('message.retry.status', { label, retry: node.retry, maximum, seconds })
  const title = t('message.retry.title', { label, retry: node.retry, maximum })
  const remaining = t('message.retry.countdown', { seconds })
  return (
    <div className={grouped ? css.retryBesideGroups : undefined} data-retry-row data-inspect-scope
      data-active={retrying || undefined} data-failed={failed || undefined}>
      <span className={a11yCss.visuallyHidden} role="status" aria-atomic="true">{status}</span>
      <DisclosureRow icon={retryIcon(node, failed)} title={title}
        rowClassName={css.retryRow} leadingClassName={css.retryLeading} titleClassName={css.retryTitle}
        running={retrying} open={open} expandable expandOnRowClick keepContentWhenOpen onToggle={toggle}
        collapsedContent={<>
          <span className={css.retrySeparator} data-shimmer-decoration aria-hidden />
          <span className={css.retryProgress}>{remaining}</span>
        </>}>
        <div className={css.retryDetails}>
          <div>
            <span className={css.retryDetailLabel}>{t('message.retry.delay')}</span>
            {t('duration.milliseconds', { milliseconds: Math.round(node.delayMs) })}
          </div>
          <div>
            <span className={css.retryDetailLabel}>{t('message.retry.failure')}</span>
            {failureMessage(node.failure.message, node.failure.code, t)}
          </div>
        </div>
        {inspect !== undefined && <InspectButton label={t('message.retry.inspect')} onClick={inspect} />}
      </DisclosureRow>
    </div>
  )
}

/** Correlated retry-chain keyed Chat renderer. */
export const AutoRetryNodeView = memo(function AutoRetryNodeView({
  node, inspectRequest, stepRunsGrouped, t,
}: Pick<ChatNodeViewProps<'model-retry'>, 'node' | 'inspectRequest' | 'stepRunsGrouped' | 't'>) {
  const { current, failed, inFlight } = node.data
  const inspect = useMemo(() => inspectRequest === undefined
    ? undefined
    : () => { inspectRequest(current.turn, current.step) }, [inspectRequest, current.turn, current.step])
  return <ModelRetryItem node={current} active={current.retryState === 'scheduled'} inFlight={inFlight} failed={failed} grouped={stepRunsGrouped === true} inspect={inspect} t={t} />
})
