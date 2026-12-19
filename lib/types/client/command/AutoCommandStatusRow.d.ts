import type { ChatViewSlotProps } from '../contract/slots.ts';
/** 命令行状态（官方同值）。 */
export type CommandRowState = 'running' | 'ok' | 'error';
/** `AutoCommandStatusRow` 的 props（官方 `CommandStatusRowProps`）。 */
export interface AutoCommandStatusRowProps {
    title: string;
    state: CommandRowState;
    summary: string;
    body: string | null;
    t: ChatViewSlotProps['t'];
}
/**
 * 渲染运行中或已结算的命令状态，支持可选的多行详情自动展开。
 * @param props - 本地化文案、状态与可展开正文。
 * @returns 状态行。
 */
export declare const AutoCommandStatusRow: import("react").NamedExoticComponent<AutoCommandStatusRowProps>;
