/**
 * 克隆自 `chat/turn-trigger.ts`（88 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 只把两个类型导入改到官方 client 面（`ContextMessageNode`、`ChatKey` 均已导出），
 * turnTriggerDetails 与全部上游注释逐字保留。
 */
/** Presentation of durable non-human messages claimed to begin a Turn. */
import type { ChatKey, ContextMessageNode } from '@deepseek-ai/dsh-client-ui-chat/client';
/** Existing primitive glyph selected for a Turn trigger's source family. */
export type TurnTriggerIcon = 'agent' | 'continue' | 'github' | 'goal' | 'job' | 'plugin' | 'request' | 'schedule' | 'subagent' | 'team' | 'webhook';
/**
 * Describe a waking message using its recorded source.
 * @param node - durable context, including the original notification body.
 * @returns localized title, source-family icon, and compact presentation for continuation receipts.
 */
export declare function turnTriggerDetails(node: ContextMessageNode): {
    title: ChatKey;
    icon: TurnTriggerIcon;
    compact?: true;
};
