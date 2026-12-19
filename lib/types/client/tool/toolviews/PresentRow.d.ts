import type { ToolCallViewProps } from './types.ts';
/** 本行使用的 present 命名空间文案键（上游 `deliverables` 字典的 `row.*` 子集）。 */
type PresentLocaleKey = 'row.title' | 'row.preparing' | 'row.running' | 'row.ok' | 'row.error' | 'row.stopped' | 'row.inspect';
/** 官方 `tool.call.toolview`（key: `present`）注入的 props 的本地声明。 */
export type PresentRowProps = ToolCallViewProps<PresentLocaleKey>;
/**
 * Render a present call using its recorded arguments and result.
 * @param props - tool call and localized status copy.
 * @returns a status row with a result disclosure.
 */
export declare function PresentRow(props: PresentRowProps): import("react").JSX.Element;
export {};
