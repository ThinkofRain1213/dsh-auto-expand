/**
 * 克隆自 `chat/MessageItem.tsx:209-355`（`UserStyleBubble` 与两个 pending bubble）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * `AutoFlow` 只用到 `PendingSteeringBubble` 与 `PendingSubmissionBubble`。
 * 这两个 bubble 只在"用户刚提交、durable 消息尚未到达"的短暂窗口渲染，
 * 但它们是用户能直接感知的视觉反馈，因此完整保留其外观与行为。
 *
 * 未克隆的部分（本插件用不到）：
 *   - `UserMessageNodeView` / `ContextMessageNodeView` 等 keyed renderer
 *     （它们由官方 `conversation.chat.node` 注册，我们只包裹 assistant-step）
 *   - `CompactionItem` / `ContextInjectionRow`（同上）
 *   - `RetryNodeView` / `TurnErrorNodeView` / `TurnMaxTokensNodeView`（同上）
 */
import { type ReactNode } from 'react';
import type { PendingSubmission } from '@deepseek-ai/dsh-api-session-controller/client';
import type { PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots/client';
import type { ChatNodeOwnerProps, ChatViewSlotProps } from '../contract/slots.ts';
/**
 * 渲染一条 Host 权威的待处理 steering 项，视觉语言与其最终的 durable 转录节点一致。
 * @param props - 待处理内容、已授权的图片加载器与 Factory/locale 座位。
 * @returns pending steering 气泡。
 */
export declare function PendingSteeringBubble({ content, loadImage, renderFactorySlot, t }: {
    content: readonly unknown[];
    renderFactorySlot: PropsRenderFactories['renderFactorySlot'];
    t: ChatViewSlotProps['t'];
} & Pick<ChatNodeOwnerProps, 'loadImage'>): ReactNode;
/**
 * 渲染一条本地转录或 steering 提交回声，外观与替换它的 Host 出现一致：
 * 草稿文本加对象 URL 预览，从提交点击可见直到 durable `user/message` 或
 * steering 出现渲染。
 * @param props - 待处理提交、已授权的图片加载器与渲染座位。
 * @returns 回声用户气泡。
 */
export declare function PendingSubmissionBubble({ submission, loadImage, renderFactorySlot, t }: {
    submission: PendingSubmission;
    renderFactorySlot: PropsRenderFactories['renderFactorySlot'];
    t: ChatViewSlotProps['t'];
} & Pick<ChatNodeOwnerProps, 'loadImage'>): ReactNode;
