import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client';
import type { ChatNodeViewProps } from '@deepseek-ai/dsh-client-ui-chat/client';
type AutoCommandNodeViewProps = ChatNodeViewProps<'command'> & PropsRenderSlots<'conversation.chat.commandview'>;
/** 普通命令生命周期渲染器：按命令名分派专用 commandview，缺省用受控 generic 卡。 */
export declare const AutoCommandNodeView: import("react").NamedExoticComponent<AutoCommandNodeViewProps>;
export {};
