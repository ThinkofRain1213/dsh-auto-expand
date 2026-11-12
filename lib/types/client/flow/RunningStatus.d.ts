import type { ChatViewSlotProps } from '../contract/slots.ts';
/** `RunningStatus` 的 props。 */
interface RunningStatusProps {
    readonly startTime: number | undefined;
    /** Client 无法观察 Session 时冻结显示的时长。 */
    readonly paused: boolean;
    /** 保留槽位但不显示、不播报：Session 在 Turn 关闭前就停了。 */
    readonly holding?: boolean;
    readonly t: ChatViewSlotProps['t'];
}
/**
 * 在当前 Turn 内容之后显示实时已用时长，不播报每一次跳动。
 * @param props - 当前 Turn 的开始时间、暂停状态与本地化文案。
 * @returns 蓝色运行指示器；Session 运行时挂载，或在 Turn 的动作行接替它之前
 * 隐身占住槽位。
 */
export declare const RunningStatus: import("react").NamedExoticComponent<RunningStatusProps>;
export {};
