import type { ChatViewSlotProps } from '../contract/slots.ts';
/** `PendingIconActions` 的 props。 */
export interface PendingIconActionsProps {
    /** 要复制的文本。 */
    text: string;
    /** 事件时间；省略时不显示时钟。 */
    time?: number | undefined;
    /** 时钟位于起始侧或结束侧。 */
    clock: 'start' | 'end';
    className?: string | undefined;
    t: ChatViewSlotProps['t'];
}
/**
 * 用户与 pending bubble 共用的"复制 / 时钟"图标行。
 * @param props - 复制文本、事件时间、时钟侧与额外类名。
 * @returns actions 行元素。
 */
export declare function PendingIconActions({ text, time, clock, className, t }: PendingIconActionsProps): import("react").JSX.Element;
