import { type AutoDisclosure } from './auto-disclosure.ts';
import { type GroupRowCategory, type RowCoordinates } from './row-auto-open.ts';
export { groupRowAutoOpen, nodeRowCoordinates } from './row-auto-open.ts';
export type { GroupRowCategory, GroupRowAutoOpenInput, RowCoordinates } from './row-auto-open.ts';
/** 命令节点子树的行坐标；缺省时按未知坐标处理。 */
export declare const RowCoordinatesContext: import("react").Context<RowCoordinates | undefined>;
/** {@link useAutoGroupRowDisclosure} 的选项。 */
export interface AutoGroupRowOptions {
    readonly category: GroupRowCategory;
    /** 该行自身的节点坐标；省略时从 RowCoordinatesContext 取（命令子视图用）。 */
    readonly node?: unknown;
    /** 本条是否已经完成。 */
    readonly done: boolean;
}
/**
 * 组内新增行的自动 disclosure（复用手动 override、组级/Turn reset 与手动行登记）。
 * @param options - 类别、节点坐标来源与完成状态。
 * @returns 与现有自动行相同的 AutoDisclosure。
 */
export declare function useAutoGroupRowDisclosure({ category, node, done }: AutoGroupRowOptions): AutoDisclosure;
/**
 * 组外当前轮独立行（turn-trigger / model-retry）的自动 disclosure。
 *
 * 已批准规则：只需要一个开关，仅当前活跃轮自动展开；没有四时机下拉。
 * 仍复用手动 override 与官方 Turn reset 代次；历史轮 turnOpen=false 即不自动展开。
 * @returns AutoDisclosure。
 */
export declare function useAutoTurnNoticeDisclosure(): AutoDisclosure;
