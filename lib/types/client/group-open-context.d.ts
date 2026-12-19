/** 登记或注销组内一行；null 表示该行已卸载。 */
export type RegisterGroupRow = (id: string, state: {
    readonly open: boolean;
    readonly following: boolean;
} | null) => void;
/** 所属操作组的展开状态、坐标与行登记接口。 */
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
    /**
     * 本组最新一条上下文/系统提示类行（context / system-prompt）的 `anchorSeq`。
     *
     * 新增类别不与 assistant-step/tool-call 的已开始坐标混比：context/prompt 的
     * anchor 来自输入/请求事件，通常早于后续 assistant-step 的首可见 seq。
     */
    readonly latestContextAnchorSeq: number | undefined;
    /** 本组最新一条命令结果类行（command / manual-compaction / compaction）的 `anchorSeq`。 */
    readonly latestCommandAnchorSeq: number | undefined;
    /** 行手动 override 的 reset 代次；仅变化时清除一次。 */
    readonly rowResetVersion: number;
    /** 当前组的行登记接口；没有 Provider 或登记源时缺省。 */
    readonly registerRow?: RegisterGroupRow;
}
/** 所属操作组的状态；无 Provider 时按「展开、但不自动展开内层行」处理。 */
export declare const GroupOpenContext: import("react").Context<GroupOpenState>;
