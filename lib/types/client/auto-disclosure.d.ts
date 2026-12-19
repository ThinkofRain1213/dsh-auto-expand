/** 自动状态 + 手动覆盖的 disclosure。 */
export interface AutoDisclosure {
    /** 当前是否展开。 */
    readonly open: boolean;
    /**
     * 当前展开状态是否仍跟随自动状态（即未被用户覆盖）。
     *
     * 用于区分"插件自动展开"与"用户手动展开"：前者需要补滚动定位，
     * 后者必须交给官方 `toggle`，否则已完成的 group 会被强行滚到底部。
     */
    readonly following: boolean;
    /** 用户显式设置展开状态。 */
    setOpen(open: boolean): void;
    /** 用户切换展开状态。 */
    toggle(): void;
}
/**
 * 跟随自动状态的 disclosure，允许用户覆盖，并仅在 reset 代次变化时清除覆盖。
 *
 * @param autoOpen - 当前"应当处于"的自动状态。
 * @param resetVersion - 一次性 reset 代次；只有值变化才清除手动 override。
 * @returns 当前展开状态、是否仍跟随自动，以及用户操作。
 */
export declare function useAutoDisclosure(autoOpen: boolean, resetVersion?: number): AutoDisclosure;
