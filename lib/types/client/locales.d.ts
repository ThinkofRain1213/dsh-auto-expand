/** 设置卡片的 locale 命名空间。 */
export declare const SETTINGS_NS = "autoExpand";
/** 中文文案。 */
export declare const zh: {
    readonly workGroupTitle: "自动展开操作组";
    readonly workGroupDesc: "当前运行的一轮里，操作组默认展开；该组结束后自动收起。";
    readonly reasoningTitle: "自动展开思考过程";
    readonly reasoningDesc: "思考内容默认展开；按下方时机自动折叠。";
    readonly toolTitle: "自动展开工具结果";
    readonly toolDesc: "工具调用的结果默认展开；按下方时机自动折叠。";
    readonly reasoningTimingTitle: "思考收起时机";
    readonly reasoningTimingDesc: "这条思考什么时候收起。";
    readonly toolTimingTitle: "工具收起时机";
    readonly toolTimingDesc: "这条工具结果什么时候收起。";
    readonly timingSelf: "本条完成时";
    readonly timingNextCall: "下一条操作出现时";
    readonly timingNextNode: "下一批操作出现时";
    readonly timingGroup: "随操作组收起";
    readonly inspectScopeTitle: "隐藏查看按钮";
    readonly inspectScopeDesc: "只影响工具行，思考行没有这个按钮。";
    readonly inspectScopeDescCurrent: "只影响工具行。工具行收起后不再控制，交回官方默认行为。";
    readonly inspectScopeDescCurrentWorkGroupOff: "「运行中」依赖操作组自动展开，当前已关闭；选此档等同于「不隐藏」。";
    readonly inspectScopeDescCurrentToolOff: "「运行中」依赖工具行自动展开，当前已关闭；选此档等同于「不隐藏」。";
    readonly inspectScopeOff: "不隐藏";
    readonly inspectScopeCurrent: "仅运行中隐藏";
    readonly inspectScopeAll: "全部隐藏";
    readonly gatedByWorkGroup: "由「自动展开操作组」控制，现已关闭";
    readonly gatedByReasoning: "由「自动展开思考过程」控制，现已关闭";
    readonly gatedByTool: "由「自动展开工具结果」控制，现已关闭";
    readonly heightUnlimitedTitle: "不限制高度";
    readonly heightUnlimitedDesc: "操作组内容全部展开，随对话滚动；开启时下面的百分比不生效。";
    readonly heightPercentTitle: "展开高度（%）";
    readonly heightPercentDesc: "按官方高度的百分比缩放；100 等于官方默认。";
    readonly heightPercentTooSmall: "高度过小，内容几乎不可见";
    readonly heightPercentNotNumber: "请填数字";
    readonly heightPercentNegative: "请填非负数";
    readonly heightPercentTooLarge: "数值过大，无法生成有效高度";
    readonly heightOverridden: "已覆盖";
    readonly heightReset: "恢复默认";
    readonly heightHistoryTitle: "历史轮次也应用";
    readonly heightHistoryDesc: "开启后，已结束轮次的操作组也使用上面的高度设置。";
    readonly gatedByHeightUnlimited: "「不限制高度」已开启，百分比不生效";
    readonly heightIdle: "「自动展开操作组」已关闭，此设置暂不生效。";
    readonly saveFailed: "设置未能保存，请重试";
    readonly groupWorkGroup: "操作组";
    readonly groupReasoning: "思考";
    readonly groupTool: "工具";
    readonly groupHeight: "高度";
};
/** 英文文案。 */
export declare const en: {
    readonly workGroupTitle: "Auto-expand process groups";
    readonly workGroupDesc: "Show each process group in the running turn; fold it once the group ends.";
    readonly reasoningTitle: "Auto-expand reasoning";
    readonly reasoningDesc: "Show reasoning by default; fold it at the timing below.";
    readonly toolTitle: "Auto-expand tool results";
    readonly toolDesc: "Show tool results by default; fold them at the timing below.";
    readonly reasoningTimingTitle: "Reasoning collapse timing";
    readonly reasoningTimingDesc: "When this reasoning row folds.";
    readonly toolTimingTitle: "Tool collapse timing";
    readonly toolTimingDesc: "When this tool row folds.";
    readonly timingSelf: "When this row finishes";
    readonly timingNextCall: "When the next operation appears";
    readonly timingNextNode: "When the next batch appears";
    readonly timingGroup: "With the process group";
    readonly inspectScopeTitle: "Hide the Inspect button";
    readonly inspectScopeDesc: "Only affects tool rows — reasoning rows have no such button.";
    readonly inspectScopeDescCurrent: "Only affects tool rows. Once a row folds, the plugin stops controlling it and official behavior returns.";
    readonly inspectScopeDescCurrentWorkGroupOff: "\"While running\" needs auto-expanded process groups, which are off. This option currently behaves like \"Do not hide\".";
    readonly inspectScopeDescCurrentToolOff: "\"While running\" needs auto-expanded tool rows, which are off. This option currently behaves like \"Do not hide\".";
    readonly inspectScopeOff: "Do not hide";
    readonly inspectScopeCurrent: "While running";
    readonly inspectScopeAll: "Always";
    readonly gatedByWorkGroup: "Controlled by \"Auto-expand process groups\"; currently off";
    readonly gatedByReasoning: "Controlled by \"Auto-expand reasoning\"; currently off";
    readonly gatedByTool: "Controlled by \"Auto-expand tool results\"; currently off";
    readonly heightUnlimitedTitle: "No height limit";
    readonly heightUnlimitedDesc: "Show the whole group, scrolling with the conversation; the percentage below is ignored.";
    readonly heightPercentTitle: "Expanded height (%)";
    readonly heightPercentDesc: "A percentage of the official height; 100 equals the official default.";
    readonly heightPercentTooSmall: "Too small — content is barely visible";
    readonly heightPercentNotNumber: "Enter a number";
    readonly heightPercentNegative: "Enter a non-negative number";
    readonly heightPercentTooLarge: "Too large to produce a valid height";
    readonly heightOverridden: "Overridden";
    readonly heightReset: "Reset";
    readonly heightHistoryTitle: "Apply to past turns too";
    readonly heightHistoryDesc: "Also apply the height above to process groups in finished turns.";
    readonly gatedByHeightUnlimited: "\"No height limit\" is on, so the percentage has no effect";
    readonly heightIdle: "\"Auto-expand process groups\" is off, so this setting has no effect yet.";
    readonly saveFailed: "The setting could not be saved; try again";
    readonly groupWorkGroup: "Process group";
    readonly groupReasoning: "Reasoning";
    readonly groupTool: "Tools";
    readonly groupHeight: "Height";
};
/** 本命名空间的文案键。 */
export type SettingsKey = keyof typeof zh;
declare module '@deepseek-ai/dsh-client-ui-slots' {
    interface LocaleNamespaceMap {
        /** 本插件设置卡片的文案。 */
        autoExpand: SettingsKey;
    }
}
