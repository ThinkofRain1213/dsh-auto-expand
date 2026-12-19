/**
 * 克隆自 `chat/TurnTriggerNodeView.tsx`（57 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 修改点（一处）：`const [open, setOpen] = useState(false)` + 按钮上的
 * `setOpen(!open)` → `useAutoTurnNoticeDisclosure()` 的 `open` / `toggle`。
 * turn-trigger 是组外当前轮独立行：仅当前活跃轮自动展开，历史轮折叠；默认
 * 开关 `turnNoticeAutoExpand` 为开，手动点击按钮仍可覆盖自动结果。
 *
 * 保留不动（关键）：
 *   - 自绘 `<button aria-expanded aria-controls>` 与 `{open && body}` 结构；
 *   - `compact` 分支（手动续写的收据）直接渲染一行，没有按钮/正文，不可展开；
 *   - 图标分派、时钟格式化（`formatMessageClock`）、`NoticeBody`、全部样式与文案。
 *
 * 入口兼容性：官方 entry 传入完整 `ChatNodeViewProps<'turn-trigger'>`；本组件只
 * 消费 `node` / `t`，可直接写回 `conversation.chat.node` 的 `turn-trigger`
 * entry.component，无需工厂或额外注入。
 */
import { useId, type ComponentType } from 'react'
import {
  IconAgentsOutlineRegular, IconClockOutlineRegular, IconBranchOutlineRegular,
  IconChevronDownOutlineRegular, IconContextInjectionOutlineRegular, IconCordisPluginOutlineRegular,
  IconGoalOutlineRegular, IconGlobeOutlineRegular, IconPaperPlaneOutlineRegular, IconPlayOutlineRegular,
  IconTerminalOutlineRegular, type IconProps,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ChatNodeViewProps } from '../contract/slots.ts'
import { formatMessageClock } from '../flow/message-chrome.ts'
import { useAutoTurnNoticeDisclosure } from '../row-disclosure.ts'
import { NoticeBody } from './ContextBody.tsx'
import { turnTriggerDetails, type TurnTriggerIcon } from './turn-trigger.ts'
import css from './TurnTriggerNodeView.module.css'

const TRIGGER_ICONS: Record<TurnTriggerIcon, ComponentType<IconProps>> = {
  continue: IconPlayOutlineRegular,
  request: IconContextInjectionOutlineRegular,
  goal: IconGoalOutlineRegular,
  agent: IconPaperPlaneOutlineRegular,
  team: IconAgentsOutlineRegular,
  subagent: IconAgentsOutlineRegular,
  github: IconBranchOutlineRegular,
  webhook: IconGlobeOutlineRegular,
  schedule: IconClockOutlineRegular,
  job: IconTerminalOutlineRegular,
  plugin: IconCordisPluginOutlineRegular,
}

/** Render recorded trigger attribution above the whole-Turn disclosure. */
export function AutoTurnTriggerNodeView({ node, t }: Pick<ChatNodeViewProps<'turn-trigger'>, 'node' | 't'>) {
  // ── 核心改动：自动展开策略 ──────────────────────────────────────────────
  // 仅当前活跃轮（AutoNodeSeat 提供的 TurnAutoOpenContext.turnOpen）自动展开；
  // 历史轮保持折叠，手动点击仍可覆盖。
  const { open, toggle } = useAutoTurnNoticeDisclosure()
  const bodyId = useId()
  const details = turnTriggerDetails(node.data)
  const TriggerIcon = TRIGGER_ICONS[details.icon]
  if (details.compact) return (
    <div className={css.continuation} data-generation-continuation>
      <span className={css.icon} aria-hidden><TriggerIcon size={14} /></span>
      <span>{t(details.title)}</span>
    </div>
  )
  const date = new Date(node.data.time)
  // `t` 是 Chat 命名空间的窄键翻译函数；复用的 flow/message-chrome.ts 把参数
  // 声明为宽 string 键，与 PendingIconActions 的处理保持一致，仅做类型收窄。
  const time = formatMessageClock(node.data.time, t as unknown as (key: string, params?: Record<string, unknown>) => string)
  return (
    <section className={css.root} data-turn-trigger>
      <button className={css.header} type="button" aria-expanded={open} aria-controls={bodyId} onClick={toggle}>
        <span className={css.icon} aria-hidden><TriggerIcon size={14} /></span>
        <span className={css.title}>{t(details.title)}</span>
        <time className={css.time} dateTime={date.toISOString()}>{time}</time>
        <IconChevronDownOutlineRegular size={12} className={open ? css.openChevron : css.chevron} />
      </button>
      {open && <div id={bodyId} className={css.body}>
        <p className={css.explanation}>{t('message.trigger.explanation')}</p>
        <div className={css.content}><NoticeBody content={node.data.content} source={node.data.source} t={t} /></div>
      </div>}
    </section>
  )
}
