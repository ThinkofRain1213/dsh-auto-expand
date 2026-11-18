import z from "@deepseek-ai/schemastery";
//#region src/client/group-height.ts
/**
* 操作组自定义高度的判据（纯函数）。
*
* ## 它控制什么
*
* 操作组 body 的高度上限写在 `AutoGroupSeat.module.css` 的 `.body` 上：
*
* ```css
* .body          { max-height: min(400px, 50vh); overflow-y: auto; }
* .body.expanded { max-height: none; overflow-y: visible; }
* ```
*
* 本模块把「组状态 × 用户设置」翻译成一个内联 style，由 `AutoGroupSeat`
* 贴在 body 上。**组件不再自己判断任何高度逻辑。**
*
* ## 为什么不重算 `grouped`
*
* 「这一组该不该有上限」是官方算好的：
*
* ```ts
* const capped = grouped && (!deferCompletedTurns || open)
* ```
*
* 本模块**消费** `capped`，不自己推导。官方 detailed 模式下 `capped` 恒假，
* 若这里重算就会给本应无上限的组强加上限。
*
* ## 应用范围三档 × 高度值两态
*
* 「自定义高度应用范围」由 {@link GroupHeightMode} 给出（设置页的下拉）：
*
* | 值 | 含义 |
* |---|---|
* | `'off'` | 当前组与历史组都不写自定义高度 |
* | `'auto-expand'` | 只在自动展开窗口内生效：总开关开 + 当前组 |
* | `'all'` | 当前组与历史组都生效，**不受自动展开总开关限制** |
*
* 高度值本身只有两个**本质不同**的状态：
*
* | 状态 | 含义 |
* |---|---|
* | 有上限 | `min(N*4px, N*0.5vh)` |
* | 无上限 | 内容随对话滚动 |
*
* 「官方默认」不是第三种高度状态 —— 它是「有上限」在 `N = 100` 时的特例：
* `min(100*4px, 100*0.5vh)` 恰好等于官方的 `min(400px, 50vh)`，逐像素相同。
*
* 因此 `percent === 100` 时返回 `null`（不写内联样式），完全交给 CSS ——
* 「100% 等于官方默认」因此是**字面意义上**的等价，不是一个还需要特殊处理的档位。
*
* ⚠️ 早先的版本用 `percent: number | null`、以「留空」表示无上限。那让
* schema 不能加 `.default()`、`read()` 不能写 `??`、类型四处传染 `null` ——
* 都是**用一个特殊值去补偿缺失的状态槽位**的代价。现在无上限由独立布尔表达，
* 这些代价全部消失。
*/
/** 自定义高度的应用范围（顺序即设置页下拉顺序）。 */
const GROUP_HEIGHT_MODES = [
	"off",
	"auto-expand",
	"all"
];
//#endregion
//#region src/shared/group-collapse.ts
/**
* 操作组三维自动收起的共享判据。
*
* 本模块是 **Host 与 Client 两个 bundle 的单一数据源**：取值列表、类型与默认值
* 都在这里定义，`src/index.ts` 与 `src/client/settings.ts` 各自 import，不再复写。
* 两份 bundle 没有类型系统能把字面量串起来，`contract-consistency` 测试守住
* 「取值列表只在共享模块里出现一次」。
*
* 本模块必须保持**零依赖**（不 import React、不 import Host 服务）：它同时被
* 浏览器 bundle 与 Node bundle 打包。
*
* 语义（设计文档 §8.2）：
*
*  - `due`：时机为 `'group'` 取组结束信号，`'turn'` 取整轮结束信号，
*    `'never'` 恒假；
*  - `conditionAllows`：`'always'` 恒真，`'no-manual-rows'` 仅当本组没有
*    手动展开行（`open && !following`）时为真；
*  - `shouldCollapse = groupAutoExpand && due && conditionAllows`；
*  - `resetRows`：只有**实际收起**且策略为 `'collapse'` 时才清行 override。
*
* 只有 `shouldCollapse` 为真才执行组级收起、组 reset 与焦点交接。
*/
/** 操作组收起时机，**顺序 = 下拉展示顺序**。 */
const GROUP_COLLAPSE_TIMINGS = [
	"group",
	"turn",
	"never"
];
/** 操作组收起条件，**顺序 = 下拉展示顺序**。 */
const GROUP_COLLAPSE_CONDITIONS = ["always", "no-manual-rows"];
/** 实际收起时对手动展开行的处理，**顺序 = 下拉展示顺序**。 */
const GROUP_MANUAL_ROW_POLICIES = ["collapse", "preserve"];
/**
* 三个默认值：`group + always + collapse`。
*
* 旧存档缺字段时由 Host schema 的 `.default(...)` 读出这三个值，无需迁移。
*/
const DEFAULT_GROUP_COLLAPSE_TIMING = "group";
const DEFAULT_GROUP_COLLAPSE_CONDITION = "always";
const DEFAULT_GROUP_MANUAL_ROW_POLICY = "collapse";
//#endregion
//#region src/index.ts
/** 浏览器读取本插件设置时使用的命名空间（= 本 Loader entry id）。 */
const AUTO_EXPAND_NAMESPACE = "auto-expand";
/** 设置字段名。 */
const GROUP_AUTO_EXPAND_FIELD = "groupAutoExpand";
const GROUP_COLLAPSE_TIMING_FIELD = "groupCollapseTiming";
const GROUP_COLLAPSE_CONDITION_FIELD = "groupCollapseCondition";
const GROUP_MANUAL_ROW_POLICY_FIELD = "groupManualRowPolicy";
const REASONING_AUTO_EXPAND_FIELD = "reasoningAutoExpand";
const TOOL_AUTO_EXPAND_FIELD = "toolAutoExpand";
const REASONING_COLLAPSE_TIMING_FIELD = "reasoningCollapseTiming";
const TOOL_COLLAPSE_TIMING_FIELD = "toolCollapseTiming";
const INSPECT_BUTTON_HIDE_SCOPE_FIELD = "inspectButtonHideScope";
/** 三个开关的默认值：默认全开（插件的核心价值）。 */
const DEFAULT_GROUP_AUTO_EXPAND = true;
const DEFAULT_REASONING_AUTO_EXPAND = true;
const DEFAULT_TOOL_AUTO_EXPAND = true;
/**
* 收起时机的全部取值，**顺序 = 收起由早到晚**（与下拉展示顺序一致）。
*
* 思考与工具**共用这一份**：两者都由操作组提供同样的两个坐标（`step` 批次 /
* `anchorSeq` 操作），四个时机对两方都真实成立。此前曾给思考裁掉
* `'next-call'`，那是人为制造的不对称，已废弃（2026-10-23）。
*
* 与浏览器半边的 `src/client/collapse-timing.ts` 必须逐字一致——两份常量分属
* 两个 bundle，没有类型系统能把它们串起来（`contract-consistency` 测试会守住）。
*/
const COLLAPSE_TIMINGS = [
	"self",
	"next-call",
	"next-node",
	"group"
];
/**
* 默认时机：思考与工具**都默认「下一批操作出现时」**（`'next-node'`，
* 2026-10-23 用户指定）。
*
* 语义：该行的内容保持可见，直到组内出现更新的一批（下一次模型输出派发的
* 操作）才收起——这样「当前正在做的那件事」始终可见，而做完的部分自动让位。
*
* ⚠️ 这两个默认值**不等于 P8 之前的旧行为**（旧行为是思考 `'self'`、工具
* `'group'`）。改默认值会让已安装用户的行为发生变化，因此必须是用户的明确决定。
*/
const DEFAULT_REASONING_COLLAPSE_TIMING = "next-node";
const DEFAULT_TOOL_COLLAPSE_TIMING = "next-node";
/**
* 「查看」按钮的隐藏范围取值，**顺序 = 下拉展示顺序 = 从松到紧**。
*
* - `'off'`：不隐藏（**默认**），逐字等价于未安装本插件；
* - `'current'`：仅当前轮隐藏，历史操作组保持官方行为；
* - `'all'`：全部轮次隐藏。
*
* 与浏览器半边的 `src/client/inspect-button-scope.ts` 必须逐字一致
* （`contract-consistency` 测试会守住）。
*/
const INSPECT_BUTTON_HIDE_SCOPES = [
	"off",
	"current",
	"all"
];
/**
* 隐藏范围的默认值：`'off'`（不隐藏）。
*
* ⚠️ 必须是 `off`：改成别的会让已安装用户升级后**凭空少一个入口**。
*/
const DEFAULT_INSPECT_BUTTON_HIDE_SCOPE = "off";
/** 操作组自定义高度的字段名（与浏览器半边 `group-height.ts` 同源）。 */
const GROUP_HEIGHT_MODE_FIELD = "groupHeightMode";
const GROUP_HEIGHT_UNLIMITED_FIELD = "groupHeightUnlimited";
const GROUP_HEIGHT_PERCENT_FIELD = "groupHeightPercent";
/** 旧版应用范围布尔，仅为读取旧配置而保留。 */
const GROUP_HEIGHT_HISTORY_FIELD = "groupHeightHistory";
/** 高度百分比的默认值：100 = 官方原公式，逐像素相同。 */
const DEFAULT_GROUP_HEIGHT_PERCENT = 100;
/**
* 设置 schema。
*
* 普通字段的 `.default(...)` 在 parse 时生效，因此旧存档（缺字段）会读出默认值。
* `groupHeightMode` 是例外：它必须保留 `undefined`，Client 才能识别并迁移旧布尔。
*/
const Config = z.object({
	[GROUP_AUTO_EXPAND_FIELD]: z.boolean().default(true).volatile(),
	[GROUP_COLLAPSE_TIMING_FIELD]: z.union([...GROUP_COLLAPSE_TIMINGS]).default(DEFAULT_GROUP_COLLAPSE_TIMING).volatile(),
	[GROUP_COLLAPSE_CONDITION_FIELD]: z.union([...GROUP_COLLAPSE_CONDITIONS]).default(DEFAULT_GROUP_COLLAPSE_CONDITION).volatile(),
	[GROUP_MANUAL_ROW_POLICY_FIELD]: z.union([...GROUP_MANUAL_ROW_POLICIES]).default(DEFAULT_GROUP_MANUAL_ROW_POLICY).volatile(),
	[REASONING_AUTO_EXPAND_FIELD]: z.boolean().default(true).volatile(),
	[TOOL_AUTO_EXPAND_FIELD]: z.boolean().default(true).volatile(),
	[REASONING_COLLAPSE_TIMING_FIELD]: z.union([...COLLAPSE_TIMINGS]).default(DEFAULT_REASONING_COLLAPSE_TIMING).volatile(),
	[TOOL_COLLAPSE_TIMING_FIELD]: z.union([...COLLAPSE_TIMINGS]).default(DEFAULT_TOOL_COLLAPSE_TIMING).volatile(),
	[INSPECT_BUTTON_HIDE_SCOPE_FIELD]: z.union([...INSPECT_BUTTON_HIDE_SCOPES]).default("off").volatile(),
	[GROUP_HEIGHT_MODE_FIELD]: z.union([...GROUP_HEIGHT_MODES]).volatile(),
	[GROUP_HEIGHT_UNLIMITED_FIELD]: z.boolean().default(false).volatile(),
	[GROUP_HEIGHT_PERCENT_FIELD]: z.number().min(0).default(100).volatile(),
	[GROUP_HEIGHT_HISTORY_FIELD]: z.boolean().default(false).volatile()
});
/**
* 挂载 Host 半边。
*
* 只做一件事：注册一条页面策略，声明本插件的设置**不使用**自动生成的设置页
* ——因为它有自己的卡片（浏览器的 `plugins.bundle.config` 槽位）。
*
* 用 `ctx.inject(['settings'], ...)` 而不是 `ctx.get('settings')` 判空：
* 后者在 `apply` 那一刻读取，`settings` 晚到就永久错过，结果是插件详情页
* 同时出现官方自动设置页和本插件的卡片。`inject` 没有这个竞态。
* @param ctx - 插件 context。
*/
function apply(ctx) {
	const host = ctx;
	host.inject(["settings"], (scope) => {
		scope.effect(() => scope.settings.configure({ auto: false }, host.fiber), "dsh-auto-expand: 设置页策略");
	});
}
//#endregion
export { AUTO_EXPAND_NAMESPACE, COLLAPSE_TIMINGS, Config, DEFAULT_GROUP_AUTO_EXPAND, DEFAULT_GROUP_COLLAPSE_CONDITION, DEFAULT_GROUP_COLLAPSE_TIMING, DEFAULT_GROUP_HEIGHT_PERCENT, DEFAULT_GROUP_MANUAL_ROW_POLICY, DEFAULT_INSPECT_BUTTON_HIDE_SCOPE, DEFAULT_REASONING_AUTO_EXPAND, DEFAULT_REASONING_COLLAPSE_TIMING, DEFAULT_TOOL_AUTO_EXPAND, DEFAULT_TOOL_COLLAPSE_TIMING, GROUP_AUTO_EXPAND_FIELD, GROUP_COLLAPSE_CONDITION_FIELD, GROUP_COLLAPSE_TIMING_FIELD, GROUP_HEIGHT_HISTORY_FIELD, GROUP_HEIGHT_MODE_FIELD, GROUP_HEIGHT_PERCENT_FIELD, GROUP_HEIGHT_UNLIMITED_FIELD, GROUP_MANUAL_ROW_POLICY_FIELD, INSPECT_BUTTON_HIDE_SCOPES, INSPECT_BUTTON_HIDE_SCOPE_FIELD, REASONING_AUTO_EXPAND_FIELD, REASONING_COLLAPSE_TIMING_FIELD, TOOL_AUTO_EXPAND_FIELD, TOOL_COLLAPSE_TIMING_FIELD, apply };
