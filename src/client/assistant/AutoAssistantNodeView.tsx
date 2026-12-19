/**
 * 克隆自 `chat/AssistantNodeView.tsx`（51 行）。
 *
 * 上游：@deepseek-ai/dsh-client-ui-chat@0.2.2-rc.1，commit 66491b05e3
 *
 * 修改点（两处）：
 *   - 渲染 `AutoAssistantMarkdown` 而非官方 `AssistantMarkdown`。
 *   - 不再向 Markdown 层传 `useDisclosure`（思考行自己管状态）。
 *   - 额外下传节点的 `step` 与 `anchorSeq`（思考行收起时机的两个坐标）。
 *   - **可选宿主注入降级**：`useContextMenu` / `fileMentions` /
 *     `resolveFilePath` 可能缺失或形状不对，逐项校验后退化为「没有右键
 *     手势」，绝不让整行渲染崩掉（见 `wrap.ts` 的约定）。
 *
 * 保留不动（关键）：
 *   - `reasoningHidden` 的计算 —— 这是第一层（整轮折叠）的职责。
 *     当整轮折叠、该 step 是 answer step、且 `inlineReasoning` 时，
 *     思考必须隐藏。漏掉会让第一层失效、思考泄漏。
 *   - `turn-tail` 订阅与 `owner`/`mentions` 计算 —— 决定是否显示文件提及链接。
 *   - `revealProcess` —— 展开整轮。
 *
 * 为什么必须重写而非包裹：官方组件内部固定引用官方 `AssistantMarkdown`，
 * 无法从外部替换其中一层（见 spec/DESIGN.md 4.4）。
 */
import { memo, useCallback, useMemo } from 'react'
import type { InjectFace, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type {
  ChatFileMentions, ChatNodeViewProps, ContextMenuHook, ContextMenuTriggerProps,
  PresentationInjected, TurnTailOwnerProps,
} from '../contract/slots.ts'
import { AutoAssistantMarkdown } from './AutoAssistantMarkdown.tsx'

/**
 * 官方 `AssistantNodeInjected` 的本插件对应物。
 *
 * 上游 rc.1 起 `fileMentions` 多了一个 `getFileTriggerProps` 参数（右键菜单
 * 手势绑定），而 `resolveFilePath` 负责把记录里的路径解析成 Host 路径。
 */
export interface AutoAssistantNodeInjected extends PresentationInjected {
  /** 按当前 Session 目录解析路径。 */
  resolveFilePath: (path: string) => string
  /** 解析收尾 Turn 的文件提及，附带普通文件手势回调。 */
  fileMentions: (
    owner: TurnTailOwnerProps,
    getFileTriggerProps: NonNullable<Parameters<ChatFileMentions['forClosing']>[2]>,
  ) => ReturnType<ChatFileMentions['forClosing']>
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
  resolveFilePath?: ((path: string) => string) | undefined
  /** 解析收尾 Turn 的文件提及；缺失时不渲染提及链接。 */
  fileMentions?: AutoAssistantNodeInjected['fileMentions'] | undefined
  /** 宿主 scope 标准面的右键菜单 hook；缺失时没有右键手势。 */
  useContextMenu?: ContextMenuHook['useContextMenu'] | undefined
}

/**
 * 完整 props：node 视图 + presentation 注入 + 可选宿主注入 + 两个子 slot 的渲染器。
 *
 * `ContextMenuHook` 以**交叉类型**方式声明，而不是合并进全局的
 * `SessionStandardProps` —— 后者会污染本包所有 TS 消费者，且与上游真实声明
 * 相撞时报 TS2717。
 */
type AutoAssistantNodeViewProps = ChatNodeViewProps<'assistant-step'>
  & Omit<InjectFace<AutoAssistantNodeInjected>, 'resolveFilePath' | 'fileMentions'>
  & AutoAssistantNodeInjectable
  & PropsRenderSlots<'conversation.chat.reasoning.body' | 'conversation.chat.message.images'>

/** 把一条已解析的文件路径包装成宿主的右键菜单触发属性。 */
type FileTriggerProps = (path: string) => ContextMenuTriggerProps

/**
 * 没有任何右键手势时使用的稳定空实现。
 *
 * 必须是**模块级常量**：它的引用进入 `useMemo` 依赖，每次渲染新建函数会让
 * `mentions` 每帧重算。
 * @returns 空的触发属性。
 */
const NO_GESTURES = (): ContextMenuTriggerProps => ({})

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
export const AutoAssistantNodeView = memo(function AutoAssistantNodeView(props: AutoAssistantNodeViewProps) {
  const { useContextMenu } = props
  return typeof useContextMenu === 'function'
    ? <AutoAssistantNodeViewWithMenu {...props} useContextMenu={useContextMenu} />
    : <AutoAssistantNodeViewWithoutMenu {...props} />
})

/**
 * 注入齐全的形态：调用宿主的 `useContextMenu` 并把它包装成文件手势绑定。
 *
 * Hook 顺序恒定：`useContextMenu()` → `useCallback` → 内层视图的 Hook。
 * 返回值形状在 `getFileTriggerProps` 里校验（宿主版本不匹配时 `useContextMenu`
 * 可能返回 `undefined` 或缺 `getTriggerProps`）。
 * @param props - 完整 node 视图 props（`useContextMenu` 由分派保证存在）。
 * @returns 渲染结果。
 */
function AutoAssistantNodeViewWithMenu({
  useContextMenu, resolveFilePath, sessionId, ...props
}: AutoAssistantNodeViewProps & {
  useContextMenu: NonNullable<AutoAssistantNodeViewProps['useContextMenu']>
}) {
  // 校验宿主 hook 的**返回值**：版本不匹配时可能拿到 undefined 或缺成员。
  const menu = useContextMenu()
  const getFileTriggerProps = useCallback<FileTriggerProps>((path: string) => {
    if (typeof menu?.getTriggerProps !== 'function' || typeof resolveFilePath !== 'function') {
      return NO_GESTURES()
    }
    return menu.getTriggerProps(() => ({
      kind: 'file', value: { sessionId, path: resolveFilePath(path) },
    }))
  }, [menu, resolveFilePath, sessionId])
  return (
    <AutoAssistantNodeViewBody
      {...props}
      resolveFilePath={resolveFilePath}
      sessionId={sessionId}
      getFileTriggerProps={getFileTriggerProps}
    />
  )
}

/**
 * 降级形态：宿主没有注入 `useContextMenu`，不产生任何右键手势。
 * @param props - 完整 node 视图 props。
 * @returns 渲染结果。
 */
function AutoAssistantNodeViewWithoutMenu(props: AutoAssistantNodeViewProps) {
  return <AutoAssistantNodeViewBody {...props} getFileTriggerProps={NO_GESTURES} />
}

/**
 * 两种注入形态共享的视图主体。
 *
 * 这里只消费已经归一化的 `getFileTriggerProps`，因此 Hook 顺序与宿主注入
 * 形状无关。
 * @param props - 完整 node 视图 props 与归一化的手势绑定。
 * @returns 渲染结果。
 */
function AutoAssistantNodeViewBody({
  node, groupPart, useGroupAction, useTurnData, turnProcess, openFile, loadImage, fileMentions,
  usePresentation, renderSlot, t, getFileTriggerProps,
}: AutoAssistantNodeViewProps & { getFileTriggerProps: FileTriggerProps }) {
  const data = node.data
  const turn = node.location.kind === 'turn' || node.location.kind === 'step'
    ? node.location.turn
    : undefined
  const tail = useTurnData('turn-tail')
  const owner = useMemo<TurnTailOwnerProps | undefined>(() => {
    if (turn?.status !== 'closed' || data.finalNode === undefined) return undefined
    if (tail?.closing?.finalNode.seq !== data.finalNode.seq) return undefined
    return { turn, seq: data.finalNode.seq, openFile }
  }, [data.finalNode, openFile, tail, turn])
  // 校验 `fileMentions` 本身：缺失时没有任何解析入口，提及整体降级为
  // undefined（不渲染链接），而不是让整行渲染崩掉。
  const mentions = useMemo(
    () => owner === undefined || typeof fileMentions !== 'function'
      ? undefined
      : fileMentions(owner, getFileTriggerProps),
    [fileMentions, owner, getFileTriggerProps],
  )
  // 第一层的职责：整轮折叠时隐藏属于该过程披露的思考。
  const keepReplies = usePresentation(policy => policy.foldedReplies === 'all')
  // 保留全部回复时，回复行留在折叠外，但它的行内思考仍随折叠隐藏。
  const reasoningHidden = turnProcess !== undefined
    && turnProcess.foldable
    && (keepReplies
      ? groupPart !== 'reasoning'
      : turnProcess.spec.answerStep === data.step && turnProcess.spec.inlineReasoning)
    && !turnProcess.open
  const revealProcess = useCallback(() => { turnProcess?.setOpen(true) }, [turnProcess])
  return (
    <AutoAssistantMarkdown
      // P8 信号层：所属 `assistant-step` 节点的**两个坐标**，供思考行判断收起时机。
      //  - step      （批次坐标）：同批节点要一起展开；
      //  - anchorSeq （操作坐标）：下一条操作一出现就收起。
      // 两者都是节点级的：同一节点内的多段思考共享它们。
      step={data.step}
      anchorSeq={node.anchorSeq}
      blocks={data.blocks}
      groupPart={groupPart}
      streaming={data.status === 'running'}
      textInteractionSource={data.status === 'settled' && data.finalNode?.messageId !== undefined}
      interrupted={data.status === 'interrupted'}
      loadImage={loadImage}
      reasoningHidden={reasoningHidden}
      useGroupAction={useGroupAction}
      usePresentation={usePresentation}
      renderSlot={renderSlot}
      revealProcess={revealProcess}
      mentions={mentions}
      t={t}
    />
  )
}
