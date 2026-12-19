import type { ToolCallViewProps } from './types.ts';
/** 本行使用的 `skill` 命名空间文案键（上游 `SkillKey` 的子集）。 */
type SkillLocaleKey = 'row.title' | 'row.running' | 'row.preparing' | 'row.failed' | 'row.stopped' | 'row.instructions' | 'row.inspect';
/** 官方 `tool.call.toolview`（key: `skill`）注入的 props 的本地声明。 */
export type SkillRowProps = ToolCallViewProps<SkillLocaleKey>;
/**
 * Render one `skill` tool call as an accent summary and instructions disclosure.
 * @param props - keyed toolview payload plus the skill locale seat.
 * @returns the dedicated skill row.
 */
export declare function SkillRow(props: SkillRowProps): import("react").JSX.Element;
export {};
