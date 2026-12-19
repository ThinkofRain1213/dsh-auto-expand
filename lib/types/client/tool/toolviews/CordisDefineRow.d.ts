import type { PreparingToolCall, StartedToolCall, ToolResultNode, ToolViewCommonProps } from './types.ts';
import type { CordisDefineInjectedProps, CordisLocaleKey } from './cordis-types.ts';
type CordisDefineCommonProps = ToolViewCommonProps<CordisLocaleKey> & CordisDefineInjectedProps;
/** Full card props composed by the keyed Tool slot. */
export type CordisDefineRowProps = (CordisDefineCommonProps & {
    readonly phase: 'preparing';
    readonly block: PreparingToolCall;
}) | (CordisDefineCommonProps & {
    readonly phase: 'start';
    readonly block: StartedToolCall;
}) | (CordisDefineCommonProps & {
    readonly phase: 'result';
    readonly block: ToolResultNode;
});
/** Render one immutable Package definition. */
export declare function CordisDefineRow(props: CordisDefineRowProps): import("react").JSX.Element;
export {};
