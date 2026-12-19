import type { CommandNode } from '@deepseek-ai/dsh-client-ui-chat/client';
/**
 * ui-agent-team 命名空间里命令行用到的翻译函数最小结构。
 * 官方 `PropsLocale<'agent-team'>['t']` 接受更宽的键集合，可赋给此类型。
 */
export type AutoTeamCommandTranslate = (key: 'command.title' | 'command.running' | 'command.done' | 'command.failed' | 'command.failedReason', params?: Record<string, unknown>) => string;
/** `AutoTeamCommandRow` 的 props（对应官方 `Pick<TeamCommandRowProps, 'node' | 't'>`）。 */
export interface AutoTeamCommandRowProps {
    readonly node: CommandNode;
    readonly t: AutoTeamCommandTranslate;
}
/**
 * 渲染记录的团队命令：共享智能体图标与受控 disclosure。
 * @param props - 命令记录与本地化 Team 文案。
 * @returns 结果行；已记录的失败与多行输出保持可展开。
 */
export declare function AutoTeamCommandRow({ node, t }: AutoTeamCommandRowProps): import("react").JSX.Element;
