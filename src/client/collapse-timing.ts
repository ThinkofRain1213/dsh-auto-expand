/**
 * 收起时机的判据（纯函数）。
 *
 * ## 两个对象、同一套时机
 *
 * 思考行与工具行都渲染在操作组 body 内部、都以「行」为收起单位，并且都由
 * 操作组提供**同样的两个坐标**（见下表）。因此两者可用同一套时机、同一段
 * 判据——不存在「某个时机只对某一方有意义」的情形。
 *
 * 这是 2026-10-23 的修订：此前给思考裁掉了 `'next-call'`，理由是「一个 step
 * 只有一段思考」。那个理由本身没错，但**不该据此改写时机集合**：思考同样有
 * `anchorSeq`，该时机在它身上真实成立、也真的会产生不同效果（思考所属
 * 节点的 `anchorSeq` 是首条可见 chunk 的 seq，本 step 的工具一出现就会被
 * 取代）。人为裁剪只会让两个对象说两套话。
 *
 * ## 四个时机
 *
 * | # | 取值 | 文案 | 判据 | 坐标 | 收起范围 |
 * |---|---|---|---|---|---|
 * | 1 | `'self'` | 本条完成时 | `!done` | — | 本条 |
 * | 2 | `'next-call'` | 下一条操作出现时 | 自己是**最新一条已开始**的操作 | **操作级** | **永远单条** |
 * | 3 | `'next-node'` | 下一批操作出现时 | `step >= latestStep` | **批次级** | 同批多条 |
 * | 4 | `'group'` | 随操作组收起 | 恒真 | — | 全部 |
 *
 * 顺序 = 下拉展示顺序 = **展开范围由窄到宽**，也正好是收起由早到晚。
 *
 * ## 术语
 *
 * | 词 | 指什么 | 对应数据 |
 * |---|---|---|
 * | **本条** | 当前这一行（一段思考 / 一条工具调用） | 一个行实例 |
 * | **操作** | 操作组里的一个节点 | 一个 Chat Node，`anchorSeq` 唯一 |
 * | **批次** | 一次模型输出派发的全部操作 | 同一个 `step` |
 * | **操作组** | 当前轮里连续的一段工作过程 | process group |
 * | 节点 | 「操作」的底层叫法，**只出现在代码与设计文档里**，不进 UI 文案 | Chat Node |
 *
 * ## 两个坐标的真实语义
 *
 * | 坐标 | 表达 | 来源 | 稳定性 |
 * |---|---|---|---|
 * | `step` | **批次**（同一次模型输出相同） | 节点的 `location`（`kind === 'step'` → `step.step`）；缺失时回退 `assistant-step → data.step` / `tool-call → data.root.step` | ✅ 全阶段稳定（`result` 节点没有 `step` 字段，但 location 仍在，见 {@link stepOfNode}） |
 * | `anchorSeq` | **单条操作实际开始的先后** | 节点自带的 `anchorSeq`，但只统计**已开始**的（见 `startedAnchorOfNode`） | ✅ 全阶段稳定 |
 *
 * ⚠️ 操作坐标**必须过滤未开始的成员**。工具节点在流式阶段（`preparing`）就被
 * 创建，`anchorSeq` 此时已经定死；若把未执行的也算进「最新」，同一次模型输出
 * 派发的多条工具会在执行前就分出胜负，只有序号最大的那条能展开——真机已复现
 * 「只有最后一条展开」。过滤后，最新者才会随执行推进而前移。
 *
 * ⚠️ 批次坐标**必须从 `location` 恢复**。上游的 `ToolResultNode`
 * （`ui-conversation/src/client/contract/records.ts:161-183`）不继承
 * `ToolCallHead`，因此没有 `step` 字段：工具一进入 `result` 阶段，
 * `data.root.step` 就消失。节点的 `location` 由引擎按事件在 Session 层级里的
 * 位置解析，`result` 事件仍落在它所属的 step 里，所以是**全阶段稳定**的来源。
 *
 * 早先的实现用「渲染期写 ref」把 `start` 阶段的 step 记下来，但 ref 只在
 * **同一个组件实例**里活着：分页、虚拟滚动、整轮折叠再展开都会卸载并重建
 * 组件，ref 归零后坐标被写坏成 `0`。`0` 不是「未知」——它会被判成「非最新
 * 一批」而误收起。因此这里改用 `location → start 字段 → 未知` 的三层回退，
 * 未知由 {@link isLatestStep} 做 fail-open。
 *
 * `enabled` 由调用方算好（`开关 && group.open && group.auto`），本模块只管
 * 「时机的差异」这一段——思考与工具的判据因此逐字相同。
 */

/** 收起时机。 */
export type CollapseTiming = 'self' | 'next-call' | 'next-node' | 'group'

/**
 * 全部时机取值，顺序 = 下拉展示顺序 = 收起由早到晚。
 *
 * 思考行与工具行**共用这一份**：两者的坐标齐全，四个时机都成立。
 * Host 侧的 schema 也用它，从而两端不可能出现取值集合不一致。
 */
export const COLLAPSE_TIMINGS: readonly CollapseTiming[] = ['self', 'next-call', 'next-node', 'group']

/**
 * 判断某行所属节点是否属于所属操作组的**最新一批**（按 `step`）。
 *
 * 这是「下一批操作出现时」用的批次级判据：同一次模型输出里并行发起的多个
 * 操作共享同一个 `step`，因此它们会被判定为同一批、**一起**保持展开。
 *
 * 用 `>=` 而不是 `==`：组内最新 `step` 单调不减，正常流程下两者等价；但成员
 * 列表暂时不完整时 `>=` 只会多展开、不会误收，是安全的一侧。
 *
 * `latestStep === undefined`（空组、或尚未拿到成员）时**视为最新**：
 * 拿不到信息时保守地保持展开，而不是错误地收起。
 *
 * `step === undefined`（本行坐标未知）时同样**视为最新**：`result` 重挂载后
 * 若 `location` 也不可用，本行就没有批次坐标。把它当成 `0` 会立刻判成
 * 「非最新」而收起——那不是保守的一侧。未知只能 fail-open。
 * @param step - 该行所属节点的 `step`（模型输出轮次）；未知时为 `undefined`。
 * @param latestStep - 所属操作组最新成员的 `step`。
 * @returns 是否属于最新一批。
 */
export function isLatestStep(step: number | undefined, latestStep: number | undefined): boolean {
  return latestStep === undefined || step === undefined || step >= latestStep
}

/**
 * 判断某行所属节点是否为所属操作组的**最新一条已开始的操作**（按 `anchorSeq`）。
 *
 * 这是「下一条操作出现时」用的操作级判据：只有组内**已开始**的成员里
 * `anchorSeq` 最大的那一条展开；下一条开始执行时，前一条立刻收起。
 * 已经做完但还没有后续操作接手的，保持展开（`anchorSeq` 不变，判据仍为真）。
 *
 * `latestAnchorSeq === undefined` 时同样**视为最新**——与 {@link isLatestStep}
 * 保持一致：信号缺失时不要误收用户正在看的内容。
 * @param anchorSeq - 该行所属节点的 `anchorSeq`（节点序号）。
 * @param latestAnchorSeq - 所属操作组**最新一条已开始**成员的 `anchorSeq`（`GroupOpenContext.latestStartedAnchorSeq`）。
 * @returns 是否是最新一条已开始的操作。
 */
export function isLatestAnchor(anchorSeq: number, latestAnchorSeq: number | undefined): boolean {
  return latestAnchorSeq === undefined || anchorSeq >= latestAnchorSeq
}

/**
 * 从一个 Chat 节点里取出它的 `step`（模型输出轮次）。
 *
 * ## 读取顺序（关键）
 *
 * | # | 来源 | 说明 |
 * |---|---|---|
 * | 1 | `node.location` 的 `kind === 'step'` → `location.step.step` | 引擎给的稳定坐标，**`result` 阶段仍存在** |
 * | 2 | `assistant-step → data.step` / `tool-call → data.root.step` | `start` 阶段的回退 |
 * | 3 | 未知 | 返回 `undefined`，由 {@link isLatestStep} 做 fail-open |
 *
 * ## 为什么 location 优先
 *
 * 上游把工具调用的生命周期分成三段（`ToolCallBlock`）：
 *
 * | 节点 | `data.root` |
 * |---|---|
 * | `preparing` | `PreparingToolCall`（有 `step`） |
 * | `start` | `StartedToolCall`（有 `step`） |
 * | `result` | `ToolResultNode`（**没有 `step`**） |
 *
 * 因此工具一进入 `result` 阶段，`data.root.step` 就消失。`location` 由引擎按
 * 事件在 Session 层级里的位置解析（`tool/result` 事件仍落在它所属的 step
 * 里），所以同一节点的 step 在整个生命周期内、以及卸载重挂载之后都保持稳定。
 *
 * 其它节点（`user`、`turn-trigger`、`context` 等）没有 step，返回 `undefined`。
 * @param node - 任意 Chat 节点，或 undefined。
 * @returns 该节点的 step；不适用或未知时为 undefined。
 */
export function stepOfNode(node: unknown): number | undefined {
  if (node === null || typeof node !== 'object') return undefined
  const record = node as {
    readonly kind?: unknown
    readonly location?: {
      readonly kind?: unknown
      readonly step?: { readonly step?: unknown }
    }
    readonly data?: { readonly step?: unknown; readonly root?: { readonly step?: unknown } }
  }
  // 1）引擎坐标：全阶段稳定（`result` 阶段是唯一来源）。
  const location = record.location
  if (location !== null && typeof location === 'object' && location.kind === 'step') {
    const step = location.step?.step
    if (typeof step === 'number') return step
  }
  // 2）start 阶段的字段回退。
  if (record.kind === 'assistant-step') {
    const step = record.data?.step
    return typeof step === 'number' ? step : undefined
  }
  if (record.kind === 'tool-call') {
    const step = record.data?.root?.step
    return typeof step === 'number' ? step : undefined
  }
  // 3）未知。
  return undefined
}

/**
 * 判断「一条操作」是否**已经开始执行**（工具行侧）。
 *
 * 上游把工具调用的生命周期分成三段（`ToolCallBlock`）：
 *
 * | 阶段 | 含义 | 是否已开始 |
 * |---|---|---|
 * | `preparing` | 参数还在流式输出，尚未派发 | **否** |
 * | `start` | `tool/call` 已到达，正在执行 | 是 |
 * | `result` | `tool/result` 已到达，执行完毕 | 是 |
 *
 * 这个区分是「下一条操作出现时」能正确工作的前提：同一次模型输出里的多条
 * 工具在**流式阶段就全部建好了节点**，若把 `preparing` 也算作「已出现」，
 * 它们会从第一帧起就互相取代，最后只剩节点序号最大的那条能展开。
 *
 * ## 未知阶段必须 fail-**closed**
 *
 * 判据只认两个**合法**的已开始形态：`phase === 'start'`，或带 `kind` 的
 * `result` 节点。早先的写法是 `phase !== 'preparing'`——任何不认识的 phase
 * （上游新增阶段、字段缺失、损坏的存档）都会**直接算作已开始**，于是
 * 「未开始的行不展开」这条门在未知阶段上静默失效。未知阶段没有证据表明
 * 操作已经派发，只能保守地算作「未开始」。
 *
 * 注意这与**坐标**的未知不同：坐标未知走 fail-open（{@link isLatestStep}），
 * 因为「拿不到信息」时多展开是安全的一侧，而「未开始」的误判会弹出还没轮到
 * 的行。
 * @param root - `node.data.root`（工具根调用块），可为 undefined。
 * @returns 是否已经开始执行。
 */
export function toolStarted(root: unknown): boolean {
  if (root === null || typeof root !== 'object') return false
  // `result` 节点以 `kind` 标识（官方 `ToolCallTree.tsx:10` 同款判定）。
  if ('kind' in root) return (root as { readonly kind?: unknown }).kind === 'tool-result'
  return (root as { readonly phase?: unknown }).phase === 'start'
}

/**
 * 从一个 Chat 节点里取出「它**开始执行**时的节点序号」；尚未开始时返回 `undefined`。
 *
 * 这是「下一条操作出现时」用的操作坐标。与 {@link stepOfNode} 的区别：
 *
 * | 坐标 | 表达 | 未开始时 |
 * |---|---|---|
 * | `step` | 批次（同一次模型输出） | 有值 |
 * | 本函数 | 单条操作**实际开始**的先后 | **`undefined`** |
 *
 * 为什么要过滤未开始的：工具节点在**流式阶段**（`preparing`）就被创建，
 * `anchorSeq` 此时已经定死。若直接拿它比较，同一次模型输出派发的多条工具会
 * 在执行前就分出「谁最大」，于是只有序号最大的那条能展开。只把**已开始**的
 * 成员纳入比较，最新者才会随执行推进而前移——这正是「当前跑哪条就展示哪条，
 * 下一条开始执行时上一条才收起」。
 *
 * 两类节点的判定：
 *
 * | 节点类型 | 视为已开始的条件 |
 * |---|---|
 * | `assistant-step` | 一出现即在流式产出内容，恒为已开始 |
 * | `tool-call` | `root` 是合法的 `start` / `result` 阶段（见 {@link toolStarted}；未知 phase 不算） |
 * @param node - 任意 Chat 节点，或 undefined。
 * @returns 已开始时返回该节点的 `anchorSeq`；未开始或不适用时返回 `undefined`。
 */
export function startedAnchorOfNode(node: unknown): number | undefined {
  if (node === null || typeof node !== 'object') return undefined
  const record = node as {
    readonly kind?: unknown
    readonly anchorSeq?: unknown
    readonly data?: { readonly root?: unknown }
  }
  const anchorSeq = record.anchorSeq
  if (typeof anchorSeq !== 'number') return undefined
  if (record.kind === 'assistant-step') return anchorSeq
  if (record.kind !== 'tool-call') return undefined
  return toolStarted(record.data?.root) ? anchorSeq : undefined
}

// ── 组级聚合（`AutoGroupSeat` 的成员遍历）──────────────────────────────
//
// 组级两个坐标必须**逐成员**算：「是不是最新一批」「是不是最新一条已开始的」。
// 单靠行级坐标无法回答（行只看得到自己），而 `useChatNode` 只能在固定 key 上
// 取一个节点、不能遍历成员列表——所以 `AutoGroupSeat` 直接读快照里的节点存储。
//
// 抽成纯函数是为了让「start → result 序列不得回退」这条能被直接断言：
// 组件渲染层在 node:test 里挂不起来，而复制一份 max 循环的探针与源码脱节后
// 仍会通过。

/** 组成员引用（只取定位节点用的 `key`）。 */
export interface MemberKeyReference {
  /** 快照里节点的 key。 */
  readonly key: string
}

/**
 * 计算所属操作组**最新一批**的 `step`（批次坐标）。
 *
 * 成员坐标走 {@link stepOfNode}——即 location 优先。这保证工具进入 `result`
 * 阶段后组级坐标**不回退**：成员的 `data.root.step` 消失，但 `location` 仍
 * 读出同一个 step。
 *
 * 全部成员都拿不到坐标时返回 `undefined`（由 {@link isLatestStep} 做
 * fail-open）。**不保存历史最大值**：组件重挂载时从当前可证明的坐标重新
 * 派生，宁可保守展开，也不虚构一个过去的值。
 * @param members - 组内成员引用。
 * @param nodeOf - 按 key 取快照节点。
 * @returns 最新一批的 step；无坐标可证明时为 `undefined`。
 */
export function latestStepOf(
  members: readonly MemberKeyReference[],
  nodeOf: (key: string) => unknown,
): number | undefined {
  let latest: number | undefined
  for (const member of members) {
    const step = stepOfNode(nodeOf(member.key))
    if (step !== undefined && (latest === undefined || step > latest)) latest = step
  }
  return latest
}

/**
 * 计算所属操作组**最新一条已开始的操作**的 `anchorSeq`（操作坐标）。
 *
 * 只统计已开始的成员（{@link startedAnchorOfNode}）：工具节点在流式阶段就
 * 已创建、`anchorSeq` 定死，若把未执行的也算进来，同批多条会在执行前分出
 * 胜负，只有序号最大的那条能展开。
 * @param members - 组内成员引用。
 * @param nodeOf - 按 key 取快照节点。
 * @returns 最新已开始操作的 `anchorSeq`；无已开始成员时为 `undefined`。
 */
export function latestStartedAnchorOf(
  members: readonly MemberKeyReference[],
  nodeOf: (key: string) => unknown,
): number | undefined {
  let latest: number | undefined
  for (const member of members) {
    const started = startedAnchorOfNode(nodeOf(member.key))
    if (started !== undefined && (latest === undefined || started > latest)) latest = started
  }
  return latest
}

/**
 * 组内某一类可展开行的最新 anchorSeq。
 *
 * 新增的 context/system-prompt 与 command/compaction 行没有「assistant-step /
 * tool-call 的已开始」语义，不能用 {@link latestStartedAnchorOf} 的坐标范围
 * 比较：context 的 anchor 是输入事件 seq，system-prompt 锚定请求前，通常小于
 * 后续 assistant-step 的 firstVisibleSeq；反之只有命令/上下文时该坐标又为
 * undefined，会让所有行都判「最新」。因此每类行只在本类内部比较「谁是最新
 * 一条」，既能让后续同类行取代前一条，也不会被无关类别的锚点误收。
 * @param members - 组内成员引用。
 * @param nodeOf - 按 key 取快照节点。
 * @param kinds - 参与本类比较的 ChatNode kind 集合。
 * @returns 本类最新 anchorSeq；本类尚无成员时为 undefined。
 */
function latestAnchorOfKinds(
  members: readonly MemberKeyReference[],
  nodeOf: (key: string) => unknown,
  kinds: ReadonlySet<string>,
): number | undefined {
  let latest: number | undefined
  for (const member of members) {
    const node = nodeOf(member.key)
    if (node === null || typeof node !== 'object') continue
    const record = node as { readonly kind?: unknown; readonly anchorSeq?: unknown }
    if (typeof record.kind !== 'string' || !kinds.has(record.kind)) continue
    if (typeof record.anchorSeq !== 'number') continue
    if (latest === undefined || record.anchorSeq > latest) latest = record.anchorSeq
  }
  return latest
}

const CONTEXT_ANCHOR_KINDS = new Set(['context', 'system-prompt'])
const COMMAND_ANCHOR_KINDS = new Set(['command', 'manual-compaction', 'compaction'])

/**
 * 组内上下文/系统提示类行（context、system-prompt）的最新 anchorSeq。
 * @param members - 组内成员引用。
 * @param nodeOf - 按 key 取快照节点。
 * @returns 最新同类 anchorSeq；无成员时为 undefined（由行判据 fail-open）。
 */
export function latestContextAnchorOf(
  members: readonly MemberKeyReference[],
  nodeOf: (key: string) => unknown,
): number | undefined {
  return latestAnchorOfKinds(members, nodeOf, CONTEXT_ANCHOR_KINDS)
}

/**
 * 组内命令结果类行（command、manual-compaction、compaction）的最新 anchorSeq。
 * @param members - 组内成员引用。
 * @param nodeOf - 按 key 取快照节点。
 * @returns 最新同类 anchorSeq；无成员时为 undefined（由行判据 fail-open）。
 */
export function latestCommandAnchorOf(
  members: readonly MemberKeyReference[],
  nodeOf: (key: string) => unknown,
): number | undefined {
  return latestAnchorOfKinds(members, nodeOf, COMMAND_ANCHOR_KINDS)
}

/** {@link autoOpenFor} 的输入。 */
export interface CollapseTimingInput {
  /** 收起时机。 */
  readonly timing: CollapseTiming
  /** 该行自身的工作是否已经做完（思考不再是流式尾部 / 工具已进入 `result`）。 */
  readonly done: boolean
  /** 该行是否属于所属操作组的**最新一批**（按 `step`，批次级判据）。 */
  readonly isLatestBatch: boolean
  /**
   * 该行是否为所属操作组里**最新一条已开始**的操作（按 `anchorSeq`，操作级判据）。
   *
   * 未开始的行（工具还在 `preparing`）由调用方直接传 `false`。
   */
  readonly isLatestNode: boolean
  /** 上游是否允许自动展开：`开关 && group.open && group.auto`。 */
  readonly enabled: boolean
}

/**
 * 判断某行此刻是否应处于自动展开状态。
 *
 * 思考行与工具行调用的是同一个函数、同一组字段——两者的差别只在**信号怎么
 * 取**（`done` 是 `!running` 还是 `result` 阶段、`step` 从 `data.step` 还是
 * `location` 派生），不在判据本身。
 * @param input - 收起时机与两个判据信号。
 * @returns 是否自动展开。
 */
export function autoOpenFor(input: CollapseTimingInput): boolean {
  if (!input.enabled) return false
  switch (input.timing) {
    // 本条做完就收。
    case 'self':
      return !input.done
    // 操作级：只留最新的一条操作，下一条一出现前面的立刻收。
    case 'next-call':
      return input.isLatestNode
    // 批次级：同批一起留，等下一批出现。
    case 'next-node':
      return input.isLatestBatch
    // 留到所属操作组结束。
    case 'group':
      return true
  }
}
