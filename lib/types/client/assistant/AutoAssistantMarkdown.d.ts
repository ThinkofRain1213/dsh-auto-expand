import type { MarkdownFileMentions } from '@deepseek-ai/dsh-client-ui-primitives/client';
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client';
import type { ChatNodeOwnerProps, ChatViewSlotProps, UseGroupAction, UsePresentation } from '../contract/slots.ts';
import type { AssistantBlock } from '../contract/snapshot.ts';
/**
 * 克隆自 `chat/AssistantMarkdown.tsx:23-28`。
 *
 * 图片目标（忽略 query/fragment 后缀）的独立回退解析。
 * @param base - 渲染时的规范 `document.baseURI`。
 * @param value - 作者书写的 Markdown 目标；URL 转义只解码一次。
 * @returns 绝对 Web 或 Desktop file-API URL；不支持的协议与非本地路径返回 undefined。
 */
export declare function localPathMediaUrl(base: string, value: string): string | undefined;
/** `AutoAssistantMarkdown` 的 props。 */
export interface AutoAssistantMarkdownProps extends Pick<PropsRenderSlots<'conversation.chat.reasoning.body' | 'conversation.chat.message.images'>, 'renderSlot'>, Pick<ChatNodeOwnerProps, 'loadImage'> {
    /** 该 `assistant-step` 节点的 `step`（模型输出轮次，批次坐标），转发给每个思考行。 */
    step: number;
    /** 该 `assistant-step` 节点的 `anchorSeq`（节点序号，操作坐标），转发给每个思考行。 */
    anchorSeq: number;
    /** 只渲染请求的业务部分，保留原始 block 索引。 */
    groupPart?: string | undefined;
    blocks: readonly AssistantBlock[];
    streaming: boolean;
    /** 只有已结算的持久 Assistant 消息才提供文本选择源。 */
    textInteractionSource?: boolean;
    /** 已中止 Turn 的冻结部分：渲染时带停止标记。 */
    interrupted?: boolean | undefined;
    /** 隐藏属于 Turn 级过程披露的思考。 */
    reasoningHidden?: boolean | undefined;
    /** 由 node 座位绑定到当前视口的过程隐藏。 */
    useGroupAction: UseGroupAction;
    /** 思考摘要的实时展示策略。 */
    usePresentation: UsePresentation;
    /** 展开隐藏此思考的 disclosure。 */
    revealProcess?: (() => void) | undefined;
    /** 该 Assistant 所属结束 Turn 的已解析散文文件提及。 */
    mentions?: MarkdownFileMentions | undefined;
    /** 所属视图的 locale 座位，作为普通 prop 传入。 */
    t: ChatViewSlotProps['t'];
}
/** 把非空白 reasoning 块渲染为独立 disclosure，与回复并列。 */
export declare const AutoAssistantMarkdown: import("react").NamedExoticComponent<AutoAssistantMarkdownProps>;
