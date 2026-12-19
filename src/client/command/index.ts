/**
 * 命令/压缩受控克隆与接线工厂的统一出口（供 `install-wrappers.ts` 接线）。
 *
 * 对应 entry key：
 *   - `conversation.chat.node` / `command` → `AutoCommandNodeView`（直接组件）
 *   - `conversation.chat.node` / `manual-compaction` → `makeAutoManualCompactionNodeView(inner)`
 *   - `conversation.chat.node` / `compaction` → `makeAutoCompactionNodeView(inner)`
 *   - `conversation.chat.commandview` / `team` → `AutoTeamCommandRow`（直接组件，
 *     必须保留 entry 的 ui-agent-team locale 注入）
 */
export {
  AutoCommandStatusRow,
  type AutoCommandStatusRowProps,
  type CommandRowState,
} from './AutoCommandStatusRow.tsx'
export {
  AutoGenericCommandCard,
  type AutoGenericCommandCardProps,
} from './AutoGenericCommandCard.tsx'
export {
  AutoCompactionCommandCard,
  type AutoCompactionCommandCardProps,
} from './AutoCompactionCommandCard.tsx'
export { AutoCommandNodeView } from './AutoCommandNodeView.tsx'
export {
  availableCompactionOpener,
  makeAutoCompactionNodeView,
  makeAutoManualCompactionNodeView,
} from './AutoCompactionNodeViews.tsx'
export {
  AutoTeamCommandRow,
  type AutoTeamCommandRowProps,
  type AutoTeamCommandTranslate,
} from './AutoTeamCommandRow.tsx'
