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
import type { ComponentType } from 'react';
/**
 * 手动压缩回退路径中侧栏打开器的可用性门控（官方 `available ? openCompaction : undefined`）。
 * @param available - `useCompactionPreview` 选出的预览/导航可用性。
 * @param openCompaction - 宿主注入的打开函数。
 * @returns 可用时原样返回打开函数，否则 undefined。
 */
export declare function availableCompactionOpener<T>(available: boolean, openCompaction: T | undefined): T | undefined;
/**
 * 构造 `conversation.chat.node:manual-compaction` 的包裹组件。
 * @param inner - 官方 `ManualCompactionNodeView`。
 * @returns 结构化压缩委托 inner、纯命令生命周期走受控 generic 卡的包裹组件。
 */
export declare function makeAutoManualCompactionNodeView(inner: ComponentType<never>): ComponentType<never>;
/**
 * 构造 `conversation.chat.node:compaction` 的包裹组件。
 * @param inner - 官方 `CompactionNodeView`。
 * @returns 非 progress 委托 inner、progress 渲染受控状态行的包裹组件。
 */
export declare function makeAutoCompactionNodeView(inner: ComponentType<never>): ComponentType<never>;
