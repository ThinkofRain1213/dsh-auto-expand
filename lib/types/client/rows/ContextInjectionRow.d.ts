/**
 * 克隆自 `chat/ContextInjectionRow.tsx`（95 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.3.0-rc.4，commit 22a53e17f6
 *
 * 修改点（唯一的行为改动）：
 *   - `const [open, setOpen] = useState(false)` + 本地 toggle
 *     → `useAutoGroupRowDisclosure({ category: 'context', node, done: true })`。
 *     静态注入的上下文行视为已完成；自动判据读取节点自身的 step/anchorSeq
 *     与所属操作组（GroupOpenContext）的状态。
 *   - 新增 `node` prop（由 `AutoContextNodeView` 传入）供上面的 hook 取坐标。
 *
 * 保留不动（关键）：
 *   - `open && single === undefined`：单个 tool-addition/tool-removal 行不可展开，
 *     此时即使 hook 判为自动展开，DisclosureRow 拿到的 `open` 仍是 false，
 *     `expandable` 也是 false。
 *   - `keepContentWhenOpen`、`expandOnRowClick`、全部 data-* / aria / 文案 key、
 *     图标与 collapsedContent 结构。
 */
import type { ChatViewSlotProps } from '../contract/slots.ts';
import type { ChatNode, ContextMessageNode } from '@deepseek-ai/dsh-client-ui-chat/client';
/** Props for the logged non-user message presentation. */
export interface AutoContextInjectionRowProps {
    content: ContextMessageNode['content'];
    source: ContextMessageNode['source'];
    /** Role and producer name projected from the durable source. */
    producer: ContextMessageNode['producer'];
    /** Producer-declared information form; null renders the opaque body. */
    form: ContextMessageNode['form'];
    /**
     * 所属 Chat 节点：自动展开 hook 需要它的 `step` / `anchorSeq` 坐标。
     * 这是相对上游新增的唯一 prop。
     */
    node: ChatNode<'context'>;
    /** The owning view's locale seat, passed down as a plain prop. */
    t: ChatViewSlotProps['t'];
}
/**
 * Render logged context with the Tool calls disclosure chrome from Figma.
 *
 * The header names the role the context plays and, beside it, the producer the
 * durable source identifies, so a reader can tell an injected skill catalog
 * from a workspace instruction file or a recalled session without expanding.
 * The expanded body follows the producer-declared form; an absent or unknown
 * form renders the opaque body.
 * @param props - Durable content, its projected producer role/name and form, the owning node, and the locale seat.
 * @returns A collapsed context row with a bounded, form-specific body.
 */
export declare function AutoContextInjectionRow({ content, source, producer, form, node, t }: AutoContextInjectionRowProps): import("react").JSX.Element;
