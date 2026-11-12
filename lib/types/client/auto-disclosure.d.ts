/** 自动状态 + 一次性手动覆盖的 disclosure。 */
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
 * 跟随自动状态的 disclosure，允许用户覆盖一次。
 *
 * 覆盖有**两个**丢弃条件，都按当前 `autoOpen` 重新派生：
 *
 * 1. `autoOpen` 变化——实现"折叠只触发一次"：group 从"未关闭"变"已关闭"
 *    时自动折叠，此后 `autoOpen` 恒为 false，用户手动展开即永久保持；
 * 2. `resetVersion` 变化——外层 Turn 的官方 `disclosureReset`。整轮被隐藏
 *    再显示时，官方会重置内层展开状态；本插件必须跟随，否则手动展开的
 *    思考/工具行会与官方行为分叉。**两种来源的覆盖都清除**：手动展开与
 *    手动收起没有区别，这是用户选择的官方语义。
 *
 * @param autoOpen - 当前"应当处于"的自动状态。
 * @param resetVersion - 外层 Turn 的 disclosure 重置版本；省略时视为恒 `0`。
 * @returns 当前展开状态、是否仍跟随自动，以及用户操作。
 */
export declare function useAutoDisclosure(autoOpen: boolean, resetVersion?: number): AutoDisclosure;
