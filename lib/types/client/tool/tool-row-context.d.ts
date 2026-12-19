/** 官方工具行所在节点的信号。 */
export interface ToolRowState {
    /**
     * 本 `tool-call` 节点的 `step`（模型输出轮次，批次坐标）。
     *
     * `undefined` 表示**未知**：`result` 阶段的节点既没有 `data.root.step`，
     * `location` 也可能解析不到（`unresolved` / 会话级）。未知由
     * `isLatestStep` 做 fail-open（保持展开），绝不能写成 `0`——`0` 会被判成
     * 「非最新」而误收起。
     */
    readonly step: number | undefined;
    /** 本 `tool-call` 节点的 `anchorSeq`（节点序号，操作坐标）。 */
    readonly anchorSeq: number;
    /**
     * 根调用是否**已经开始执行**（走出 `preparing`）。
     *
     * 「下一条操作出现时」要求未开始的行不展开：工具参数还在流式时节点就已存在，
     * 此时展示/收起它只会造成「还没轮到却先亮一下」的错觉。未知 phase 同样
     * 算作未开始（见 `toolStarted`）。
     */
    readonly started: boolean;
    /** 根调用是否已进入 `result` 阶段（即执行完毕）。 */
    readonly done: boolean;
}
/**
 * 工具行节点信号的默认值。
 *
 * 工具行一定渲染在 Provider 内，此默认值只作防御：`step: undefined`（未知，
 * 不编造坐标）、`started: false` / `done: false` 表示「视为未开始、未完成」
 * ——信息缺失时不自动展开，也不误判完成。
 */
export declare const ToolRowContext: import("react").Context<ToolRowState>;
