import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client';
import type { ChatViewSlotProps, UsePresentation } from '../contract/slots.ts';
/** `AutoReasoningRow` 的 props。 */
export interface AutoReasoningRowProps {
    /**
     * 该思考块所属 `assistant-step` 节点的 `step`（模型输出轮次，**批次坐标**）。
     *
     * 「下一批操作出现时」用它与组内最新 step 比较——同一次模型输出里派发的
     * 操作共享同一 step，所以同批节点会**一起**保持展开。
     */
    readonly step: number;
    /**
     * 该思考块所属 `assistant-step` 节点的 `anchorSeq`（节点序号，**操作坐标**）。
     *
     * 「下一条操作出现时」用它与组内最新 anchorSeq 比较。这个值是**节点级**的
     * （`assistant.ts:266`：`firstVisibleSeq ?? settled.seq`），本 step 内的任一段
     * 思考共享它——因此同一节点内的多段思考在操作级判据下同进同退，这是语义本身
     * 的结果，不是缺陷。
     */
    readonly anchorSeq: number;
    /** 完整或流式思考文本。 */
    text: string;
    /** 该块是否为流式尾部。 */
    running: boolean;
    /** 正文是否作为文本选择源（只有已结算的持久消息才提供）。 */
    textInteractionSource?: boolean;
    /** 本行思考正文的 Body Slot 渲染器。 */
    renderSlot: PropsRenderSlots<'conversation.chat.reasoning.body'>['renderSlot'];
    /** 实时展示策略（决定折叠态是否显示摘要预览）。 */
    usePresentation: UsePresentation;
    t: ChatViewSlotProps['t'];
}
/**
 * 渲染一段助手思考，收起时机由设置决定（默认「下一条操作出现时」）。
 *
 * 折叠态的摘要省略双星号标记；展开态渲染完整 Markdown。
 * 模式变化只切换 CSS 显示，不卸载折叠态摘要。
 * @param props - 思考文本、两个坐标、流式状态、渲染座位与本地化。
 * @returns 思考的 disclosure。
 */
export declare const AutoReasoningRow: import("react").NamedExoticComponent<AutoReasoningRowProps>;
