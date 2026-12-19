/**
 * `present` 工具视图的受控克隆：调用状态与可展开的持久化结果文本。
 *
 * 上游版本：`@deepseek-ai/dsh-client-ui-deliverables@0.3.0-rc.4`
 * （`PresentRow.tsx`），commit 22a53e17f6。
 *
 * 修改点（仅此一处）：`StartedPresentRow` 原来用本地 `useState(false)` +
 * `useCallback` 管理展开；现在改为调用 props 注入的 `useDisclosure()`，由外层
 * 官方工具树传下来的 hook（本插件在 `AutoToolCallTree` 中替换为
 * `useAutoToolDisclosure`）提供 `expanded` 与 `toggle`，沿用「工具」开关与
 * 收起时机，不新增设置。
 *
 * 保留不动：Preparing 分支（不可展开）、`details` / `expandable` 派生、
 * `open = expanded && details !== ''` 的槽位门控、inspect 的透传、全部
 * `data-*` 属性、CSS 与文案键。上游 `PropsLocale<typeof NS>` 换成等价的本地
 * 文案键联合，运行时仍由 entry 注入 `t`。
 */
import { DisclosureRow, IconDeliverDocRegular, InspectButton } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ToolCallViewProps } from './types.ts'
import css from './PresentRow.module.css'

/** 本行使用的 present 命名空间文案键（上游 `deliverables` 字典的 `row.*` 子集）。 */
type PresentLocaleKey =
  | 'row.title'
  | 'row.preparing'
  | 'row.running'
  | 'row.ok'
  | 'row.error'
  | 'row.stopped'
  | 'row.inspect'

/** 官方 `tool.call.toolview`（key: `present`）注入的 props 的本地声明。 */
export type PresentRowProps = ToolCallViewProps<PresentLocaleKey>

/** 已开始阶段（`start` / `result`）的 props。 */
type StartedPresentRowProps = Exclude<PresentRowProps, { readonly phase: 'preparing' }>

/* v8 ignore next -- Non-expandable rows never invoke DisclosureRow's required toggle callback. */
const noop = (): void => undefined

/** Raw arguments can be partial while a call is streaming. */
function fileNames(raw: string): string {
  let args: unknown
  try { args = JSON.parse(raw) }
  catch { return raw } // Truncated tool JSON remains visible until the call completes.
  if (typeof args !== 'object' || args === null || !('files' in args) || !Array.isArray(args.files)) return raw
  return args.files.flatMap((file: unknown) =>
    typeof file === 'object' && file !== null && 'path' in file && typeof file.path === 'string'
      ? [file.path] : [],
  ).join(', ')
}

/**
 * Render a present call using its recorded arguments and result.
 * @param props - tool call and localized status copy.
 * @returns a status row with a result disclosure.
 */
export function PresentRow(props: PresentRowProps) {
  return props.phase === 'preparing' ? <PreparingPresentRow {...props} /> : <StartedPresentRow {...props} />
}

function PreparingPresentRow({ t }: Extract<PresentRowProps, { phase: 'preparing' }>) {
  return <div data-tool="present" data-state="preparing" aria-label={t('row.preparing')}>
    <DisclosureRow title={t('row.title')} icon={<IconDeliverDocRegular size={14} />}
      open={false} expandable={false} onToggle={noop} running />
  </div>
}

function StartedPresentRow({ block, inspect, t, useDisclosure }: StartedPresentRowProps) {
  const settled = 'kind' in block
  const state = !settled ? 'running' : block.error?.code === 'interrupted' ? 'stopped' : block.isError ? 'error' : 'ok'
  const args = (settled ? block.call?.argsRaw : block.argsRaw) ?? ''
  const output = settled ? block.content.map(item => item.type === 'text' ? item.text : JSON.stringify(item)).join('\n') : ''
  const details = output || (settled && block.error ? `${block.error.name}: ${block.error.code}` : '')
  // 修改点：展开状态来自 props 注入的 disclosure hook（每个 toolview 独立实例），
  // 不再由本组件自己持有 `useState(false)`；外层自动展开 / 收起时机因此直接生效。
  const { expanded, toggle: toggleExpanded } = useDisclosure()
  return <div data-tool="present" data-state={state} data-inspect-scope>
    <DisclosureRow title={t('row.title')}
      icon={<IconDeliverDocRegular size={14} />}
      open={expanded && details !== ''} expandable={details !== ''} expandOnRowClick keepContentWhenOpen
      onToggle={toggleExpanded}
      collapsedContent={<span className={css.summary}><span>{t(`row.${state}`)}</span><span className={css.paths}>{fileNames(args)}</span></span>}>
      <pre className={css.output}>{details}</pre>
      {inspect && <InspectButton label={t('row.inspect')} onClick={inspect} />}
    </DisclosureRow>
  </div>
}
