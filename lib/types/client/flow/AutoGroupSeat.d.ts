/**
 * 克隆自 `chat/ChatGroupSeat.tsx`（212 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * rc.4 同步：`IconAgentsOutlineRegular`、`LiveProcessTitle.thinking` + `thinkingTitle`、
 * 运行中标题选择、`stepRunsGrouped` 判断（改用插件 `flow-utils.ts` 的同名函数）。
 *
 * 修改点（九处，其余逐字保留）：
 *   1. 本地 `useDisclosure()` → `useAutoDisclosure(controller.autoOpen, groupResetVersion)`：
 *      body 跟随当前轮窗口与三维判据自动展开/收起，并保留手动覆盖语义。
 *   2. 新增自动展开时的滚动定位：官方 `toggle` 里有 `initialize(...)`，
 *      但自动展开不经过它，必须在同一帧显式补上（`initialize` + `realign`）。
 *   3. 新增 `GroupOpenContext.Provider`：把 body 展开状态下发给内层行（P3 思考块 / P7 工具行）。
 *   4. `useProcessScroll` 解构出新增的 `realign`。
 *   5. body 增加内联 `style`（自定义高度）：由 `groupHeight()` 算出 `max-height`
 *      （留空时另加 `overflow-y: visible`）。`capped` 判据本身不动——它仍决定
 *      class 与渐隐效果，判据函数只是消费它的结果。
 *   6. body 接入三维收起 controller，并通过 context 下发独立 registry 与 reset 代次；
 *      行级 `auto` 仍使用旧的自动展开窗口公式。
 *   7. 自动收起前把 body 内焦点交给标题按钮，避免官方焦点保护重新展开 body。
 *   8. 组关闭首帧保留实际高度：复用官方 `shownCap` 生命周期，
 *      `resolveClosingHeight()` 决定这一帧是记录当前设置还是沿用旧样式。
 *   9. 把 `members !== undefined` 作为 body 的**实际挂载**信号传给
 *      `useProcessScroll`：本组件在 `members === undefined` 时返回 `null`，
 *      首帧没有 body；没有这个信号，观察器与定位在就绪后永远不会重建。
 *
 * 保留不动（关键）：
 *   - `capped` 计算 → 400px 高度上限（官方逐字保留，见 spec/MOTION-PLAN.md 6.4）
 *   - `useGroupHeaderAction` → header 显隐动画
 *   - `actionBodyRef = useGroupAction(grouped && !open, reveal)` → 折叠动画与焦点保护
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
 * body 的自动展开与一次性 reset 由当前轮窗口和三维判据编排，而非官方恒为折叠。
 */
export declare const AutoGroupSeat: import("react").NamedExoticComponent<AutoGroupSeatProps>;
export {};
