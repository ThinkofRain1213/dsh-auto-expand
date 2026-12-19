/**
 * 三个额外工具视图（`skill` / `present` / `cordis_define`）的统一入口。
 *
 * 官方这三个 keyed toolview 不读取外层 `ToolCallTree` 传入的 `useDisclosure`，
 * 只在内部各自 `useState(false)`，因此自动展开对它们不生效。本目录把它们克隆为
 * 受控组件：展开状态改由 props 注入的 `useDisclosure()` 提供，其余行为、
 * 文案键、inspect 透传、来源页签与 CSS 保持上游原样。
 *
 * `AUTO_TOOLVIEW_COMPONENTS` 是供 `install-wrappers.ts` 接线的只读描述：把每条
 * 的 `component` 换到官方 `tool.call.toolview` 对应 key 的 entry 上即可；entry 的
 * `locale` / `inject` / `children` / `store` 不变，运行时会原样把 `t`、
 * `useInventory` / `useLoaded`、`useDisclosure`、`inspect` 等 props 传给克隆。
 */
import type { ComponentType } from 'react'
import { CordisDefineRow } from './CordisDefineRow.tsx'
import { PresentRow } from './PresentRow.tsx'
import { SkillRow } from './SkillRow.tsx'

/** 受控克隆覆盖的三个官方 toolview key。 */
export type AutoToolViewKey = 'skill' | 'present' | 'cordis_define'

/** 一条供接线使用的只读描述。 */
export interface AutoToolViewComponent {
  /** 官方 `tool.call.toolview` entry 的 `options.key`。 */
  readonly key: AutoToolViewKey
  /** 替换 entry.component 的克隆组件；props 由官方 entry 运行时注入。 */
  readonly component: ComponentType<any>
}

/** 三个受控克隆组件（顺序固定：skill → present → cordis_define）。 */
export const AUTO_TOOLVIEW_COMPONENTS: ReadonlyArray<AutoToolViewComponent> = Object.freeze([
  { key: 'skill', component: SkillRow },
  { key: 'present', component: PresentRow },
  { key: 'cordis_define', component: CordisDefineRow },
])

export { CordisDefineRow, PresentRow, SkillRow }
export type { SkillRowProps } from './SkillRow.tsx'
export type { PresentRowProps } from './PresentRow.tsx'
export type { CordisDefineRowProps } from './CordisDefineRow.tsx'
