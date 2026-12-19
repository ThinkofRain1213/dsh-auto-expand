import type { ChatViewSlotProps, CommandRowOwnerProps } from '@deepseek-ai/dsh-client-ui-chat/client';
/** 卡片 props：命令 owner 载荷加渲染座位的 locale（普通 prop）。 */
export interface AutoGenericCommandCardProps extends CommandRowOwnerProps {
    t: ChatViewSlotProps['t'];
    /** 命令专用的运行中文案；缺省用通用命令运行文案。 */
    runningSummary?: string | undefined;
}
/**
 * 渲染命令摘要与按需挂载的多行输出。
 * @param props - 命令、locale 与可选运行中文案。
 * @returns 命令 disclosure。
 */
export declare const AutoGenericCommandCard: import("react").NamedExoticComponent<AutoGenericCommandCardProps>;
