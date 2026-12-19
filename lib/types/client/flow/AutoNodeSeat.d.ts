import type { ChatNodeOwnerProps, ChatFlowSlotProps, UsePresentation } from '../contract/slots.ts';
import type { ChatNodeStore } from '../contract/snapshot.ts';
/** `ChatNodeSeat` 的 props：owner 份额 + flow 层传入的座位。 */
export interface AutoNodeSeatProps extends ChatNodeOwnerProps {
    readonly nodeKey: string;
    /** 替换后的 Builder 必须重新绑定 keyed hooks，即使引用与 key 未变。 */
    readonly nodeStore: ChatNodeStore;
    readonly useChatNode: ChatFlowSlotProps['useChatNode'];
    readonly useChatNodeProcess: ChatFlowSlotProps['useChatNodeProcess'];
    readonly usePresentation: UsePresentation;
    readonly useStore: ChatFlowSlotProps['useStore'];
    readonly actions: ChatFlowSlotProps['actions'];
    readonly renderSlot: ChatFlowSlotProps['renderSlot'];
    readonly t: ChatFlowSlotProps['t'];
    readonly useChatNodeBottom: ChatFlowSlotProps['useChatNodeBottom'];
    readonly deferCollapse: boolean;
    readonly useGroupAction: ChatFlowSlotProps['useGroupAction'];
}
/**
 * 订阅、应用 Turn 级可见性，并按稳定的 Context key 分发。
 *
 * 策略读取只选择本座位自己的结论，因此模式变化只重渲染可见性真正改变的座位。
 */
export declare const AutoNodeSeat: import("react").NamedExoticComponent<AutoNodeSeatProps>;
