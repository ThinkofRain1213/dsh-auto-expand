/**
 * 克隆自 `ui-chat/src/client/chat/CommandNodeView.tsx` 的 `ManualCompactionNodeView`
 * 与 `ui-chat/src/client/chat/MessageItem.tsx` 的 `CompactionNodeView` 的**包裹工厂**。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 原则：只接管纯命令/进度行的 disclosure；任何带结构化摘要节点的分支都原样
 * 委托官方 `inner`，因此 `CompactionItem` 的侧栏导航完全不被复制或改写。
 *
 * | entry key | 条件 | 行为 |
 * |---|---|---|
 * | `manual-compaction` | `node.data.compaction !== null` | `inner`（官方 CompactionItem 导航） |
 * | `manual-compaction` | `node.data.compaction === null` | Provider + callRow + 受控 generic 卡（运行中用 `message.compaction.running`） |
 * | `compaction` | `node.data.kind !== 'compaction-progress'` | `inner`（官方 CompactionItem 导航） |
 * | `compaction` | progress（running/interrupted/ended） | Provider + 受控 `AutoCommandStatusRow`（保留官方状态与文案推导） |
 *
 * 坐标来源：两个包装器的 props.node 都是外层 ChatNode（带 `anchorSeq` 与
 * `location`），用 `nodeRowCoordinates(node)` 后在 Provider 内交给子行。
 */
import type { ComponentType, ReactNode } from 'react'
import type {
  ChatViewSlotProps, CommandNode, CompactionSummaryNode,
} from '@deepseek-ai/dsh-client-ui-chat/client'
import { RowCoordinatesContext, nodeRowCoordinates } from '../row-disclosure.ts'
import { AutoCommandStatusRow } from './AutoCommandStatusRow.tsx'
import { AutoCompactionCommandCard } from './AutoCompactionCommandCard.tsx'
import css from './AutoCommandNodeView.module.css'

/** 官方 `CompactionRowInjected['openCompaction']` 的结构形状。 */
type CompactionOpenAction = (seq: number, signal: AbortSignal) => Promise<string | null>

/** 官方注入 hook `useCompactionPreview` 的选择器形状。 */
type UseCompactionPreview = <T>(selector: (available: boolean) => T) => T

interface ManualCompactionNodeShape {
  readonly anchorSeq?: number
  readonly location?: unknown
  readonly data: {
    readonly command: CommandNode
    readonly compaction: CompactionSummaryNode | null
  }
}

/** 自动压缩进度（与官方 `CompactionProgress` 同形）。 */
type CompactionProgressShape =
  | { readonly kind: 'compaction-progress'; readonly status: 'running' }
  | { readonly kind: 'compaction-progress'; readonly status: 'interrupted' }
  | { readonly kind: 'compaction-progress'; readonly status: 'ended'; readonly error?: string }

interface CompactionNodeShape {
  readonly anchorSeq?: number
  readonly location?: unknown
  readonly data: CompactionSummaryNode | CompactionProgressShape
}

/**
 * 手动压缩回退路径中侧栏打开器的可用性门控（官方 `available ? openCompaction : undefined`）。
 * @param available - `useCompactionPreview` 选出的预览/导航可用性。
 * @param openCompaction - 宿主注入的打开函数。
 * @returns 可用时原样返回打开函数，否则 undefined。
 */
export function availableCompactionOpener<T>(available: boolean, openCompaction: T | undefined): T | undefined {
  return available ? openCompaction : undefined
}

interface AutoManualCompactionFallbackProps {
  readonly command: CommandNode
  readonly openCompaction: CompactionOpenAction | undefined
  readonly useCompactionPreview: UseCompactionPreview
  readonly t: ChatViewSlotProps['t']
}

/**
 * `manual-compaction` 的无结构化压缩回退。自身作为独立组件调用注入 hook：
 * 当节点从 null 压缩切到结构化压缩（或反向）时整组件挂载/卸载，wrapper 的
 * Hook 数量不随分支变化。
 */
function AutoManualCompactionFallback({
  command, openCompaction, useCompactionPreview, t,
}: AutoManualCompactionFallbackProps) {
  const available = useCompactionPreview(value => value)
  return (
    <AutoCompactionCommandCard
      node={command}
      openCompaction={availableCompactionOpener(available, openCompaction)}
      t={t}
    />
  )
}

/**
 * 构造 `conversation.chat.node:manual-compaction` 的包裹组件。
 * @param inner - 官方 `ManualCompactionNodeView`。
 * @returns 结构化压缩委托 inner、纯命令生命周期走受控 generic 卡的包裹组件。
 */
export function makeAutoManualCompactionNodeView(inner: ComponentType<never>): ComponentType<never> {
  const Inner = inner as unknown as ComponentType<Record<string, unknown>>

  function AutoManualCompactionNodeView(props: Record<string, unknown>) {
    const node = props.node as ManualCompactionNodeShape | undefined
    const data = node?.data
    // 有结构化压缩 / 形状不符：原样交给官方，保留 CompactionItem 侧栏导航。
    if (data === undefined || data.compaction !== null) return <Inner {...props} />
    const t = props.t as ChatViewSlotProps['t'] | undefined
    const useCompactionPreview = props.useCompactionPreview as UseCompactionPreview | undefined
    // 宿主注入不完整时降级回官方行为，绝不让插件抛 TypeError。
    if (t === undefined || useCompactionPreview === undefined) return <Inner {...props} />
    const openCompaction = props.openCompaction as CompactionOpenAction | undefined
    return (
      <RowCoordinatesContext.Provider value={nodeRowCoordinates(node)}>
        <div className={css.callRow}>
          <AutoManualCompactionFallback
            command={data.command}
            openCompaction={openCompaction}
            useCompactionPreview={useCompactionPreview}
            t={t}
          />
        </div>
      </RowCoordinatesContext.Provider>
    )
  }

  return AutoManualCompactionNodeView as unknown as ComponentType<never>
}

/**
 * 构造 `conversation.chat.node:compaction` 的包裹组件。
 * @param inner - 官方 `CompactionNodeView`。
 * @returns 非 progress 委托 inner、progress 渲染受控状态行的包裹组件。
 */
export function makeAutoCompactionNodeView(inner: ComponentType<never>): ComponentType<never> {
  const Inner = inner as unknown as ComponentType<Record<string, unknown>>

  function AutoCompactionNodeView(props: Record<string, unknown>) {
    const node = props.node as CompactionNodeShape | undefined
    const data = node?.data
    // 已落地的压缩摘要：官方 CompactionItem 侧栏导航原样保留。
    if (data === undefined || data.kind !== 'compaction-progress') return <Inner {...props} />
    const t = props.t as ChatViewSlotProps['t'] | undefined
    if (t === undefined) return <Inner {...props} />
    const title = t('message.compaction.commandTitle')
    let row: ReactNode
    if (data.status === 'running') {
      row = (
        <AutoCommandStatusRow
          title={title}
          state="running"
          summary={t('message.compaction.running')}
          body={null}
          t={t}
        />
      )
    } else {
      const error = data.status === 'interrupted' ? t('message.taskStopped') : data.error
      row = (
        <AutoCommandStatusRow
          title={title}
          state={error === undefined ? 'ok' : 'error'}
          summary={error ?? t('command.done')}
          body={error?.includes('\n') ? error : null}
          t={t}
        />
      )
    }
    return (
      <RowCoordinatesContext.Provider value={nodeRowCoordinates(node)}>
        {row}
      </RowCoordinatesContext.Provider>
    )
  }

  return AutoCompactionNodeView as unknown as ComponentType<never>
}
