import { type GroupCollapseDecision, type GroupCollapseInput } from '../../shared/group-collapse.ts';
import { createManualRowRegistry } from '../manual-row-registry.ts';
/** 控制器输入；手动行数量由本组 registry 提供，body 自动展开另受当前轮窗口约束。 */
export type GroupCollapseControllerInput = Omit<GroupCollapseInput, 'manualOpenCount'> & {
    readonly bodyWindowOpen: boolean;
};
/** 单个操作组的完整收起编排状态。 */
export interface GroupCollapseController {
    readonly autoOpen: boolean;
    readonly groupResetVersion: number;
    readonly rowResetVersion: number;
    readonly registry: ReturnType<typeof createManualRowRegistry>;
    readonly manualOpenCount: number;
    readonly decision: GroupCollapseDecision;
}
/**
 * 编排一个操作组；每个 hook 实例持有独立 registry。
 * @param input - 三维设置、总开关与组/轮结束信号。
 * @returns 组 body 自动状态、reset 代次、registry 与当前判据。
 */
export declare function useGroupCollapseController(input: GroupCollapseControllerInput): GroupCollapseController;
