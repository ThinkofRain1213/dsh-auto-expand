/** 所属操作组的展开状态与两个坐标。 */
export interface GroupOpenState {
    /** body 当前是否展开（含用户手动覆盖）。 */
    readonly open: boolean;
    /** 该操作组是否处于「当前轮的自动展开窗口」。 */
    readonly auto: boolean;
    /** 本组最新成员的 `step`（批次坐标）；尚无成员时为 `undefined`。 */
    readonly latestStep: number | undefined;
    /**
     * 本组**最新一条已开始的操作**的 `anchorSeq`（操作坐标）；尚无已开始成员时为 `undefined`。
     *
     * 「已开始」= 思考节点（恒已开始）或走出 `preparing` 的工具节点。
     */
    readonly latestStartedAnchorSeq: number | undefined;
}
/** 所属操作组的状态；无 Provider 时按「展开、但不自动展开内层行」处理。 */
export declare const GroupOpenContext: import("react").Context<GroupOpenState>;
