/**
 * 官方 `ToolCallTree` 的**包裹层**（P7）。
 *
 * ## 为什么是「包裹」而不是「替换」
 *
 * P4 曾用**替换**的方式接管 `tool-call`：写一个极简组件顶替官方渲染器，
 * 结果把官方 `GenericToolCard` 这条 fallback 主路径一起顶掉——`pwsh`
 * （没有专用 toolview，走 fallback）从终端卡片退化成一行纯文本。
 * 全过程见 `spec/P4-ROLLBACK.md`。
 *
 * 本文件的思路相反：官方 `ToolCallTree` **原样渲染在包裹层内部**，
 * 只覆盖它从 props 接收的那一个 `useDisclosure`，并额外提供一个状态 context。
 * 因此 toolview 的 keyed 分派、`GenericToolCard` fallback、`SubCalls` 递归
 * 全部仍是官方代码，**不需要克隆 `ui-tool` 的任何文件**。
 *
 * 上游版本：`@deepseek-ai/dsh-client-ui-tool@0.3.0-rc.4`，commit 22a53e17f6。
 * 包裹契约以 `ui-tool/src/client/tool/ToolCallTree.tsx` 与
 * `ui-tool/src/client/contract/slots.ts`（`ToolTreeProps`）为准。
 *
 * ## 为什么必须包裹而不是重新注册
 *
 * `SlotCore.register` 拒绝为已声明的子 slot 再声明一次（`tool.call.toolview`），
 * 而不声明 children 就拿不到 `renderSlot`，也就渲染不出任何工具行。
 * 详见 `wrap.ts` 与 `spec/DESIGN.md` 第 4 节。
 *
 * ## P8 信号层
 *
 * 包裹层把本节点的三个信号通过 `ToolRowContext` 送进每一行
 * `useAutoToolDisclosure`：
 *
 * | 信号 | 用途 |
 * |---|---|
 * | `step` | 批次坐标（「下一批操作出现时」） |
 * | `anchorSeq` | 操作坐标（「下一条操作出现时」） |
 * | `started` | 是否已走出 `preparing`（未开始的行不自动展开） |
 * | `done` | 是否已进入 `result`（「本条完成时」） |
 *
 * 为什么必须用 context：官方 `useDisclosure` 的契约是**无参调用**，hook 拿不到
 * 调用它的那一行的任何数据。context 是在不克隆官方组件的前提下，把这些
 * 节点级信号送到每一行 hook 里的唯一通道。
 *
 * ## 稳定坐标：`location` 优先，不用渲染期 ref
 *
 * `step` 由 `stepOfNode(node)` 派生：节点的 `location`（`kind === 'step'`）
 * 优先，其次回退 `data.root.step`，两者都没有时保持**未知**（`undefined`）。
 *
 * 早先的实现用 `useStableToolStep` 在**渲染期写 ref**，把 `start` 阶段的
 * step 记下来给 `result` 阶段用。那样有两个问题：
 *
 * | 问题 | 后果 |
 * |---|---|
 * | 渲染期写 ref 违反 React 的纯渲染约定 | 并发渲染 / 严格模式下不可预测 |
 * | ref 只在同一实例里活着 | 卸载重挂载（分页、虚拟滚动、整轮折叠再展开）后归零 |
 *
 * 归零后的 `0` 会被判成「非最新一批」而**误收起**，且所有行都变 0 时又会
 * 「全部展开」——正是真机上看到的诡异跳变。`location` 是引擎按事件在 Session
 * 层级里的位置解析出来的，`result` 事件仍落在所属 step 里，因此全阶段、
 * 跨重挂载都稳定（见 `collapse-timing.ts` 的 `stepOfNode`）。
 *
 * ## P9：覆盖 `inspectCall`（第二个被覆盖的 prop）
 *
 * 官方工具行的「查看」按钮由 `inspect !== undefined` 一个信号决定，而 `inspect`
 * 由 `ToolCallTree` 从 props 的 `inspectCall` 派生（rc.4 `ToolCallTree.tsx:41`）。
 * 包裹层因此按用户设置决定**是否把 `inspectCall` 透传下去**：置空后，
 * `ToolRow`（含 rc.4 新增的 `SourceCodeRow` 程序源码行）、`QuestionToolRow`、
 * `bash-sample` 上的 `InspectButton`（`ToolRow.tsx:448-450` 等）、`ToolDetails`
 * 给按钮让位的 88px 内边距（`ToolRow.tsx:416` 的 `hasInspect` →
 * `ToolDetails.module.css` 的 `[data-inspect]`），以及按钮预留的那一行高度会
 * **一起**消失——不改 CSS，不克隆 `ToolRow`。
 *
 * ⚠️ 上游的「查看」按钮只出现在**展开内容**分支里
 * （`ui-tool/src/client/tool/components/ToolRow.tsx:337-457`：`expandedContent`
 * 是 `open ? (…) : undefined`，按钮位于展开臂内部；`QuestionToolRow.tsx:57`、
 * `bash-sample.tsx:128` 同样在 `open` 的门内），收起时它本就不渲染。因此
 * 「收起后交回官方 `inspectCall`」不会凭空多出按钮——这是 M-3 驳回
 * per-row expanded 的依据。判据（`inspect-button-scope.ts`）保持现状。
 *
 * rc.4 把按钮抽成 `@deepseek-ai/dsh-client-ui-primitives/client` 的
 * `InspectButton`，悬停显隐改由 `[data-inspect-scope]:hover` 驱动
 * （`InspectButton.module.css:29-32`，各工具行根节点加 `data-inspect-scope`）。
 * 这只是样式归属变化：是否渲染仍只由 `inspect !== undefined` 决定，空函数
 * 仍会造出可见但无反应的按钮，所以 `inspectCallFor` 的语义不变。
 *
 * ## rc.4：程序/代码行（`ProgramCallBranch`）
 *
 * rc.4 的 `ToolCallTree.tsx` 把 `run_code` / `cua_run_code` 归为 `code`
 * （`models/tool-call-model.ts` 的 `TOOL_VARIANTS`），并在 `ToolCallBranch`
 * 外面多包一层 `ProgramCallBranch`（`ToolCallTree.tsx:130-141`）：
 *
 * - 程序头行**自己**调用 `useDisclosure()`（`ToolCallTree.tsx:134`），
 *   `expanded = programCallsOpen || opened`；
 * - `usePresentation(policy => policy.programCallsOpen)` 由官方 `ToolCallTree`
 *   自己从 props 读取（`ToolCallTree.tsx:231`）；`programCallsOpen` 只对
 *   verbose 工作详情模式为 `true`（`ui-chat/src/client/presentation-policy.ts:52-59`），
 *   此时官方强制程序头行展开且不可折叠（`collapsible={!programCallsOpen}`）；
 * - 程序头行展开时 `children` 才挂载：程序自身的 toolview（`SourceCodeRow` →
 *   `ToolRow`）与 `SubCallList` 的子调用行，它们各自照常调用 `useDisclosure()`。
 *
 * 本包裹层在 rc.4 不需要额外适配，契约仍然成立：
 *
 * - `ToolCallTree` 仍从 props 接收 `useDisclosure` 并层层透传（`ProgramCallBranch`
 *   `:195`、`ToolCallBranch` `:166/:179`、`SubCallList` → `ToolCallBranch`、
 *   根节点 `:241`）。`ProgramCallBranch` 渲染在包裹层的
 *   `ToolRowContext.Provider` 之内，`GroupOpenContext` /
 *   `DisclosureResetContext` 在更外层，因此它调用的是插件的
 *   `useAutoToolDisclosure`：无参、每次调用独立状态（由 `useId` 各自登记）、
 *   共享根节点的 `step/anchorSeq/started/done`，并照常参与
 *   manual-row-registry、四时机与 Turn reset。程序头行因此和源码行、子调用行
 *   一起自动展开/收起；用户手动点击头行只覆盖头行自己的 disclosure。
 * - `usePresentation` 经 `{...props}` 原样透传给官方，包裹层不读取、不覆盖，
 *   所以官方 verbose 模式的「程序行强制展开」语义保持原样；插件仍决定内层
 *   toolview / 子调用行各自的自动展开。
 * - `inspectCall` 仍只在 `ToolCall`（`ToolCallTree.tsx:41`）由
 *   `inspectCall === undefined` 派生为 `inspect`，再经 `ToolCallBranch` /
 *   `SubCallList` 传给每个 `ToolCall`（含 `SourceCodeRow` 与子调用行）；
 *   程序头行 `ProgramCallRow` 本身没有查看按钮。因此在根 props 上置空
 *   `inspectCall` 后，程序源码行与子调用行的 `InspectButton` 一样被隐藏，
 *   机制未被 rc.4 的 `InspectButton` 抽离或 `data-inspect-scope` 改变。
 *
 * 判据见 `../inspect-button-scope.ts`。
 */
import { useContext, useMemo, type ComponentType } from 'react'
import { stepOfNode, toolStarted } from '../collapse-timing.ts'
import { inspectCallFor } from '../inspect-button-scope.ts'
import { GroupOpenContext } from '../group-open-context.ts'
import { useAutoExpandSettings } from '../settings.ts'
import { toolRowAutoOpen } from './tool-auto-open.ts'
import { ToolRowContext, type ToolRowState } from './tool-row-context.ts'
import { useAutoToolDisclosure } from './use-tool-disclosure.ts'

/**
 * 包裹层透传的 props。
 *
 * 官方类型是 `ToolTreeProps`（`ui-tool` 的 `contract/slots.ts`），但这里只
 * 做透传与单点覆盖，不需要引用它——这样也避免为包裹层引入跨包类型依赖。
 */
type ToolTreePassthroughProps = Record<string, unknown>

/** 包裹层能从 `props.node` 读到的部分（只声明用到的字段）。 */
interface ToolCallNodeShape {
  readonly kind: string
  readonly anchorSeq: number
  /** 引擎给的 Session 层级位置；`kind === 'step'` 时含批次坐标。 */
  readonly location?: unknown
  readonly data: { readonly root: unknown }
}

/**
 * 构造 `tool-call` 的包装器：把官方 `ToolCallTree` 渲染在包裹层内部。
 *
 * 与 `makeAutoFlow` / `makeAutoAssistant` 的根本不同：那两者**替代** `inner`
 * （完全不使用它），本包装器**使用** `inner`——这正是「包裹而非替换」。
 * @param inner - 官方 `ToolCallTree` 组件。
 * @returns 覆盖 `useDisclosure`、其余 props 透传的包裹组件。
 */
export function makeAutoToolCallTree(inner: ComponentType<never>): ComponentType<never> {
  const Inner = inner as unknown as ComponentType<ToolTreePassthroughProps>

  /**
   * 官方工具行的包裹层。
   * @param props - 官方 `ToolCallTree` 的全部 props。
   * @returns 官方工具行（使用插件的自动展开状态）。
   */
  function AutoToolCallTree(props: ToolTreePassthroughProps) {
    const node = props.node as ToolCallNodeShape | undefined
    const root = node?.data.root
    // `'kind' in root` 就是官方 `ToolCallTree.tsx:12-15` 判定 `result` 阶段的方式。
    const done = root !== null && typeof root === 'object' && 'kind' in root
    // `preparing` 阶段参数还在流式、尚未派发执行 → 不算「已开始」；未知 phase 同理。
    const started = toolStarted(root)
    // `step` 从节点派生：`location` 优先（result 阶段仍稳定），其次 `root.step`，
    // 都没有时保持未知（不写 0）。见 `stepOfNode` 与文件头「稳定坐标」。
    const step = stepOfNode(node)
    // anchorSeq 是节点自带的，全阶段稳定（不随 start/result 变化）。
    const anchorSeq = node?.anchorSeq ?? 0
    const state = useMemo<ToolRowState>(
      () => ({ step, anchorSeq, started, done }),
      [step, anchorSeq, started, done],
    )
    // ── P9：按设置决定是否透传 `inspectCall` ───────────────────────────────
    // 判据与「这一行是否展开」**完全共用** `toolRowAutoOpen`：运行中就藏按钮，
    // 收起后交回官方。因此按钮的消失时机永远与工具行的收起时机同步，
    // 不会出现「行还亮着、按钮却已交回」这种不一致。
    //
    // 必须订阅设置（`useAutoExpandSettings`），不能在 `apply()` 时读一次快照：
    // 否则用户切换档位或收起时机后，已经挂载的行不会响应，要刷新页面才生效。
    const settings = useAutoExpandSettings()
    const group = useContext(GroupOpenContext)
    const autoOpen = toolRowAutoOpen({
      timing: settings.toolCollapseTiming,
      done,
      started,
      step,
      anchorSeq,
      latestStep: group.latestStep,
      latestStartedAnchorSeq: group.latestStartedAnchorSeq,
      toolAutoExpand: settings.toolAutoExpand,
      groupOpen: group.open,
      groupAuto: group.auto,
    })
    const inspectCall = inspectCallFor({
      scope: settings.inspectButtonHideScope,
      autoOpen,
      inspectCall: props.inspectCall as ((callId: string) => void) | undefined,
    })
    return (
      <ToolRowContext.Provider value={state}>
        {/*
          覆盖两个 prop，其余原样透传：
          - `useDisclosure`：自动展开策略；
          - `inspectCall`：查看按钮的隐藏范围。

          显式传 `undefined` 而不是空函数或 `null`——官方判的是
          `inspect !== undefined`，空函数会造出一个渲染出来、点了没反应的
          按钮，比不隐藏更糟。

          直接传模块级函数、不包 `useMemo`：官方 `ToolCall` 把 `useDisclosure`
          列入 `useMemo` 依赖（`ui-tool/.../ToolCallTree.tsx:32-42`），而模块级函数
          的引用天然恒定——内联新建函数会让官方的 `owner` 对象每次渲染重建。
          rc.4 新增的 `ProgramCallBranch` 也直接调用这个 prop，引用恒定同样
          避免它每次渲染拿到新的 hook 工厂。
        */}
        <Inner {...props} useDisclosure={useAutoToolDisclosure} inspectCall={inspectCall} />
      </ToolRowContext.Provider>
    )
  }

  return AutoToolCallTree as unknown as ComponentType<never>
}
