/**
 * 操作组高度百分比的共享判据。
 *
 * ## 为什么需要一个共享模块
 *
 * 百分比在三个地方被消费，三处的合法集合**必须逐字相同**：
 *
 *  1. 设置写入边界 `setAutoExpandSetting`（`src/client/settings.ts`）——决定
 *     什么值能**新写进**设置文档；
 *  2. 客户端纯函数 `groupHeight()`——决定什么值能生成内联样式；
 *  3. 设置卡的草稿判定（`settings-card.tsx`）——决定什么输入算「非法」。
 *
 * ⚠️ **Host 设置 schema（`src/index.ts`）故意不在这里**：它由 Loader 在
 * **激活期**解析用户已经存着的文档，在那里拒绝非有限值会让存量
 * `NaN` / `1e308` 直接掐死激活 —— `apply` 不运行、`configForms` 接管不上，
 * 用户连改成 100 的修复入口都没有。Host 只做宽容解析；「新写入必须合法」
 * 由第 1 处守住，存量值的**渲染安全**由第 2 处兜底。
 *
 * 任何一处自己写一份 `Number.isFinite` 判断，另外两处就会出现「Host 接受、
 * 渲染层生成非法 CSS」或「UI 判非法、Host 其实能存」的裂缝。裂缝不报错：
 * 表现只是「设了值却没反应」。
 *
 * ## 为什么是「派生乘法仍有限」的上界
 *
 * 内联样式是 `min(percent*4 px, percent*0.5 vh)`。只要 `percent * 4` 溢出成
 * `Infinity`，整条 CSS 声明就是**无效声明**——浏览器静默忽略，用户看到的是
 * 高度完全没变。
 *
 * `Number.MAX_VALUE / 4` 是「乘以 4 仍有限」的精确边界（除以 4 是指数平移，
 * 可精确表示）。这不是任意产品上界：设计明确禁止编造 1000 / 10000 之类的
 * 上限，只拒绝无法生成合法 CSS 的输入。
 *
 * ## 为什么 UI 测试可以「复述」判据
 *
 * 判据本身是纯数学；`settings-card.tsx` 依赖 React 与 slot 运行时，Node 里
 * 加载不了，因此 `tests/group-height.spec.mjs` 直接消费本模块的谓词复现
 * 草稿判定 —— 消费的是**同一份**实现，不是第二份副本。
 */

/**
 * 高度百分比的合法上界：派生乘法（`* 4`）仍有限的精确边界。
 *
 * 多于这个值时 `percent * 4` 会溢出成 `Infinity`，生成的
 * `min(Infinitypx, …)` 是无效声明。
 */
export const MAX_GROUP_HEIGHT_PERCENT = Number.MAX_VALUE / 4

/**
 * 判断一个高度百分比是否合法。
 *
 * 合法 = 非负、有限、且派生乘法（`* 4` / `* 0.5`）仍有限。等价地：
 * `0 <= value <= MAX_GROUP_HEIGHT_PERCENT`。
 *
 * 拒绝的输入与原因：
 *
 * | 输入 | 结果 | 原因 |
 * |---|---|---|
 * | `NaN` | 非法 | 生成 `NaNpx`，浏览器忽略整条声明 |
 * | `±Infinity` | 非法 | 生成 `Infinitypx`，同上 |
 * | `1e308` / `Number.MAX_VALUE` | 非法 | 乘以 4 溢出成 `Infinity` |
 * | 负数 | 非法 | `min(-10px, …)` 是无效声明 |
 * | `null` / 非数值 | 非法 | 不属于数值契约 |
 * | `2.5` | 合法 | `min(10px, 1.25vh)` 是合法 CSS；不设任意产品上界 |
 *
 * @param value - 待判定的百分比（运行时可能来自任意来源）。
 * @returns 合法时为 `true`。
 */
export function isValidGroupHeightPercent(value: number): boolean {
  return typeof value === 'number'
    && Number.isFinite(value)
    && value >= 0
    && value <= MAX_GROUP_HEIGHT_PERCENT
}
