/**
 * flow 层的共享工具。
 *
 * 这些函数在官方包里没有从 `@deepseek-ai/dsh-client-ui-chat/client` 导出，
 * 只能在此重实现。每个函数都标注了官方出处与上游 commit，便于升级时对照。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.2.2-rc.1
 * commit：66491b05e3
 */
import type { RenderEntry } from '@deepseek-ai/dsh-client-ui-conversation/client';
import type { ProcessActivitySummary } from '@deepseek-ai/dsh-client-ui-chat/client';
/**
 * 克隆自 `chat/render-entry.ts`（16 行）。
 *
 * 为两种分组引用生成稳定的 React key。切换展示模式时 key 不变，
 * 这是滚动位置与组件身份保持稳定的前提。
 * @param entry - 与展示模式无关的渲染引用。
 * @returns 无冲突的 React key。
 */
export declare function chatRenderKey(entry: RenderEntry): string;
/**
 * 克隆自 `chat/flow-motion.ts:98-100`。
 *
 * 判断一行是否已隐藏或正在折叠。`ChatNodeSeat` 用它决定何时重置内层 disclosure。
 * @param element - 受 Turn 级可见性控制的元素。
 * @returns 已有 hidden 属性或折叠过渡未完成。
 */
export declare function hiddenOrCollapsing(element: HTMLElement): boolean;
/**
 * 克隆自 `chat/step-process.ts`（28 行）。
 *
 * 用已关闭 group 的前三个活动类别组合本地化标题，不显示计数。
 * @param summary - 该区间的排名活动与阶段证据。
 * @param t - Chat 命名空间翻译函数。
 * @returns 次级 disclosure 的标题。
 */
export declare function processTitle(summary: ProcessActivitySummary, t: (key: string, params?: Record<string, unknown>) => string): string;
/**
 * 克隆自 `chat/message-chrome.ts:54-64`。
 *
 * 生成已运行时长的片段（数字 + 本地化单位）。
 * @param ms - 毫秒；负数归零，小数向下取整。
 * @param t - 提供单位与尾随空格的翻译函数。
 * @returns 按显示顺序排列的数字与单位，无前导零。
 */
export declare function formatRunDuration(ms: number, t: (key: string, params?: Record<string, unknown>) => string): Array<{
    readonly text: string;
    readonly numeric: boolean;
}>;
/** 克隆自 `chat/message-chrome.ts:13`：整秒实时时钟的刷新间隔。 */
export declare const LIVE_RUN_CLOCK_INTERVAL_MS = 1000;
