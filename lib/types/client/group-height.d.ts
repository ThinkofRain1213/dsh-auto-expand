/** 自定义高度的应用范围（顺序即设置页下拉顺序）。 */
export declare const GROUP_HEIGHT_MODES: readonly ["off", "auto-expand", "all"];
/** 自定义高度的应用范围。 */
export type GroupHeightMode = 'off' | 'auto-expand' | 'all';
/** 应用范围字段名。 */
export declare const GROUP_HEIGHT_MODE_FIELD = "groupHeightMode";
/** 默认应用范围：关闭自定义高度（2026-11-21 按用户当前配置指定）。 */
export declare const DEFAULT_GROUP_HEIGHT_MODE: GroupHeightMode;
/** 是否不限制高度（无上限）。 */
export declare const GROUP_HEIGHT_UNLIMITED_FIELD = "groupHeightUnlimited";
/** 高度百分比。100 = 官方默认，逐像素相同。 */
export declare const GROUP_HEIGHT_PERCENT_FIELD = "groupHeightPercent";
/**
 * 高度的默认百分比：100 等于官方原公式，逐像素相同。
 */
export declare const DEFAULT_GROUP_HEIGHT_PERCENT = 100;
/** {@link groupHeight} 的输入：组状态与当前设置。 */
export interface GroupHeightInput {
    /**
     * 卡片里的「自动展开操作组」开关（`groupAutoExpand`）。
     *
     * 仅 `'auto-expand'` 档读取它：关闭时该档没有可作用的自动展开窗口。
     * `'off'` 始终关闭自定义高度，`'all'` 始终应用，二者都不受此开关限制。
     */
    readonly groupAutoExpand: boolean;
    /**
     * 官方判据的结果（0.2.2-rc.1 起为
     * `capped = grouped && (!deferCompletedTurns || (shownCap ?? closingCap))`）。
     *
     * **必须由调用方传入，不要在这里重算**：`grouped` 为假（官方 detailed 平铺
     * 模式）时 `capped` 恒假，重算会给本应无上限的组强加上限。
     */
    readonly capped: boolean;
    /** 该组是否属于「当前正在运行」，即 `closed === false`。 */
    readonly isCurrent: boolean;
    /** 是否不限制高度。 */
    readonly unlimited: boolean;
    /** 应用范围：`off` / `auto-expand` / `all`。 */
    readonly mode: GroupHeightMode;
    /**
     * 高度百分比；100 = 官方默认。
     *
     * 非法值（`NaN` / `±Infinity` / 负数 / 派生乘法溢出）由共享判据
     * `isValidGroupHeightPercent` 拒绝，不生成内联样式——见
     * `shared/group-height-validation.ts`。
     */
    readonly percent: number;
}
/** 应贴到 body 上的内联样式。 */
export interface GroupHeightStyle {
    readonly maxHeight: string;
    /**
     * 只在「不设上限」时出现。
     *
     * 实测：只写 `max-height: none` 而元素仍是 `.body` 时，`overflow-y: auto`
     * 会**继续裁剪**超出可视区的内容，`scrollbar-gutter: stable` 也仍保留
     * 滚动条预留宽度。必须成对写 `overflow-y: visible` 才与真正平铺等价。
     */
    readonly overflowY?: 'visible';
}
/**
 * 算出某一组 body 应有的高度。
 *
 * 规则按顺序命中，先命中先返回：
 *
 * | # | 条件 | 结果 |
 * |---|---|---|
 * | 0 | `mode === 'off'` | `null`（关闭自定义高度） |
 * | 1 | `!capped` | `null`（官方本就不设上限） |
 * | 2 | `mode === 'auto-expand' && (!groupAutoExpand \|\| !isCurrent)` | `null`（窗口外 / 历史组不应用） |
 * | 3 | `unlimited` | 无上限，成对给 `overflow-y` |
 * | 4 | 百分比非法 | `null`（交给官方 CSS，不生成无效声明） |
 * | 5 | `percent === 100` | `null`（与官方逐像素相同，不干预） |
 * | 6 | 其他 | `min(percent*4 px, percent*0.5 vh)` |
 *
 * 第 4 条守的是「绝不生成 `NaNpx` / `Infinitypx`」：`1e308 * 4` 溢出成
 * `Infinity`，而 `min(Infinitypx, …)` 是无效声明，浏览器会静默忽略整条规则。
 *
 * 第 5 条是「100% = 官方默认」的实现：不写任何内联样式，让 `.body` 的
 * `min(400px, 50vh)` 原样生效。这样默认状态与未安装插件**完全一致**。
 *
 * @param input - 组状态与当前设置。
 * @returns 内联样式；`null` 表示不写 style，交给 CSS class。
 */
export declare function groupHeight(input: GroupHeightInput): GroupHeightStyle | null;
