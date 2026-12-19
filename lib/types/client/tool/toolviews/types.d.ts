/**
 * 三个工具视图克隆共享的 props 与调用块形状。
 *
 * 上游版本：`@deepseek-ai/dsh-client-ui-tool@0.3.0-rc.4`
 * （`contract/slots.ts` 的 `ToolCallCommonProps` / `ToolCallPhaseProps` /
 * `ToolCallViewProps`）与 `@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4`
 * 重新导出的 `PreparingToolCall` / `StartedToolCall` / `ToolResultNode`。
 *
 * 只做类型导入：不会把官方包作为运行时 value 拉进 bundle（tsdown purity 门）。
 * 与官方 `ToolCallViewProps` 的差异仅在字段裁剪——这里只声明三个行实际读取的
 * owner 字段（`useDisclosure`、`callId`、`toolName`、`inspect`、`t`），其余
 * 官方 props（`cwd`、`home`、`openFile`、`loadImage` 等）运行时原样传入、
 * 组件忽略即可。
 */
import type { PreparingToolCall, StartedToolCall, ToolResultNode, UseDisclosure } from '@deepseek-ai/dsh-client-ui-chat/client';
export type { PreparingToolCall, StartedToolCall, ToolResultNode, UseDisclosure };
/** 官方调度传给每一行的工具调用块（三阶段联合）。 */
export type ToolCallBlock = PreparingToolCall | StartedToolCall | ToolResultNode;
/** 已开始（`start`/`result`）的业务行拿到的块。 */
export type StartedToolBlock = StartedToolCall | ToolResultNode;
/** 三个克隆实际读取的官方 owner props 子集，外加行所属 locale 的 `t` 座位。 */
export interface ToolViewCommonProps<K extends string> {
    /** 稳定 Hook；每次调用拥有独立状态，由外层包裹层/官方树注入。 */
    readonly useDisclosure: UseDisclosure;
    /** 调用标识，全阶段稳定。 */
    readonly callId: string;
    readonly toolName: string;
    /** 「查看」回调；`undefined` 表示官方 entry 当前不提供查看入口。 */
    readonly inspect?: (() => void) | undefined;
    /** entry 注入的命名空间翻译函数（克隆不自行注册字典）。 */
    readonly t: (key: K) => string;
}
/** 与官方 `ToolCallViewProps` 同形（按 phase 分辨 block）的最小本地声明。 */
export type ToolCallViewProps<K extends string> = (ToolViewCommonProps<K> & {
    readonly phase: 'preparing';
    readonly block: PreparingToolCall;
}) | (ToolViewCommonProps<K> & {
    readonly phase: 'start';
    readonly block: StartedToolCall;
}) | (ToolViewCommonProps<K> & {
    readonly phase: 'result';
    readonly block: ToolResultNode;
});
