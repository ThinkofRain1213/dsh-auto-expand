import type { InjectFace, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots';
import type { ChatFileMentions, ChatNodeViewProps, ContextMenuHook, PresentationInjected, TurnTailOwnerProps } from '../contract/slots.ts';
/**
 * 官方 `AssistantNodeInjected` 的本插件对应物。
 *
 * 上游 rc.1 起 `fileMentions` 多了一个 `getFileTriggerProps` 参数（右键菜单
 * 手势绑定），而 `resolveFilePath` 负责把记录里的路径解析成 Host 路径。
 */
export interface AutoAssistantNodeInjected extends PresentationInjected {
    /** 按当前 Session 目录解析路径。 */
    resolveFilePath: (path: string) => string;
    /** 解析收尾 Turn 的文件提及，附带普通文件手势回调。 */
    fileMentions: (owner: TurnTailOwnerProps, getFileTriggerProps: NonNullable<Parameters<ChatFileMentions['forClosing']>[2]>) => ReturnType<ChatFileMentions['forClosing']>;
}
/**
 * 宿主**可能缺失**的三项注入设施。
 *
 * {@link AutoAssistantNodeInjected} 描述的是宿主应当注入的完整契约；而真实
 * 宿主（版本不匹配、被别的插件覆盖、上游拆包）可能少给其中任何一项。这里把
 * 它们声明为可选，组件在运行时逐项校验，缺失时降级为「没有右键手势」——
 * 文件提及的普通点击仍照常工作。
 */
interface AutoAssistantNodeInjectable {
    /** 按当前 Session 目录解析路径；缺失时手势退化为空。 */
    resolveFilePath?: ((path: string) => string) | undefined;
    /** 解析收尾 Turn 的文件提及；缺失时不渲染提及链接。 */
    fileMentions?: AutoAssistantNodeInjected['fileMentions'] | undefined;
    /** 宿主 scope 标准面的右键菜单 hook；缺失时没有右键手势。 */
    useContextMenu?: ContextMenuHook['useContextMenu'] | undefined;
}
/**
 * 完整 props：node 视图 + presentation 注入 + 可选宿主注入 + 两个子 slot 的渲染器。
 *
 * `ContextMenuHook` 以**交叉类型**方式声明，而不是合并进全局的
 * `SessionStandardProps` —— 后者会污染本包所有 TS 消费者，且与上游真实声明
 * 相撞时报 TS2717。
 */
type AutoAssistantNodeViewProps = ChatNodeViewProps<'assistant-step'> & Omit<InjectFace<AutoAssistantNodeInjected>, 'resolveFilePath' | 'fileMentions'> & AutoAssistantNodeInjectable & PropsRenderSlots<'conversation.chat.reasoning.body' | 'conversation.chat.message.images'>;
/**
 * 流式、已结算与已中断的 Assistant 状态共享同一个 keyed 渲染实例。
 *
 * ## 为什么按注入**存在性**分派组件（而不是条件调用 hook）
 *
 * React 按**调用顺序**记录 Hook；同一个组件实例的 Hook 数量在渲染之间变化
 * 会抛「Rendered more/fewer hooks than during the previous render」。
 * `useContextMenu` 是宿主注入的 hook，缺失时**根本不能调用**，因此
 * 「存在就调、缺失就跳过」在运行中增删注入时必然崩溃。
 *
 * 这里把两种形态做成**两个组件**：宿主注入的形状决定渲染哪一个。两者内部的
 * Hook 顺序各自恒定；注入增删只会切换实现（子树重新挂载），不会再改变任何
 * 一个组件实例的 Hook 数量。降级路径上唯一的代价是切换瞬间内层 disclosure
 * 状态复位——这远好于整行崩溃，且注入本身只在插件装载时变化。
 * @param props - 完整 node 视图 props。
 * @returns 注入齐全或有降级实现。
 */
export declare const AutoAssistantNodeView: import("react").NamedExoticComponent<AutoAssistantNodeViewProps>;
export {};
