/**
 * 克隆自 `chat/use-process-scroll.ts`（88 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 修改点（三处，其余逐字保留）：
 *   1. `sync` 的 resize 分支不再用当次几何重判跟随意图。
 *      **根因**：body 默认开启滚动锚定（`overflow-anchor: auto`），内容在
 *      视口上方变高时浏览器会主动改 `scrollTop`。`ScrollFollow.sample()` 把
 *      「scrollTop 变了」当成「读者滚了」，于是把跟随关掉。本插件 P3 的思考
 *      自动展开正是"body 内部一次性大幅长高"的来源，因此典型触发场景是
 *      大段思考展开。跟随一旦被关掉不会自恢复（`toBottom` 是唯一恢复路径，
 *      而它的入口条件就是"已在跟随"），于是表现为滚动永久失效，直到读者
 *      手动滚到底。
 *   2. 新增 `realign()`：立即执行一次 resize 校准。
 *      `initialize()` 只是记下意图，要等**下一次** `sync('resize')` 才被消费；
 *      自动展开若在此之后没有尺寸变化，这次定位就永远丢失。`realign` 让
 *      调用方能在 DOM 更新后的同一帧里把意图兑现。
 *   3. 新增 `bodyReady` 生命周期。`AutoGroupSeat` 在 `members === undefined`
 *      时返回 `null`，因此首帧 `bodyRef.current === null`：绑定 effect 提前
 *      返回，之后 `members` 到位却没有依赖变化 —— ResizeObserver 永远不会
 *      重建，定位意图也永远没人兑现（真机表现为 body 停在顶部）。把就绪
 *      信号纳入依赖后，就绪的那一帧重新绑定并立即兑现登记过的定位；
 *      `interrupt()`、无效 body 与 cleanup 都丢弃无法兑现的意图，避免读者
 *      接管之后仍被旧 jump 拽走。
 *
 * 逐字保留其余部分：这是 group body 的内部滚动跟随与边缘渐变，与
 * `AutoGroupSeat` 的 400px 上限配合工作。简化会改变手感，因此不做精简。
 */
import { type DOMAttributes, type RefObject } from 'react';
/** 滚动容器的上下边缘是否还有内容。 */
interface ScrollEdges {
    readonly canScrollUp: boolean;
    readonly canScrollDown: boolean;
}
/**
 * 观察一个 group 的 body 与内容，不与外层转录的跟随意图耦合。
 * 滚轮、触摸开始、任意指针按下，以及未被阻止的滚动按键都会中断进行中的动画，
 * 包括来自可编辑控件的事件；随后由位置采样决定跟随意图。
 * @param bodyRef - 带上限的滚动 body。
 * @param contentRef - 无上限的内容元素，其尺寸变化报告增长。
 * @param open - 本地展开状态。
 * @param grouped - 当前展示模式是否保留 group 的高度上限。
 * @param bodyReady - body 是否已实际挂载（`AutoGroupSeat` 传 `members !== undefined`）。
 *   首帧为假时 body 不存在，观察器与定位都必须等到它变真。
 * @returns 边缘渐变、DOM 事件绑定、一次性定位意图的登记，以及立即兑现它的校准。
 */
export declare function useProcessScroll(bodyRef: RefObject<HTMLDivElement | null>, contentRef: RefObject<HTMLDivElement | null>, open: boolean, grouped: boolean, bodyReady: boolean): {
    edges: ScrollEdges;
    events: Pick<DOMAttributes<HTMLDivElement>, 'onScroll' | 'onWheel' | 'onTouchStart' | 'onPointerDown' | 'onKeyDown'>;
    initialize: (position: 'top' | 'bottom') => void;
    realign: () => void;
};
export {};
