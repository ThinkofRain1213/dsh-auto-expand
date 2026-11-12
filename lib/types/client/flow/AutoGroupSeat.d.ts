/**
 * 克隆自 `chat/ChatGroupSeat.tsx`（203 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.2.2-rc.1，commit 66491b05e3
 *
 * 修改点（七处，其余逐字保留）：
 *   1. 本地 `useDisclosure()` → `useAutoDisclosure(!closed)`：body 默认展开，
 *      group 关闭时自动折叠一次（这是本插件的核心行为）。
 *   2. 新增自动展开时的滚动定位：官方 `toggle` 里有 `initialize(...)`，
 *      但自动展开不经过它，必须在同一帧显式补上（`initialize` + `realign`）。
 *   3. 新增 `GroupOpenContext.Provider`：把 body 展开状态下发给内层行（P3 思考块 / P7 工具行）。
 *   4. `useProcessScroll` 解构出新增的 `realign`。
 *   5. body 增加内联 `style`（自定义高度）：由 `groupHeight()` 算出 `max-height`
 *      （留空时另加 `overflow-y: visible`）。`capped` 判据本身不动——它仍决定
 *      class 与渐隐效果，判据函数只是消费它的结果。
 *   6. 组关闭首帧保留实际高度：复用官方 `shownCap` 生命周期，
 *      `resolveClosingHeight()` 决定这一帧是记录当前设置还是沿用旧样式。
 *   7. 把 `members !== undefined` 作为 body 的**实际挂载**信号传给
 *      `useProcessScroll`：本组件在 `members === undefined` 时返回 `null`，
 *      首帧没有 body；没有这个信号，观察器与定位在就绪后永远不会重建。
 *
 * 保留不动（关键）：
 *   - `capped` 计算 → 400px 高度上限（官方逐字保留，见 spec/MOTION-PLAN.md 6.4）
 *   - `useGroupHeaderAction` → header 显隐动画
 *   - `bodyRef = useGroupAction(grouped && !open, reveal)` → 折叠动画与焦点保护
 *   - `useProcessScroll` → 内部滚动跟随与边缘渐变
 *   - 全部 `data-*` 属性 → 官方 CSS 与测试依赖
 */
import { type ComponentProps } from 'react';
import type { GroupKey } from '@deepseek-ai/dsh-client-ui-conversation/client';
import type { ChatFlowSlotProps } from '../contract/slots.ts';
import { AutoNodeSeat } from './AutoNodeSeat.tsx';
/** 座位 props：去掉 `nodeKey`/`groupPart` 后的 `AutoNodeSeat` props。 */
type SeatProps = Omit<ComponentProps<typeof AutoNodeSeat>, 'nodeKey' | 'groupPart'>;
/** `AutoGroupSeat` 的 props。 */
export type AutoGroupSeatProps = SeatProps & {
    readonly groupKey: GroupKey;
    readonly useChatGroup: ChatFlowSlotProps['useChatGroup'];
    readonly useGroupHeaderAction: ChatFlowSlotProps['useGroupHeaderAction'];
    /**
     * 读整个 Chat 快照。
     *
     * 本组两个坐标必须**逐成员**判断（「是不是最新一批」「是不是最新一条已开始的」），
     * 而 `useChatNode` 只能在固定 key 上取一个节点、不能遍历成员列表，所以这里
     * 直接读快照里的节点存储。
     */
    readonly useChat: ChatFlowSlotProps['useChat'];
};
/**
 * 渲染一个 process group：本地自动展开策略 + 现有的外层 Turn 可见性。
 *
 * 与官方唯一的语义差异：body 的初始展开状态由 `!closed` 决定，而非恒为折叠。
 */
export declare const AutoGroupSeat: import("react").NamedExoticComponent<AutoGroupSeatProps>;
export {};
