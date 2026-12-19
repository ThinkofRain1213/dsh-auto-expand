# 能力矩阵

> 日期：2026-10-23（§1.2.1 于同日第二次查证后修订：思考与工具统一为四个时机）
> 增补：2026-11-18（§1.2.2 操作组三维收起与手动意图层，**已实施**）
> 状态：**已实施**（P8）。用户授权落盘。
> 上游：`@deepseek-ai/dsh-client-ui-chat` / `dsh-client-ui-tool` @0.2.1-rc.3，commit `1f81c047fc`
> （rc.2 → rc.3 已核对：本插件克隆的 29 个上游来源内容零漂移）

---

## 0. 一句话

把「让当前轮的工作保持可见」拆成一组**正交的能力维度**（展开对象 × 触发条件 × 收起时机 × 高度 × 动画），
逐项标注官方现状、插件现状、代价与状态。

**这张表是后续所有「展开 / 收起」类需求的入口。** 拿到新需求先在这里定位是哪一格，
再决定是复用已有机制、新增接管点，还是直接归入否决项。

---

## 1. 主矩阵

状态图例：

| 符号 | 含义 |
|---|---|
| ✅ | 已实现并真机验收 |
| ⚠️ | 已实现但存在已知未解决问题 |
| 🔶 | 设计/可行性已明确，**未实施** |
| ⏸️ | 设计完成，用户决定**暂缓** |
| ❌ | 已否决或判定不可行 |
| 🔍 | **未验证**，结论基于代码阅读，必须真机确认 |

### 1.1 A 组：展开能力（谁自动展开）

| # | 能力 | 作用对象 | 官方现状 | 插件现状 | 设置项 | 状态 |
|---|---|---|---|---|---|---|
| A1 | **操作组大段自动展开** | 当前轮的操作组 body（`ChatGroupSeat`） | 默认折叠 | 已实现：`useAutoDisclosure(!closed)` | `groupAutoExpand` | ✅ P2 |
| A2 | **思考自动展开** | `assistant-step` 的 reasoning 行 | 恒折叠 | 已实现：`useAutoDisclosure(running && groupOpen)` | `reasoningAutoExpand` | ✅ P3 |
| A3 | **工具自动展开** | `tool-call` 节点的工具行（`ToolRow`） | 恒折叠 | ✅ **已实现**：包裹 `ToolCallTree`，零新增克隆 | `toolAutoExpand` | ✅ P7 |
| A4 | 工具自动展开**按工具细分** | 按工具名 / 工具类别分策略 | — | 未做 | 无 | ⏸️ 未来（用户已预埋） |
| A5 | 整轮（大对话轮次）展开 | `turn-process` 节点 | 由 `collapseTiming` 控制 | 未接管（**刻意**） | 官方 `collapseTiming` | ✅ 官方 |

### 1.2 B 组：收起时机（何时收）

| # | 能力 | 作用对象 | 官方现状 | 插件现状 | 状态 |
|---|---|---|---|---|---|
| B1 | 操作组 body 收起时机 | group body | 「正文出现」即收，且**只有一次** | **可配置**：时机 × 条件 × 手动行处理三维，默认「组结束 + 总是允许 + 一并收起」 | ✅ P2 / 2026-11-18 |
| B2 | **思考收起时机（默认）** | reasoning 行 | 手动 | 可配置，默认「下一条操作出现时」 | ✅ P8 |
| B3 | **思考收起时机可配置** | reasoning 行 | — | ✅ 四选一（与工具相同） | ✅ P8 |
| B4 | **工具收起时机** | 工具行 | 手动 | ✅ 四选一，默认「下一条操作出现时」 | ✅ P8 |
| B5 | 整轮收起时机 | `turn-process` | `completion` / `next-input` | 未接管 | ✅ 官方 |
| B6 | **有手动展开行时是否允许收组** | group body | 无此概念 | ✅ 二选一：总是允许（默认）/ 仅在没有手动展开行时 | ✅ 2026-11-18 |
| B7 | **实际收组时对手动行的处理** | 组内手动展开行 | 无此概念 | ✅ 二选一：一并收起（默认）/ 保留展开状态 | ✅ 2026-11-18 |

### 1.3 C 组：官方入口的收纳（✅ P9）

| # | 能力 | 作用对象 | 官方现状 | 插件现状 | 状态 |
|---|---|---|---|---|---|
| C1 | **查看按钮的隐藏范围** | `ToolRow` 的 `inspectButton` | 悬停显现，不可配置 | ✅ 三选一：不隐藏 / 仅运行中隐藏 / 全部隐藏（默认） | ✅ P9 |
| C2 | 工具行按工具细分策略 | 按工具名 / 类别 | — | 未做 | ⏸️ 未来（用户已预埋，见 A4） |

#### 1.3.1 查看按钮：**一处拦截，五处连带消失**

官方的「查看」按钮由**一个信号**决定是否渲染：

| 位置 | 判据 |
|---|---|
| `ToolRow.tsx:357`（通用工具行） | `inspect !== undefined` |
| `QuestionToolRow.tsx:57`（提问行） | 同上 |
| `bash-sample.tsx:158`（bash 示例行） | 同上 |
| `ToolRow.tsx:325` → `ToolDetails` 的 `hasInspect` | 同上 |
| `ToolRow.module.css:126` 的 `.inspectButton` 占位 | 同上（不渲染则行高消失） |

而 `inspect` 由 `ToolCallTree.tsx:38` 从 props 的 `inspectCall` 派生。因此本插件
只需在包裹层（`AutoToolCallTree`）决定**是否透传 `inspectCall`**——不改 CSS，
不克隆 `ToolRow`。判据见 `src/client/inspect-button-scope.ts`。

> **为什么不能只把按钮变透明**：官方 `.inspectButton` 平时就是 `opacity: 0`，
> 但仍然 `display: inline-flex` + `margin: 4px 0 2px 4px` 占着一行高度。
> 只藏视觉会留下一条空行——这正是本能力要一并去掉的东西。

**判据**：「仅运行中隐藏」看的是 **`toolRowAutoOpen()` 的结果**——与「这一行是否
展开」同一个函数，因此按钮的消失与工具行的收起时机**永远同步**。收起后不再控制，
交回官方。

> 早先的实现用 `GroupOpenContext.auto`（操作组是否 `closed`），那是组级信号，
> 与工具行的收起时机无关，在「一轮内出现中间回复」时会提前交回官方。已修正
> （审查报告 I-1）。

**依赖**：「运行中」需要自动展开成立（`工具开关 && 组展开 && 组自动窗口`）。
开关关掉时该档等同于「不隐藏」——设置卡片会在说明里点名原因，但该行**不变灰**
（用户要求它是独立设置）。

#### 1.2.1 收起时机：**四个**（2026-10-23 第二次查证，✅ P8 已实施）

**思考与工具**：同一套四个时机、同一段判据。两者都由操作组提供同样的两个坐标，
因此不存在「某个时机只对某一方有意义」。

| # | 时机 | 判据 | 坐标 | 范围 |
|---|---|---|---|---|
| **1** | **本条完成时** | `!done` | — | 本条 |
| **2** | **下一条操作出现时** | 自己是**最新一条已开始**的操作 | 操作级 | **永远单条** |
| **3** | **下一批操作出现时**（默认） | `step >= latestStep` | 批次级 | 同批多条 |
| **4** | **随操作组收起** | 恒真 | — | 全部 |

顺序 = 下拉展示顺序 = **收起由早到晚**（也是展开范围由窄到宽）。

> **为什么两边对称**（2026-10-23 修订，推翻同日早些时候的结论）：
>
> 曾给思考裁掉 ②，理由是「`assistant-step` 的 key 是 `turn:step`
> （`assistant.ts:297`）——一个 step 只有一段思考」。**该事实成立**，但它不足以
> 支撑裁剪：
>
> - 思考行同样读 `anchorSeq`，② 在它身上**真实成立**且**真的会得出不同结果**
>   （思考所属节点的 `anchorSeq` 是本节点首条可见 chunk 的 seq，本 step 的工具
>   一出现就会被取代）；
> - 裁剪的直接后果是三套分叉：两份时机列表、两套文案、两个 Host 枚举。
>
> 结论：**按真实语义，两个对象完全对称**。差别只在信号怎么取，不在判据本身。

> **② 与 ③ 的真实差别**（并行 vs 串行）：
>
> | 场景 | ③ 下一批 | ② 下一条 |
> |---|---|---|
> | A/B/C **同批串行** | 三条一起留，直到下一批 | **逐条交替**：A 完保持，B 开始才收 A |
> | **真并发**（多个 `read`） | 三条一起留，直到下一批 | 同时开始 → 一起展开 |
>
> ③ 是「同批累积」，② 是「永远单条」。

> **为什么操作判据必须只统计「已开始」**（2026-10-23 真机修复）：
>
> 工具节点在**流式阶段**（`phase === 'preparing'`）就被创建，`anchorSeq` 此刻
> 已经定死。若把未执行的成员也算进「最新」，同一批派发的多条工具会在执行前就
> 分出胜负——只有序号最大的那条能展开（真机已复现「只有最后一条展开」）。
>
> 只统计走出 `preparing` 的成员，最新者才会随执行推进而前移：
>
> | 时刻 | 已开始成员 | 最新 | 结果 |
> |---|---|---|---|
> | 三条都在 preparing | 只有思考节点 | 思考 | 都展开着等执行 |
> | A 执行中 | 思考、A | A | 只有 A 展开 |
> | A 完成、B 未开始 | 思考、A | A | A 保持展开 |
> | B 开始 | 思考、A、B | B | A 收起、B 展开 |
> | 全部完成 | 思考、A、B、C | C | 只留 C 展开，不再整批重开 |
>
> 实现：`startedAnchorOfNode()`（`collapse-timing.ts`）过滤 `preparing`，
> `AutoGroupSeat` 遍历成员把结果放进 `GroupOpenContext.latestStartedAnchorSeq`。

> **两个坐标的粒度**：
> `step` 表达**批次**（同一次模型输出派发的操作共享同一 step）；
> `anchorSeq` 表达**单条操作**（每节点唯一），但**必须过滤未开始的成员**
> （见上一段）。两者解决的是不同问题，缺一不可。
>
> ⚠️ `step` 在 `result` 阶段**不再来自 `data.root.step`**（`ToolResultNode` 不继承
> `ToolCallHead`）。插件改由 `stepOfNode()` 按 `location → start 字段 → undefined`
> 派生：`location.kind === 'step'` 优先（引擎坐标，全阶段稳定），缺失时回退
> `assistant-step → data.step` / `tool-call → data.root.step`，仍未知则返回
> `undefined` 并 fail-open（视为「最新一批」，保持展开）。**不存在 `locationStep = 0`
> 的兜底**：`0` 会被判成「非最新」而误收起。早期用渲染期 `useRef` 固定 step 的
> `useStableToolStep` 已删除——ref 只在同一组件实例里活着，分页/虚拟滚动/整轮
> 折叠都会卸载重建它。详见 `P8-PLAN.md` §2.3.1。

**默认值**：思考与工具都是 **3（下一批操作出现时）**。

### 四段统一判据

四个时机可以归约成**同一个公式**（思考与工具**完全共用**）：

```
enabled    = 开关 && groupOpen && groupAuto
self       = enabled && !done
next-call  = enabled && isLatestNode      // anchorSeq，且只统计 started 成员
next-node  = enabled && isLatestBatch     // step
group      = enabled
```

每个对象提供的信号（**两边都齐全**）：

| 信号 | 思考 | 工具 |
|---|---|---|
| `done` | `!running`（非流式尾部） | `'kind' in node.data.root`（`result` 阶段） |
| `isLatestBatch`（step） | ✅ `data.step`（`location` 优先） | ✅ `stepOfNode(node)`：`location.step.step` → `data.root.step` → `undefined`（未知 fail-open） |
| `isLatestNode`（anchorSeq） | ✅ 节点自带 | ✅ 节点自带，但**只有 `started` 为真时才参与判据** |
| `started` | 恒为真（节点一出现就在流式产出） | `root` 非 `preparing` |

### 代码证据（全部查证，非推理）

| 事实 | 证据 |
|---|---|
| **`step` 是模型输出轮次，并行工具共享** | `ToolCallHead.step`（`records.ts:277`）；`rootCall` 填 `match.event.data.step` |
| **`step` 只到节点级（一个 step 一个 assistant-step 节点）** | `assistant.ts:297` 的 key 是 `turn:step` |
| **思考是 `assistant-step` 节点内部的 block，不是独立节点** | `assistant.ts:104-136` 的 `blocks[chunk.index]`；`assistant.ts:60` `blockIsVisible` 对 `tool-call` 返回 false |
| **思考的 `anchorSeq` 是节点级的** | `assistant.ts:266`：`firstVisibleSeq ?? settled.seq` |
| **工具的 `anchorSeq` 是它自己的** | `tool.ts:343-344`：`context.start?.event.seq` |
| `anchorSeq` 全阶段稳定 | `common.ts:47` 注释「sortable render position」；`chat-snapshot-builder.ts:100` 用它排序 |
| group 成员列表有序 | `groups.ts:28` 注释「**ordered, non-nested** Node references」 |
| group 层能拿成员节点数据 | `AutoGroupSeat.tsx` 用动态 key：`props.useChatNode(lastKey, …)` |
| 工具行的 step | `stepOfNode(node)`：`location.kind === 'step'` → `data.root.step`（start 阶段）→ `undefined`（`ToolCallTree.tsx:111` 的 `node`） |
| 思考行的 step | `node.data.step`（`AssistantChatData.step`） |
| 思考完成信号 | `AssistantChatData.status: 'running' \| 'settled' \| 'interrupted'` |
| 工具完成信号 | `ToolCallTree.tsx:11`：`'kind' in block` 即 `result` 阶段 |

### 为什么不需要行身份（推翻 §3 的旧结论）

判据是**节点级**的：思考行属于 `assistant-step`、工具行属于 `tool-call`，
两者都从自己的 `step` / `anchorSeq` 出发，与「本组最新成员」的对应坐标比较。

`ToolRow` 不暴露 callId 这件事**不再是障碍**——它不需要知道「我是第几行」，
只需要知道「我所属的节点是不是最新/最新一批」。

### 四个真实边界（查出来的）

1. **历史组的 `members` 可能不完整**（分页加载时）。但历史组 `group.auto === false`，
   统一判据里已含 `groupAuto`，该场景被天然挡住。
2. **同一节点可能在 `members` 里出现两次**（`NodeReference.groupPart` 区分
   reasoning / response 两半）。同一节点的 `step` 相同，`isLatest` 不受影响。
3. **取不到 `step` 时保守展开**：`stepOfNode` 对不适用/未知的节点返回
   `undefined`（**不是 `0`**）；`isLatestStep` 把 `step === undefined` 与
   `latestStep === undefined` 都视为「最新」（fail-open，保持展开）。早期文档
   所称的 `locationStep = 0` 兜底已不存在。
4. **自动收起会连带卸载行内浮层**（如图片灯箱）：`ToolRow` 收起时不渲染 children，
   `MessageImage` 的 `useState` 随之销毁。**记录为已知限制**，见 `CHANGELOG.md`。

### 一个真实语义边界（不是缺陷）

若**同一个 `assistant-step` 节点里出现多段思考**（`reasoning → text → reasoning`，
`assistant.ts` 的 `blocks` 数组按 `chunk.index` 存放，类型上不禁止），它们共享
**节点级**的 `anchorSeq`（`assistant.ts:266`），因此「下一条操作出现时」判据
**无法把这几段区分开**——同进同退。

这不是需要修的 bug：它们本来就在同一个节点里，节点级判据区分不了它们。
为「看起来更合理」再加约束，只会让判据与真实结构脱节。

### 配置形态（开关与时机**解耦**）

开关管「要不要自动展开」，时机管「什么时候收起」——两个独立维度，各自占字段与 UI 行。
**现有三个开关一个都不动。**

| 字段 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `groupAutoExpand` | boolean | `true` | 已有，保留 |
| `reasoningAutoExpand` | boolean | `true` | 已有，保留 |
| `toolAutoExpand` | boolean | `true` | 已有（P7），保留 |
| `reasoningCollapseTiming` | `CollapseTiming`（四个取值） | `'next-node'` | **新增** |
| `toolCollapseTiming` | `CollapseTiming`（同一个类型） | `'next-node'` | **新增** |

两个字段**共用同一个类型与同一个取值列表**（`COLLAPSE_TIMINGS`），Host schema 里
两者都是 `z.union([...COLLAPSE_TIMINGS])`。

设置卡片从 3 行变成 **5 行**（P8 当期的规模；P9 后为 9 行，2026-11-18 起为
12 行，见 §1.2.2），按「操作组 / 思考 / 工具」**三组**排列——
同一对象的开关与时机**相邻**，读起来就是「这一层开不开、什么时候收」的连续两行：

| 行 | 控件 | 内容 |
|---|---|---|
| 1 | Switch | 自动展开操作组 |
| 2 | Switch | 自动展开思考过程 |
| 3 | **下拉** | 思考收起时机 |
| 4 | Switch | 自动展开工具结果 |
| 5 | **下拉** | 工具收起时机 |

两个下拉的选项**完全相同**（同一个 `timingOptions`），都是**四选一**，
**不含「关闭」**——关闭是 Switch 的职责，不该混进时机里。

**门控链（在现有基础上多一层）**

| 行 | 被谁锁 |
|---|---|
| 1 自动展开操作组 | 永不锁 |
| 2 自动展开思考过程 | `!groupAutoExpand` |
| 3 思考收起时机 | `!groupAutoExpand \|\| !reasoningAutoExpand` |
| 4 自动展开工具结果 | `!groupAutoExpand` |
| 5 工具收起时机 | `!groupAutoExpand \|\| !toolAutoExpand` |

即「开关没开，挑时机没有意义」——与现有「操作组没开，思考/工具行变灰」是同一套先例。

> B1 的「只有一次」很关键：group 的 `closed` 一旦置真就**永久**保持
> （`ProcessGroup.refresh` 对 closed 组强制清空 summary）。
> 所以「大段完成后收起」这类需求，实际上**与 B2 的现有行为重合**——见 §6.3。
> （2026-11-18 起 B1 已可配置，见 §1.2.2；本段记录的是当时的限制，group `closed`
> 仍是一次性信号，只是插件可以在它之后继续等整轮结束或干脆不收。）

#### 1.2.2 操作组三维收起（2026-11-18，✅ 已实施）

旧 B1 只有「组结束即收」一种行为。本轮把它拆成**三个正交维度**：时机、条件、
实际收组时对手动行的处理。三者各自持久化，共享纯判据 `decideGroupCollapse()`。

| 维度 | 字段 | 取值 | 默认 |
|---|---|---|---|
| 收起时机 | `groupCollapseTiming` | `group` / `turn` / `never` | `group`（每个操作组结束时） |
| 收起条件 | `groupCollapseCondition` | `always` / `no-manual-rows` | `always`（总是允许） |
| 手动行处理 | `groupManualRowPolicy` | `collapse` / `preserve` | `collapse`（一并收起） |

**判据**（每个组独立计算，`shared/group-collapse.ts`）：

```
due             = timing === 'group' ? groupClosed
                : timing === 'turn'  ? turnClosed
                : false                       // 'never'
conditionAllows = condition === 'always' || manualOpenCount === 0
shouldCollapse  = groupAutoExpand && due && conditionAllows
resetRows       = shouldCollapse && manualRowPolicy === 'collapse'

bodyWindowOpen  = closed !== true || presentation?.turnClosed === false
controllerAutoOpen = groupAutoExpand && bodyWindowOpen && !shouldCollapse
```

`bodyWindowOpen` 只约束控制器自动状态，不改共享 `shouldCollapse` 纯判据。当前轮
`turnClosed === false` 的已关闭组仍可展开；历史 `closed + turnClosed` 以及 presentation
未知且组已关闭时，`never` 不得自动展开。

`manualOpenCount` 只统计 **`open === true && following === false`** 的行：自动展开的
行（`following`）与用户手动收起的行都不计入。

| 时机 | 条件 | 手动行处理 | 组结束时的行为 | 之后手动重开组 |
|---|---|---|---|---|
| `group` | `always` | `collapse` | 组与全部行收起 | 行全部收起 |
| `group` | `always` | `preserve` | 组收起，手动行 override 保留 | 手动行仍展开 |
| `group` | `no-manual-rows` | 锁定 | 有手动行则组保持；没有则收起 | 无需重开 |
| `turn` | 任一（`no-manual-rows` 下策略锁定） | 任一 | 各组在自己的组结束后仍展开，`turnClosed` 时统一按条件与策略处理 | 同上 |
| `never` | 锁定 | 锁定 | 当前轮组 body 不收；历史组不自动展开 | — |

**逐级门控**（`settings-card-state.ts`，与设计文档 §7.2 一致）：

| 上层 | 被锁的下层 |
|---|---|
| `groupAutoExpand === false` | 时机、条件、手动行处理三行全锁（`workGroup`） |
| `groupCollapseTiming === 'never'` | 条件、手动行处理锁（`never`）——没有收起事件 |
| `groupCollapseCondition === 'no-manual-rows'` | 手动行处理锁（`no-manual-rows`）——真收起时必无手动行 |

锁定只禁止输入、**不清空已保存值**；描述文案必须点名「为什么这一项没有意义」，
且 `never` 的说明与位置无关（同一段文字被条件与策略两行共用）。

**手动意图层**（`auto-disclosure.ts`）：`autoOpen` 翻转**不再清除**手动 override，
只有 `resetVersion` 变化（`shouldCollapse` 的真实收起事件）才清除。组级 reset 与
行级 reset 各有一个代次，渲染期派生态收敛，同一事件只递增一次。

| 层 | 决定什么 | 信号 |
|---|---|---|
| 行内自动窗口 | 自动行此刻是否应展开 | `groupAutoExpand && group.data.closed !== true`（**未变**） |
| 组 body 编排 | 组 body 何时收、条件、手动行处理 | 当前轮窗口 `bodyWindowOpen` + 三维判据 `shouldCollapse` |
| 手动意图 | 用户是否已接管 | `override`（跨自动翻转保留，仅 reset 清除） |

**官方焦点保护边界**：上游 `useSearchableHidden` 在隐藏子树前，若焦点仍在子树内
会调用 `reveal()` 撤回隐藏（官方有测试保证，本插件不改）。插件因此在
`shouldCollapse && grouped && !open && followsAuto` 时先把焦点交给组标题按钮
（`focus({ preventScroll: true })`），布局副作用先于官方隐藏副作用，`followsAuto` 进入依赖
数组。真正自动 reset 清除 override 后该值为 `true`；官方 `outerHidden` 与手动
`setOpen/toggle` 关闭为 `false`，不得抢先屏蔽官方 `reveal()`。约束：

| 场景 | 是否交接焦点 |
|---|---|
| 插件自动收起、焦点在组 body 内 | **是** |
| 插件自动收起、焦点在组外 | 否 |
| 条件不允许收起（仍有手动行） | 否，组保持展开 |
| 用户手动折叠、`beforematch`、官方整轮折叠 | 不变（与未安装插件一致） |

**证据**：`tests/group-collapse.spec.mjs`（纯判据）、`tests/group-collapse-settings.spec.mjs`
（两端字段与默认值）、`tests/settings-card-state.spec.mjs`（门控矩阵）、
`tests/use-group-collapse.spec.mjs` + `tests/group-collapse-flow.spec.mjs`（控制器与
真实 hook 序列）、`tests/focus-on-collapse.spec.mjs`（焦点回归）、
`tests/contract-consistency.spec.mjs`（字段/枚举/文案契约）。

### 1.3 C 组：高度与滚动

| # | 能力 | 作用对象 | 官方现状 | 插件现状 | 状态 |
|---|---|---|---|---|---|
| C1 | 操作组 400px 上限 | group body | 官方公式 `grouped && (!deferCompletedTurns \|\| open)` | **已还原为官方** | ✅ |
| C2 | 完整展示当前轮（去掉上限） | 当前 group body | 无此概念 | 「不限制高度」= 无上限；百分比自定义高度 | ✅ 已实施 |
| C3 | 历史轮次最大高度 | 历史 group body | 官方公式 | 仅「全部应用」档写；其余档回到官方公式 | ✅ 2026-11-18 |
| C4 | 思考块最大高度 | reasoning body | **无上限**（官方设计） | — | ❌ `SETTINGS-EXTENSION.md` §7 |
| C5 | 内层滚动搬到外层 | group body | 内层 400px 内部滚动 | — | ❌ 见 §7 |
| C6 | 内容增长时外层平滑 | 外层视口 | `followTail()` 默认 **`instant`** 硬写 | — | ❌ `MOTION-PLAN.md` §6.3 |

#### 1.3.1 自定义高度与应用范围三档（2026-11-18，✅ 已实施）

高度值只有两态（有上限百分比 / 无上限），「写给哪些组」由 `groupHeightMode` 决定：

| 值 | 中文 | 语义 |
|---|---|---|
| `off`（默认） | 关闭自定义高度 | 当前组与历史组都用官方公式，不写内联样式 |
| `auto-expand` | 仅自动展开 | 仅 `groupAutoExpand && isCurrent && capped` 时写 |
| `all` | 全部应用 | 当前组与历史组都写，**不受** `groupAutoExpand` 限制 |

判据（`src/client/group-height.ts`，按顺序命中，先命中先返回）：

```
mode === 'off'                                             → null
!capped                                                    → null   // detailed 平铺不干预
mode === 'auto-expand' && (!groupAutoExpand || !isCurrent)  → null
unlimited                                                   → { maxHeight: 'none', overflowY: 'visible' }
percent === 100                                             → null   // 与官方逐像素相同
其他                                                        → min(percent*4px, percent*0.5vh)
```

**历史组独立生效**：`all` 不看 `groupAutoExpand`，因此「总开关关闭 + 历史组手动展开」
时自定义高度仍然应用；`off` 与 `auto-expand` 在任何组合下都不碰历史组。

**旧设置迁移**（`groupHeightHistory` 只作只读来源。新旧两个字段都不设 schema 默认值——
缺省返回 `undefined`，才能保留显式旧值并区分完全缺失）：

| 旧配置 | `groupHeightMode` 结果 |
|---|---|
| 新字段存在 | 用新值（优先于旧布尔） |
| `groupHeightHistory: true` | `all` |
| `groupHeightHistory: false` | `auto-expand`（保留显式旧选择） |
| 两个字段都缺失 | `off`（2026-11-21 起的新默认值） |

迁移只发生在读取层；旧字段保留在配置里、不做删除或破坏性格式转换，设置页不再渲染它。

**设置页门控与标题灰化**（`settings-card-state.ts` + `settings-card.tsx`）：

高度段排列为 **应用范围 → 展开高度（%）→ 不限制高度**；范围始终可用，放在最前。

| 当前状态 | 展开高度（%） | 不限制高度 | 应用范围下拉 |
|---|---|---|---|
| `off` | 锁（`mode`） | 锁 | 可操作 |
| `auto-expand` + 总开关关 | 锁（`mode`） | 锁 | 可操作 |
| `auto-expand` + 总开关开 | 可操作 | 可操作 | 可操作 |
| `all`（总开关任意） | 可操作 | 可操作 | 可操作 |
| `unlimited = true` | 锁（`unlimited`，**优先于** `mode`） | 可操作 | 可操作 |

- 锁定只禁止输入、**不清空已保存值**；范围下拉**永不锁**——它决定高度值是否还有意义，
  也是用户把高度值救回来的入口；
- 范围锁的文案分两种场景：用户自己关掉范围（`mode-off`）与范围依赖的总开关关了
  （`mode-auto-expand`），不能共用一句「不生效」；
- 总开关关闭时，**思考/工具四个自动展开控件变灰；只有整组失效的思考标题灰化**
  （`Section.gated` 只给 `<h3>` 追加 class，不改 section DOM 结构；CSS 必须用
  `.heading.gated` 提高 specificity，否则后面的 `.heading` 默认色会覆盖 `.gated`）。
  工具标题保持原色，因为「隐藏查看按钮」独立可用；高度标题也不灰化，因为范围下拉始终有意义。

**证据**：`tests/group-height.spec.mjs`（纯判据与三档）、
`tests/group-height-mode-settings.spec.mjs`（真实 Host schema 缺省与 Client 旧值迁移）、
`tests/settings-card-state.spec.mjs`（门控矩阵、排列顺序与标题灰化的源码契约）、
`tests/contract-consistency.spec.mjs`（字段/枚举/文案契约）。

### 1.4 D 组：动画

| # | 能力 | 官方机制 | 插件现状 | 状态 |
|---|---|---|---|---|
| D1 | 折叠动画（运行中窗口内） | `flow-motion.ts` | 用户设 `collapseTiming: next-input` 即可 | ✅ 靠设置 |
| D2 | 折叠动画**脱离**运行中窗口 | 无（三重闸门） | — | 🔍 低难度但**有风险**，`MOTION-PLAN.md` §6.5 |
| D3 | 展开动画（group body） | **官方写死无动画**（`grow=false`） | — | 🔍 必须自建 |
| D4 | 展开/收起动画（思考块） | 无（`DisclosureRow` 不在 `useFlowHidden` 链上） | — | 🔍 必须自建 |
| D5 | **独立实现整套动画** | 替换官方引擎 | — | 🔶 本轮新想法，见 §8 |

### 1.5 E 组：一致性与边界（不可回退的承诺）

| # | 约束 | 现状 |
|---|---|---|
| E1 | **历史轮次默认完全不受影响** | ✅ 核心承诺未破坏；唯一例外是用户显式把自定义高度范围设为「全部应用」（2026-11-18：历史组只应用高度，展开/收起仍完全不动） |
| E2 | 手动覆盖优先（「先发生者」） | ✅ `useAutoDisclosure`：`override` **跨 `autoOpen` 翻转保留**，只有一次性 `resetVersion` 变化才清除（2026-11-18 修正；旧实现会丢弃手动覆盖） |
| E3 | 搜索能命中折叠内容（`hidden="until-found"`） | ✅ 沿用官方 `searchable-hidden.ts` |
| E4 | 焦点保护 | ✅ 沿用官方；插件自动收起前先把组内焦点交给标题按钮，避免官方 `reveal()` 撤回本次收起（2026-11-18） |
| E5 | 组标题在 `grouped` 时隐藏 | ✅ 同官方 |
| E6 | 空 `assistant-step` 的 6px 间隙 | ✅ 插件用自己的 CSS 覆盖修掉 |

---

## 2. 接管点矩阵（本项目的技术资产）

**这一节回答「要改某个行为，该动哪里」。**

| 层 | 官方组件 | 归属包 | 插件接管手段 | 现状 |
|---|---|---|---|---|
| ① 整轮 | `TurnProcessNodeView` | `ui-chat` | 未接管（刻意） | — |
| flow | `ChatFlow` | `ui-chat` | `wrapEntry` 替 `entry.component` | ✅ `AutoFlow` |
| node seat | `ChatNodeSeat` | `ui-chat` | `wrapEntry` | ✅ `AutoNodeSeat` |
| ② group seat | `ChatGroupSeat` | `ui-chat` | `wrapEntry` | ✅ `AutoGroupSeat`（含三维收起编排、手动行登记与焦点交接） |
| ③ assistant 链 | `AssistantNodeView` → `AssistantMarkdown` → `ReasoningRow` | `ui-chat` | `wrapEntry` + 克隆 | ✅ 三个克隆 |
| ④ **工具行** | `ToolCallTree` → `ToolRow` | **`ui-tool`** | **`wrapEntry` 包裹 + 覆盖 `useDisclosure` prop** | ✅ `AutoToolCallTree`（P7/P9，**零新增克隆**） |

### 2.1 一个此前未被利用的机制：`useDisclosure` 是可注入的 slot hook

`ui-chat/src/client/apply.ts:69`：

```ts
disclosure: (_standard, { disclosureReset }) => bindDisclosure(disclosureReset),
```

- 第一个参数 `_standard` 是**官方默认实现** → 该注入点**设计上允许包装**。
- 数据来源是 `ChatNodeSeat` 构造的 `hookContext`（`ChatNodeSeat.tsx:117-119`），
  随 `renderSlot('conversation.chat.node', ...)`（`:161-163`）传给**每一个** node 渲染器。
- 因此 **思考行与所有工具行共享同一个 hook 工厂**。

### 2.2 但这个契约是「重置式」的，必须知道

`use-disclosure.ts:13`：

```ts
const expanded = expandedVersion === version   // 初始必为折叠
```

它只有两个输入：**用户点开**、**`version` 前进 → 强制回折叠**。
**没有外部 open 输入**；下游 `ReasoningRow` / `ToolRow` 是官方组件，只会按官方契约无参调用。

**推论：hook 内部拿不到「这一行是否 running」「是第几条调用」。**
任何「按行状态自动展开」的设计，都必须由**调用方的父组件**提供信息（React context 或替换 prop）。

### 2.3 未展开时正文根本不挂载

`ReasoningRow.tsx:70` 的 `content = expanded ? <...> : undefined`，工具行同理。
**任何 CSS / DOM 补丁都不可能伪造「展开」**，必须真正改写 React state。

---

## 3. 信号可得性矩阵（`autoOpen` 判据）

**这一节回答「自动展开 / 收起能靠什么信号驱动」。** 结论标注验证状态。

| 信号 | 来源 | 精度 | 验证 |
|---|---|---|---|
| 思考是否流式 | `AssistantMarkdown` 传 `running = streaming && i === last` | 精确 | ✅ 真机验收 |
| 所属 group 是否展开 | `GroupOpenContext` | 精确 | ✅ |
| group 是否已关闭 | `AutoGroupSeat` 的 `closed` | 精确 | ✅ |
| 工具是否运行中 | `ToolRowModel.state`（`preparing` / `running` / `ok` / `error` / `stopped`） | 精确 | 🔍 代码可见，未真机 |
| 「出现了下一次调用」 | group `summary.counts` 变化 | 中 | 🔍 未验证 |
| **本行是第几条调用** | **不可得**（`ToolRow` 不暴露任何身份） | — | ❌ 结构性缺失 |

> 最后一行是「只展开最新一条工具行」的**唯一硬障碍**。绕过它需要利用
> 「hook 在渲染期间按树顺序同步执行」这一 React 实现细节做计数器——
> 脆弱（并发渲染 / StrictMode 双渲染可能错位），不推荐。

---

## 4. 本轮讨论的五个议题（用户提出）

| # | 议题 | 结论 | 详见 |
|---|---|---|---|
| 1 | 独立实现展开/收起动画 | 可行，但必须同时复刻三件契约 | §8.1 |
| 2 | 把内层丝滑滚动搬到外层 | **建议不做**（与官方逐帧写入冲突） | §7 |
| 3 | 只自动展开思考、思考完收 | **部分已实现**；「收起大段」有歧义 | §6.1 |
| 4 | 工具结果自动展开，下一次调用/大段完成时收 | **重新可行**（推翻 P4 的悲观结论） | §5 |
| 5 | 思考收起时机（完成 / 下一次调用 / 大段完成） | 前两者已实现，第三者缺失 | §6.2 |

---

## 5. 关键修订：工具行自动展开**重新可行**（对 P4 的修正）✅ 已实施

`P4-ROLLBACK.md` 得出的结论是：

> P5 之后若再考虑工具行自动展开，必须①克隆约 2644 行依赖树，或②找到官方组件复用途径（当前不存在），
> 或③接受只对已注册 toolview 生效（不可接受）。

**本轮探查证明①②③都不是唯一选项**，原因是 P4 的做法与现在可行的做法是**两回事**：

| | P4 的做法（已回滚） | 现在可行的做法 |
|---|---|---|
| 手段 | **替换** `tool-call` 的渲染器为极简实现 | **包裹**官方 `ToolCallTree`，只覆盖它的 `useDisclosure` prop |
| 后果 | 官方 toolview 分派 + `GenericToolCard` fallback **全部丢失** → `pwsh` 退化为纯文本 | 官方 toolview 分派 + fallback **原样保留** |
| 规模 | 514 行 + 需再克隆 2644 行 | 一个包裹组件 + 一个 hook 工厂 |

技术依据：

- `ui-tool/src/client/apply.ts:34-42` 注册 `ToolCallTree` 为 `conversation.chat.node` 的 `tool-call` key。
- `ToolCallTree` 的 `useDisclosure` 来自 **props**（`ToolTreeProps`，`ToolCallTree.tsx:37,111`），
  并向下透传给 `ToolCall` → toolview → `ToolRow`。
- 插件已有 `wrapEntry` 基础设施（P1 已验证），可在**不改注册、不替换组件**的前提下替换这个 prop。

**因此：**
1. §7.3 那三条约束**作废**，更新为「优先用包裹法」。
2. §7.1 / §7.2 的教训**依然有效**——而且包裹法正是对 §7.2（「接管渲染器前先枚举所有分支产出」）
   的正面回应：不替换组件，就不需要枚举分支。
3. 仍有**未验证项**：包裹后 `pwsh` 终端卡片是否完整、`SubCalls` 递归是否正常。
   **必须真机验证，不得凭代码阅读下结论**（本项目已多次在此翻车）。

### 5.1 两种目标语义，成本差一个量级

| 目标 | 判据 | 可行性 |
|---|---|---|
| **整组统一**：当前轮所有工具行一起展开，随 group 收起 | `toolAutoExpand && groupOpen && liveTurn` | ✅ 简单、稳定，**hook 不需要知道行的身份** |
| **只展开最新一条**：旧的在下一次调用时收起 | 需要「本行是第几条」 | ⚠️ 见 §3 最后一行，不推荐 |

### 5.2 叠加效应提醒

工具行展开 + `capped` 仍是官方 400px 上限 → 内容变长且**走内层滚动**。
若再叠加 C2（去掉上限）或 C5（搬外层），页面会非常长。**这四项不要一起上。**

---

## 6. 思考相关的两个议题细节

### 6.1 议题 3：「收起大段」有歧义

- **理解①：收起思考块本身。** → **当前已满足**（`running` 变假即收起）。
- **理解②：收起整个操作组（group body）。** → 思考结束就折叠大段，
  那么接下来工具执行时**大段是折叠的、工具结果不可见**，
  与本插件「让当前轮工作保持可见」的初衷自相矛盾。

**倾向①，待用户确认。**

### 6.2 议题 5：三个收起时机

| 时机 | 现状 | 说明 |
|---|---|---|
| 思考完成后 | ✅ 已实现 | `running` 变假 |
| 大段完成后 | ✅ **已实现，但名不副实** | group `closed` 在「正文出现」时就置真（`process-groups.ts:147-164`），**远早于**大段真正结束；`closed` → `groupOpen` 变假 → 思考随之收起 |
| 下一次调用时 | ❌ 未实现 | 需要 group 级信号（见 §3） |

### 6.3 一个重要的事实修正

因为 group 的 `closed` **一旦置真就永久保持**，「思考完成后」与「大段完成后」
在现有机制下**高度重合**，可区分度低。真正正交的只有第三项「下一次调用时」。
写实现前必须先确认这一点，否则会做出一个用户感知不到差别的三选项。

---

## 7. 议题 2：把内层滚动搬到外层 —— 建议不做

「内层滚动」的来源就是 `capped` 的 400px 上限（`C1`），
而它正是上一轮用户要求**还原为官方**的地方。议题 2 等于**再次偏离，且偏离面更大**
（影响所有组的布局，不只是当前轮）。

再叠加一层坏消息：外层「丝滑」是硬编码不到的。
`use-chat-scroll.ts:94-98` 的内容增长路径调用 `reading.followTail()`
**不带参数**，落到默认 `'instant'`（`use-chat-reading.ts:83`）。三条路都有坑：

| 方案 | 后果 |
|---|---|
| CSS `scroll-behavior: smooth` | 破坏官方每帧写入：每个 frame 都触发一次平滑动画 → 抖动 / 卡顿 |
| 自建 rAF 补间 | 与官方 `instant` 写入**抢同一帧的 `scrollTop`**，结果不可预测 |
| 不动 | 保持现状跳变 |

这与 `MOTION-PLAN.md` §6.3 的结论**同源**：
外层的滚动视口由 `ChatView` 拥有，状态机在 `use-chat-viewport.ts`（800 行）
与 `use-chat-reading.ts`（282 行）里，插件够不到。

**建议归入 ❌，并写入已知限制。**

---

## 8. 议题 1：独立实现展开/收起动画

### 8.1 真正的难点不是补间曲线

自建动画（`D5`）必须先同时复刻三件契约，否则是功能回退：

| 必须保留 | 官方实现 | 丢失的后果 |
|---|---|---|
| `hidden="until-found"` 语义 | `searchable-hidden.ts`（`beforematch` 触发展开） | Ctrl+F 能命中折叠内容但**不会**展开 |
| 逐帧滚动补偿 | `InputFoldDriver`（`use-chat-viewport.ts:328`） | 动画期间下方内容连续漂移 |
| 焦点保护 | 官方 | 展开/收起时焦点丢失 |

### 8.2 接管手段

`groupAction` / `groupHeaderAction` 由 `CHAT_FLOW_INJECT` 注入
（`ui-chat/src/client/apply.ts:52-61`）。**插件克隆的 `AutoGroupSeat` 只是接收
`useGroupAction` 作为 prop，无法在内部替换**——要换只能改写上游 inject。

这意味着 `D5` 与 `A3`（工具行）**共用同一个接管体系**（同一套 `hookContext` 注入）。
若两者都做，应合并为**一个 inject 补丁层**，而不是继续增加克隆。
但那是未公开 API（与 `wrap.ts` 同级），**必须真机验证后再动**。

### 8.3 收益

解决 `MOTION-PLAN.md` §6.2 的「手动展开 / 收起跳变」——即官方 `grow=false`
导致的**展开无动画**（官方设计，不是 bug）。

---

## 9. 待决策（**已全部决出**，2026-10-23）

| # | 问题 | 结论 |
|---|---|---|
| Q1 | 议题 3 的「收起大段」指什么 | **工具行跟随操作组**（不是大对话轮次）；思考收起时机解耦是未来项 |
| Q2 | 议题 4 的目标语义 | **A 整组统一**（`ToolRow` 不暴露行身份，B 不做） |
| Q3 | 议题 1、2 是否值得再次偏离官方 | 议题 2（搬外层）**否决**；议题 1（自建动画）保留为 D5 候选 |

---

## 10. 实施优先级（2026-10-23 用户指定）

用户指定：**第一需求 = 工具自动展开**。其余由 Lead 排序，理由如下。

| 序 | 项 | 对应格 | 排序理由 |
|---|---|---|---|
| ~~1~~ ✅ | ~~工具自动展开~~ **已完成** | A3 | 用户指定。已按「包裹而非替换」实施，**零新增克隆** |
| 2 | 思考收起时机可配置 | B3 | 与 1 共用同一套 `hookContext` 注入体系，紧接其后成本最低 |
| 3 | 工具收起时机 | B4 | 是 1 的一部分（语义 A 已内含「随 group 收起」）；仅在细化时才独立 |
| 4 | 自建动画 | D5（含 D3 / D4） | 要动官方动画引擎，需先验证 `MOTION-PLAN.md` §6.5；风险与验证成本最高 |
| 5 | 操作组时机细化 | A1 / B1 | A1 已实现；只剩「时机可配置」，价值低于上面四项 |
| ~~6~~ ✅ | ~~完整展示当前轮 / 历史最大高度~~ **已完成** | C2 / C3 | 已实施为百分比/无上限两态 + 三档应用范围（2026-11-18），`capped` 仍消费官方判据 |
| — | 内容增长平滑 / 搬外层 | C5 / C6 | ❌ 已否决 |
| — | 只展开最新一条 | A3 细化 | ❌ 不推荐（`P7-PLAN.md` §7） |
| — | 按工具细分 | A4 | ⏸️ 用户已预埋为未来功能 |

**依赖关系**：2、3 依赖 1 建立起的注入体系与 context 扩展；4 与 1 共用注入体系，
但**不依赖** 1 完成（可并行设计，实施建议排在 1 之后）。

**第一项的落点**：[P7-PLAN.md](P7-PLAN.md)。

---

## 11. 维护规则

- 任何新的「展开 / 收起 / 高度 / 动画」需求，**先在本表定位**，再决定动手；
  不在表内的需求，先补一行再谈实现。
- 新增接管点必须同时更新 §2 与 `scripts/upstream-manifest.mjs`。
- §3 中标 🔍 的信号，**真机验证后必须回来改状态**——本项目已多次因
  「凭代码阅读推断官方行为」而翻车（P4、`FIX-SCROLL`、`capped` 三次）。
- 与本文件冲突的旧结论（尤其 `P4-ROLLBACK.md` §7.3）以本文件为准，并在旧文件处留指引。