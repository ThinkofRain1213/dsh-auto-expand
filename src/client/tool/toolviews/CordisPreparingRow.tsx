/**
 * Argument-free Cordis tool prefix shared by its three card families.
 *
 * 上游版本：`@deepseek-ai/dsh-client-ui-cordis@0.3.0-rc.4`
 * （`CordisPreparingRow.tsx`），commit 22a53e17f6。
 *
 * 克隆说明：本插件只接管 `cordis_define`，该卡片克隆仍需要上游的准备阶段
 * 前缀行。函数体与 `data-*` / `DisclosureRow` 参数逐字保留；`PropsLocale<'cordis'>`
 * 与 `Pick<ToolCallViewProps, 'toolName'>` 换成 `cordis-types.ts` 的等价本地声明。
 */
import type { ReactNode } from 'react'
import { DisclosureRow } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { CordisLocaleKey } from './cordis-types.ts'

/* v8 ignore next -- Non-expandable rows never invoke DisclosureRow's required toggle callback. */
const noop = (): void => undefined

/** 准备阶段前缀行读取的 props（官方 `cordis_define` entry 运行时注入）。 */
export interface CordisPreparingRowProps {
  readonly toolName: string
  readonly t: (key: CordisLocaleKey) => string
  readonly icon: ReactNode
  readonly title: string
  readonly className?: string | undefined
  readonly rowClassName?: string | undefined
  readonly titleClassName?: string | undefined
}

/**
 * Render a Cordis-owned prefix without disclosure.
 * @param props - Cordis prefix, styling, and locale.
 * @returns the preparation row.
 */
export function CordisPreparingRow({
  toolName, t, icon, title, className, rowClassName, titleClassName,
}: CordisPreparingRowProps) {
  return <div data-tool={toolName} data-state="preparing" aria-label={t('a11y.preparing')}>
    <DisclosureRow icon={icon} title={title} className={className} rowClassName={rowClassName}
      titleClassName={titleClassName} open={false} expandable={false} onToggle={noop} running />
  </div>
}
