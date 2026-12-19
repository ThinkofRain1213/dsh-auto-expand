# 变更记录

本项目遵循[语义化版本](https://semver.org/lang/zh-CN/)，**插件版本独立于 DSH 版本**
（兼容范围只由 `package.json` 的 `engines.dsh` 表达）。历史版本号与 DSH 版本
形式上相似只是巧合，二者没有对齐关系。详见 README 的「版本策略」。

## [0.4.0] — 2026-12-20

### ✨ 自动展开覆盖补齐

- 工具视图 `skill`（加载技能）、`present`（交付文件）、`cordis_define`（注册 Cordis 插件）
  改为受控克隆：保留官方展示、阶段门控、Inspect 与 Cordis 页签，仅把内部
  `useState(false)` 换成工具行注入的 `useDisclosure`，继续服从现有「工具」开关与收起时机。
- 新增「命令结果」组：覆盖普通命令多行输出、`/team` 结果（`commandview:team`）、
  `manual-compaction` / `compaction` 的多行错误与进度状态行；默认开启，提供三档时机（无「本条完成时」），
  结构化压缩摘要仍委托官方 `CompactionItem` 侧栏导航。
- 新增「上下文与提示」组：覆盖 `context`（上下文注入/跨会话召回/工具清单）与
  `system-prompt`（系统提示词及更新）；默认**关闭**，开启后按三档时机自动收起（无「本条完成时」）。
- 新增「当前轮提示」组：覆盖 `turn-trigger`（自动化/团队/子代理等唤醒归因）与
  `model-retry`（重试倒计时与失败原因）；只有一个自动展开开关，无时机下拉；
  仅当前活跃轮自动展开，历史轮保持官方折叠。
- 新增行复用手动 override、组级/Turn reset、手动展开行登记与 `autoOpenFor` 判据（新两组提供后三档时机）；
  组内行读取节点坐标与 `GroupOpenContext`（新增类别只在同类行内比较最新，不被
  assistant-step/tool-call 坐标误伤；缺 step 时退回同类最新判据），组外当前轮行走
  `TurnAutoOpenContext`。
- `workflow-run` 保留官方的 running/abnormal 自动展开、clean 收起行为；正文内二级折叠、
  `turnTail` 文本/列表截断、外层整轮折叠与输入区/侧栏控件未纳入。

### 🧪 验证

- 新增 9 个披露组件及对应测试并接入安装器；额外目标监听 `tool.call.toolview` /
  `conversation.chat.commandview` 等子槽的 `slots/changed` 重试与销毁恢复。
- 上游克隆清单扩充为 64 个本地文件 / 80 条来源 / 68 个去重上游文件；登记 12 个上游包，其中 11 个有克隆来源；
  `spec/upstream.json` 已重建，`check-drift` 80/80 来源通过。
- 顶层克隆按 CI 方式：`pnpm verify:full` 通过（768/768 测试、smoke、156 个 CSS 类对
  3 个真实同级插件无交集、79 个声明、TS2717 0、80/80 来源无漂移）；
  `pnpm verify:release` 与 `pnpm pack:check` 通过；真实浏览器 UI 尚未人工验收。

### DSH 0.3.0-rc.4 兼容升级

跟进 DSH `0.3.0-rc.4`（tag `dsh-v0.3.0-rc.4`，commit `22a53e17f6`）。本次切换到
DSH 0.3.0 线，仅支持 `>=0.3.0-rc.4 <0.3.1`；旧 DSH 0.2.2 线保留在插件
`0.3.2`，不提供跨线双兼容。

#### 🔧 上游与运行时

- 8 个漂移登记包与 11 个 dsh devDependencies 统一到 `0.3.0-rc.4`；
  `cordis` → `4.2.1`，`schemastery` → `3.20.1`，`react`/`react-dom` →
  `19.3.1`，TypeScript 类型升级到 `@types/react ~19.3.2`。
- `engines.node` 对齐 `^24.22.3 || >=26.13.1`。
- `ui-slots`、`ui-primitives` 改为 DSH 的 `immediately` 动态客户端包：
  源码、类型增强与 Node 测试改用 `<包名>/client` 入口，并同步构建平台清单、
  打包 smoke 显式导出桩与 `check-pack` 门禁。
- 移除平台清单中已不存在的 `@deepseek-ai/dsh-client-runtime/client` 死条目。
- 上游清单的 `ui-slots` / `ui-primitives` 源码根更新到 `src/client`；
  升级时记录重建为 33 个本地文件 / 44 条来源 / 8 个包，随后行级覆盖补齐扩充到
  最终的 64 个本地文件 / 80 条来源 / 68 个去重上游文件 / 12 个登记包，commit `22a53e17f6`。

#### 🔧 行为与兼容

- 跟进 rc.4 Chat 节点契约：`ChatNodeHookContext` 补 `usePresentation`，
  `ChatNodeOwnerProps` 透传 `inspectRequest` 与 `stepRunsGrouped`，删除
  `PresentationInjected` 依赖；`inspectRequest` 驱动的 Retry Inspect 保持官方行为。
- 同步运行中思考标题与图标（`IconAgentsOutlineRegular` / `thinkingTitle`），
  `AssistantMarkdown` 的 reason 类与表格/reasoning 规则，组内间距选择器，
  pending 气泡 action 回调与相关 CSS。
- 工具 program/code 行的 `usePresentation(programCallsOpen)` 与原位
  `useDisclosure` 调用由官方组件自身处理；保留插件的自动展开、手动行登记、
  外层 Turn reset 与 `inspectCall` 隐藏范围，并补程序行回归覆盖。
- 完整迁移 client 样式到 rc.4 的模块元数据：bundle 注册携带
  `meta: () => ({ stylesheets })`，CSS 不再由 factory 创建 `<style>`；构建产物
  断言、smoke 与 CSS 隔离门禁都按新协议校验。

#### 🧪 DSH 升级阶段验证（最终结果见上方验证节）

- 全量测试 709 项全部通过（顶层克隆按 CI 方式运行）；smoke 校验 `meta.stylesheets`、
  真实包裹、回退边界与传输失败对账；类型消费 53 个 `.d.ts`、TS2717 0；
  CSS 隔离用真实已构建同级插件对照通过；受控 drift 44/44 来源通过。
- `pnpm verify`、`pnpm verify:release`、`pnpm pack:check` 通过；二次构建
  `lib/` 无差异、无未跟踪产物。

## [0.3.2] — 2026-11-12

跟进 DSH `0.2.2-rc.2`。

### 上游变更面

rc.1 → rc.2 共 1568 个提交，但我们引用的 30 个上游文件里**只有 5 个**变了；
逐项核对后只有 2 处需要跟进。

### 🔧 跟进

- **`AutoGroupSeat`（编译修复）**：rc.2 给 `ProcessActivity` 新增了 `'context'`
  类别（Context 注入分组），并新增 `RunningProcessActivity`（`Exclude<…, 'context'>`）。
  补上 `context` 的图标项，并把 `LiveProcessTitle.activity` 收窄为
  `RunningProcessActivity | 'thinking'`。不跟进会在 rc.2 类型下编译失败。
- **`AutoAssistantMarkdown.module.css`（视觉）**：同步 rc.2 的块间距规则 ——
  `.body` 的间距改为 `--dsh-assistant-block-gap`，reasoning 分组降到 4px；
  `.body > :empty:not([class])` 也参与负边距。后一条与上一版新增的
  「signature-only 思考块整行不渲染」直接配合，否则会留下 16px 空隙。

### ✅ 核对后无需跟进

- `ChatView.module.css`：改的是 `.scroll` / `.older` / `.historyHidden`，
  我们的部分克隆不含这些规则
- `MessageItem.module.css`：改的是 compaction / file card 的颜色 fallback，
  本插件不涉及
- `flow-motion.ts`：新增 `FlowMotion.active()`，本插件只摘了 `hiddenOrCollapsing`

### 🔧 依赖与基线

- `devDependencies` 十个 `@deepseek-ai/dsh-*` 包 → `0.2.2-rc.2`
- `engines.dsh` 保持 `>=0.2.2-rc.1 <0.2.3`（该范围已覆盖 rc.2，无需收窄）
- 漂移基线 → `ddac96760b`（tag `dsh-v0.2.2-rc.2`）

### 🧪 验证

225 项测试通过；`pnpm verify` 全绿；漂移检测 31 个来源无差异。

## [0.3.1] — 2026-11-10

修复：**与 `dsh-project-groups` 交替启停后，自动展开偶发失效**（需重启 DSH 才恢复）。

### 🐞 根因：包裹的「所有权」是隐式的

本插件靠改写 slot 的 `entry.component` 接管渲染。原来的实现只有两样东西：

- 一个模块级 `WeakSet`：记录「这个组件被我们包过」，但**不记录归哪个实例所有**；
- 一个 `done` 集合：一旦某个目标包裹成功就永久跳过。

这两种「只增不减」的记账方式在插件被重新应用时会失效：

1. **新实例先跑、旧实例后销毁**。异步销毁的顺序没有保证。新实例看到
   `entry.component` 已经是本插件的包裹 → 直接返回 NOOP（不接管）；
   随后旧实例的还原把它写回官方组件 → **再也没有人重新包裹**。
   表现就是自动展开失效，且 `slots/changed` 不会再来，直到重启。
2. **槽位条目被重建**。条目对象换成新的、组件回到官方实现后，
   `done` 仍说「已完成」→ `slots/changed` 被跳过 → 同样静默失效。

`dsh-project-groups` 的 `cordis.patch.yml` 会 `disabled: true` 官方
`ui-workspace` 并接管侧栏；它的启停会改变 profile patch 列表并触发插件图
重新组合，正是上面两种时序的触发源。

### 🔧 修复

- `wrap.ts`：`WeakSet` 改为 `WeakMap<包裹组件, 原始组件>`，并新增
  **每条 entry 的所有权令牌**。新实例遇到既有包裹时**接管所有权**而不是放弃；
  旧实例的还原在令牌不匹配时**直接跳过**，不再撤掉别人的包裹。
- `install-wrappers.ts`：`done` 集合改为「entry 对象身份 + 组件身份」校验。
  条目被重建或组件被换掉时，自动重新包裹。
- 包裹安装逻辑拆到 `src/client/install-wrappers.ts`，与 React 实现分离，
  可被 `node --test` 直接覆盖。

### 🧪 测试

新增 `tests/wrap-resilience.spec.mjs`（2 项），分别复现上述两种时序：

- 「新实例接管既有包裹：旧实例的还原不得撤掉它」
- 「条目被重建后，slots/changed 能重新包裹」

修复前两项均失败，修复后通过。既有 `wrap.spec.mjs` 的幂等断言同步更新为
新契约（不叠加包裹，但接管所有权）。

另新增 `tests/wrap-stress.spec.mjs`：固定种子的随机状态机压测（500 轮 × 40 步），
在「应用 / 销毁 / 条目重建 / slots/changed」的随机交错下检查**无包裹泄漏**。
它抓出过一次夹具问题（假 ctx 的监听器清理没生效），修正后 0 泄漏。
全套 **225 项**通过。

## [0.3.0] — 2026-11-10

重同步到 DSH `0.2.2-rc.1`。**这是破坏性升级：不再支持 0.2.1 线。**

### ⚠️ 不再支持 0.2.1

`engines.dsh` 改为 `>=0.2.2-rc.1 <0.2.3`。原因是**克隆层本身就是按 0.2.2-rc.1 的
组件结构对齐的**：`foldedReplies`、`resolveFilePath`、`hasNonReplyProcess`、
`data-chat-steering-batch` 等在 0.2.1 中都不存在，跑不起来，因此不再声明支持。
（semver 层面其实可以用 OR 区间同时列出两条线，但代码不支持就是虚假声明，
所以不做。真要兼顾只能维护两份克隆。）

### ✨ 跟进：官方的「收起后显示回复」

0.2.2 新增设置项 `foldedReplies`（默认「显示全部回复」）。此前我们的克隆用的是
旧判据，用户把它设成「全部」后，官方本应把每条回复留在折叠区外，而插件照旧
折进去 —— **用户设的开关被插件否决了**。本次补齐整条链路：

- `AutoNodeSeat`：新增 `replyRow` 判据，回复行排除在折叠区外；
  `hasContent` 改用 `hasNonReplyProcess`
- `AutoAssistantNodeView`：`reasoningHidden` 按 `foldedReplies` 走两分支
- `AutoGroupSeat`：补 `shownCap` / `closingCap`，收起动画从屏幕上的实际高度出发
- 新增 `hasAssistantReplyContent()`（内联自上游 `contract/assistant-content.ts`）

### ✨ 跟进：其余上游行为

- **思考签名剥离**：新增 `reasoning-text.ts`，剥离模型输出里的 `<signature>`
  协议块；剥完为空时整行不渲染，不再留下空白思考行
- **断线冻结**：`RunningStatus` 新增 `paused`，Client 观察不到 Session 时
  计时器停止空转
- **Turn 收尾保持**：新增 `holding`，Session 已停而 Turn 未关闭时保留状态槽位
  （隐藏），避免动作行接替时尾部抖动
- **待处理回声排序**：`AutoFlow` 的 pending 行改为 leading / opening / pending
  三段分组，转录回声与 steering 项各归其位
- **尾部槽位**（`chat-flow.module.css`）：补上与 rc.1 一致的整组规则 ——
  steering 批次首行保留 44px 尾部槽位、等待回声紧贴状态行（0 间距）、
  已完成 Turn 的动作行占据槽位时隐藏状态、以及 `running-enters-slot` 入场动画。
  这些选择器同时依赖 `.flowItem` / `.running` 两个 CSS Modules 哈希类名，
  官方样式表匹配不到我们渲染的行，**本克隆是唯一样式来源**，漏掉会让
  admission 时气泡位置跳变，或在与排队 Turn 的竞态中多渲染一条运行状态行
- **剪贴板**：`PendingIconActions` 改用官方 `useClipboardCopy`
- **文本选择源**：`textInteractionSource` 透传到 Markdown 与思考行

### 🔧 依赖与构建

- `cordis` `4.0.5` → `4.1.0`；`schemastery` `~3.18.5` → `~3.19.0`
- 六个 `@deepseek-ai/dsh-*` 包 → `0.2.2-rc.1`
- 新增 `pnpm-workspace.yaml`：rc.1 刚发布，未过 pnpm 的最小发布年龄策略，
  需要 `minimumReleaseAgeExclude` 才能安装
- `tsdown.config.ts` 的 CSS 资源内联正则现在同时接受 `./` 与 `../` 前缀：
  上游把鲸鱼图移到了 `client/assets/`，CSS 路径随之变成 `../assets/`，
  旧正则匹配不到会导致图片不内联、运行时 404
- 鲸鱼图移动到 `src/client/assets/`（与上游目录结构一致）

### 🎨 观感变化

- 操作组内行间距 `--dsh-chat-flow-gap` 从 `6px` 收紧到 `4px`（跟进上游）
- 运行指示器改为 44px 固定槽位，分隔线由 `display` 切换改为绝对定位 + 透明度

### 🧪 测试

新增三组，全套 **222 项**通过：

- `tests/folded-replies.spec.mjs`（7 项）：`hasAssistantReplyContent` 的叶子判定。
- `tests/reasoning-text.spec.mjs`（7 项）：签名剥离的全部边界（未闭合、
  流式前缀、空结果、CRLF 等）。
- `tests/folded-replies-contract.spec.mjs`（7 项）：`foldedReplies` 主链路的
  **结构契约**。

> 关于最后一组为什么是结构断言：五条主链路判据（`keepReplies` / `replyRow` /
> `processMember` / `ownsDisclosure` / `hasContent`）都长在 React 组件内部，
> 本仓库没有 DOM 渲染测试设施，而抽成纯函数属于「改现有实现」，超出重同步
> 范围。这组契约钉住上游 0.2.2-rc.1 的关键结构，作为回归护栏 —— 已用变异
> 测试验证：删掉 `processMember` 里的 `!replyRow` 守卫后，它立即变红。

### 📌 已知的验证限制

`verify-css-isolation` 在**并存 worktree** 时会报「与自己撞名」的假阳性 ——
它扫描项目同级目录寻找兄弟插件，而 worktree 与原项目同名同级。在唯一的
`dsh-auto-expand` 目录下运行该项 `ALL CHECKS PASSED`（已验证）。用 worktree
开发时请忽略该条，或临时移开另一份的 `lib/`。

## [0.2.1] — 2026-10-28

修复与 `dsh-project-groups` 的 CSS 类名撞车。**同时装了这两个插件的人必须升级。**

### 🐞 修复：分组标题上方少 12px

**症状**：安装 `dsh-project-groups` 后，本卡片的四个分组标题被往上拽了 12px
（距 `section` 顶部从 16px 变成 4px）。关掉 DPG 就恢复。

**根因**：CSS Modules 的哈希只由**传给 lightningcss 的 `filename`** 派生，而那是
`relative(process.cwd(), abs)` —— 在各自仓库根目录下求值：

```
dsh-auto-expand     → src/client/settings-card.module.css
dsh-project-groups  → src/client/settings-card.module.css   ← 同一个字符串
```

于是两边哈希相同，**10 个类名逐字符相同**（`section` `row` `rowText` `title`
`desc` `stack` `rule` `selector` `chevron` `gated`）。

注入用的 `tagId` 带包名，但那只防两张样式表互相覆盖，**不隔离选择器** ——
两张表都在页面上，DPG 的规则会匹配页面上任何带同名类的元素。

**致命的那一条**：

```css
/* 本插件：每组首子是 h3（margin 0），不需要这条 */
.section > :last-child  { margin-bottom: -12px }

/* DPG：每组首子是带 12px padding 的 .row，必须加这条 */
.section > :first-child { margin-top: -12px }   ← 落到本插件的 h3 上
```

两个插件各自的规则**都是对的**，这才是它难查的地方。最小复现逐条拆分确认：
`display:flex` 贡献 0px，`:first-child` 那条贡献 −12px。

**修法**：`filename` 改为 `` `${PACKAGE_NAME}/${identity}` ``，只影响哈希，
`identity` 仍用于 resolve 与资源内联。所有类名因此换了一次前缀（`KApx_W_` →
`nMcTHa_`），产物里无硬编码依赖。

**影响面**：只装本插件、不装 DPG 的人不受影响。

### 🔒 新增：跨插件类名隔离检查

`scripts/verify-css-isolation.mjs`，已接入 `pnpm verify` 门禁：扫描同级目录下
所有已构建插件产物的类名集合，**交集必须为空**。

两个已知坑写进了脚本注释：

- 样式常量名带 rolldown 去重后缀（`css$4`），只用 `const css = ` 匹配会让一个包
  只读到第一个样式表而**假绿**（修正后类名数 41 → 156、16 → 53）。
- 反向对照必须两边一起还原旧哈希，只还原一边测不出撞名。

### 🔧 构建与 CI

以下改动不影响运行时行为，只是让产物可复现、让 CI 能绿：

- **构建后规范化 pnpm 虚拟 store 路径**：tsdown 会把
  `node_modules/.pnpm/<虚拟目录>/...` 写进产物注释，而那个目录名由 pnpm 的
  `virtual-store-dir-max-length` 决定（Windows 默认 60、其他平台 120）。同一份
  源码因此产出不同的 `lib/client.js`，`Assert committed bundles match src`
  从仓库第一个提交起就一直失败。新增 `scripts/normalize-bundle.mjs` 在构建后
  把该路径规范化成 `node_modules/...`。
- **统一 LF**（`.gitattributes`）：`core.autocrlf=true` 会让重新 clone 把仓库里
  的 LF 全转 CRLF，而 sourcemap 内联了源码原文，行尾一混构建就不可复现。
- **断言失败时输出诊断**：`Assert committed bundles match src` 现在会打印
  `wc -c` 与 `git diff` 前 80 行。原来的失败信息只有文件名，这正是根因藏了
  11 次的原因。
- **测试可跨 Node 版本运行**：新增 `scripts/run-tests.mjs` 与
  `scripts/ts-transform.mjs`。Node 26 移除了 `--experimental-transform-types`，
  且内置 TypeScript 支持退化为仅剥离，遇到 `use-scroll-follow.ts` 的参数属性
  会直接报 `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`，导致 `pnpm test` 一条都跑不了。
  启动器按主版本选择路径：Node 22–25 继续用原生标志，Node 26+ 用基于已有
  `typescript` 依赖的加载期转换钩子。**不引入新依赖**，Node 24（CI 与 DSH 运行时）
  行为不变。测试文件改为目录自动发现，避免新增测试时漏登记。
- **`pnpm-workspace.yaml` 补说明**：那份 `minimumReleaseAgeExclude` 豁免清单
  是安装预发布版 DSH 包所必需，已注明维护方式。

## [0.2.0] — 2026-10-27

「展开高度」重新设计：**两个维度取代三个状态**，设置卡片改为四个一级分组。
另含输入框行为与间距体系的修正。

### ⚠️ 不兼容变更

| 0.1.0 | 0.2.0 |
|---|---|
| `groupHeightCustom`（开关） | **移除**，由 `groupHeightUnlimited` 取代（语义反转） |
| `groupHeightPercent`：`number \| null` | **`number`**（默认 `100`），`null` 不再是合法值 |
| 「留空 = 不设上限」 | 改为独立的 **「不限制高度」开关** |

**升级后行为变化**：0.1.0 里选择「留空 = 不设上限」的配置，会**回退到官方默认高度**
（`100%`），需要重新打开「不限制高度」开关。其余配置不受影响：

| 0.1.0 的配置 | 0.2.0 读取结果 | 用户是否感知 |
|---|---|---|
| `groupHeightCustom: false`（默认） | `percent: 100` → 官方默认 | 无感 |
| `custom: true` + `150` | `percent: 150` → 150% 生效 | 无感 |
| `custom: true` + `null`（留空 = 无限） | `percent: 100` → 官方默认 | **需要重开开关** |

旧字段会被 schema 忽略（不报错），无需手动清理。

### 设计

高度只有**两个本质不同的状态**：「有上限」和「无上限」。

「官方默认」不是第三种状态——它就是「有上限 + `100%`」，因为
`min(100*4px, 100*0.5vh)` 恰好等于官方的 `min(400px, 50vh)`，**逐像素相同**。
因此 `percent === 100` 时插件**不写任何内联样式**，让 CSS 原样生效，
默认状态与未安装插件完全一致。

这条推论把三种状态塌缩成两态，也顺带消除了 0.1.0 为 `null` 付出的全部复杂度：
schema 恢复 `.default(100)`、`read()` 恢复普通的 `??`、类型里不再有 `null`。

### 输入框

- **不再过滤字符**，照搬官方契约「控件绝不静默改写用户输入」。
  0.1.0 会把 `2.5` 过滤成 `25`（小数点被删、数字放大十倍）且毫无提示。
- **接受小数**：Host schema 从 `z.natural()` 改为 `z.number().min(0)`。
  `2.5` → `min(10px, 1.25vh)` 是合法 CSS。负数被拒绝——`min(-10px, -1.25vh)`
  是无效声明，浏览器会静默忽略整条规则。
- **非法输入给红字提示且不写入**：非数字「请填数字」、负数「请填非负数」。
  官方有「保存」闸门兜底，本卡片是立即生效、没有那个点，所以必须在提交处拦。
- 全角数字（`１５０`）被判非法——`Number()` 不认全角。这是照搬官方的代价。
- 空输入写入默认值 `100`（等价于「恢复默认」）。
- 偏离 `100` 时显示官方的「已覆盖 / 恢复默认」按钮。

### 界面

- 设置卡片改为**四个一级分组**：操作组 / 思考 / 工具 / 高度，组间有分隔线。
- 高度组三行**各自独占整行**（0.1.0 的「百分比 + 历史」两列并排已取消）。
- 值过小（`< 10%`）的**橙色警告**移到描述行右侧，与描述并列；
  真正的错误走官方 `invalid` 通道（红字 + 红框），两者互斥。

### 间距

统一为可复现的三级节奏，全部记录在通用规范里：

| 位置 | 值 |
|---|---|
| 组内行距 | **24px** |
| 组间内容到内容 | **32px**（与 DPG 同值）|
| 分隔线两侧 | **16 / 16**（线落在 32px 中间）|

实现方式：`.section { padding: 16px 0 }` 提供组边界，
`.section > :last-child { margin-bottom: -12px }` 吃掉组内最后一行自带的底部 padding，
`.heading` 与 `.rule` 均为 `margin: 0`。只有两处负值，都在规范里记录了依赖。

### 文档

- 新增跨项目通用规范 `DSH-插件设置页UI规范.md`（在项目目录，不在本仓库），
  含文本层级、六类控件、间距、门控、6 条踩坑记录、圆角 token、结构剖面画法。
- 新增 `docs/superpowers/specs/2026-10-27-tool-output-full-display.md`：
  **保留需求、暂不实现**——工具结果内容块的行数折叠（读文件 8 行 / 改文件 9 行 /
  搜索 8 行）无法在不克隆 21 个官方文件的前提下接管，等技术调研结论一并存档。

### 上游兼容

- **DSH 0.2.1-rc.3**：已核对，`pnpm drift` 0 漂移。
- **DSH 0.2.1-rc.2**：仍支持（`engines.dsh` 为 `>=0.2.1-rc.2 <0.2.2`）。

## [0.1.0] — 2026-10-26

首个功能完整的版本。插件把「当前正在运行的那一轮」的工作过程默认展开，
在那段工作结束后自动收起；**历史轮次完全保持官方行为**。

### 行为

- **操作组（process group）**：当前 Turn 内默认展开；group 关闭（中间回复或
  新工具边界）时折叠一次。保留官方 group 标题与 `min(400px, 50vh)` 高度上限。
- **思考过程**：默认展开；收起时机可配置，默认「下一批操作出现时」。
  折叠态沿用官方首行摘要预览。
- **工具结果**：当前运行的操作组内默认展开；收起时机可配置，默认「下一批操作出现时」。
  实现方式是**包裹**官方 `ToolCallTree` 并只替换它的 `useDisclosure`，
  官方 toolview 分派与 `GenericToolCard` fallback 原样保留——**没有新增任何克隆**。
  见 `spec/P7-PLAN.md` 与 `spec/P4-ROLLBACK.md` 第 9 节。
- **历史轮次**：完全不动（含「手动展开历史操作组时内层行保持折叠」）。
- **查看按钮**：官方工具行悬停时的「查看」入口可按范围隐藏——不隐藏（默认）/
  仅运行中隐藏 / 全部隐藏。「运行中」的判据与「这一行是否展开」共用同一个函数
  （`toolRowAutoOpen`），所以按钮的消失与工具行的收起时机**永远同步**；收起后
  不再控制，交回官方。置空 `inspectCall` 后，三个按钮实现、详情卡给按钮让位的
  88px 内边距、以及按钮预留的那一行高度会**一起**消失（它们共用
  `inspect !== undefined` 一个信号）。见 `spec/P9-PLAN.md`。
- **展开高度**：操作组的高度上限可按官方公式等比缩放（`100%` 与官方逐像素相同），
  也可留空表示不设上限。留空用 `null` 而非 `0` 表达，百分比曲线因此连续、
  控件里没有特殊值；`0` 只是个过小的值，由橙色提示劝阻但不阻止保存。
  历史轮次是否也应用由独立开关控制。见
  `docs/superpowers/specs/2026-10-26-group-height-design.md`。
- 所有自动展开都是**一次性**的：用户手动开合后插件不再干预。

### 上游兼容

- **DSH 0.2.1-rc.3**：已核对。rc.3 没有改动本插件克隆或包裹的任何官方组件
  （29 个上游来源内容哈希一致），`pnpm drift` 0 漂移；`pnpm verify` 195/195 通过。
- **DSH 0.2.1-rc.2**：仍支持（`engines.dsh` 为 `>=0.2.1-rc.2 <0.2.2`）。
- 升级上游后的第一件事是 `pnpm drift`；它逐文件比对克隆来源，能抓出"上游改了
  克隆却没人发现"这种静默偏离。

### 术语

| 词 | 指什么 |
|---|---|
| **本条** | 当前这一行（一段思考 / 一条工具调用） |
| **操作** | 操作组里的一个条目（一次工具调用或一次模型输出） |
| **批次** | 一次模型输出派发的全部操作 |
| **操作组** | 当前轮里连续的一段工作过程 |

「节点 / node」只用于设计文档与代码注释（需要与上游 `ChatNode` 对齐），
**不进界面文案**。

### 设置

插件详情页里九行设置，改后立即生效、跨重启保留，前五行按「操作组 / 思考 / 工具」
三组排列：

- 自动展开操作组（开关）
- 自动展开思考过程（开关）
- **思考收起时机**（下拉四选一）
- 自动展开工具结果（开关）
- **工具收起时机**（下拉四选一，与思考**完全相同**）
- **隐藏查看按钮**（下拉三选一：不隐藏 / 仅运行中隐藏 / 全部隐藏）
- 自定义展开高度（开关）
- **展开高度**（数字，官方高度的百分比；留空 = 不设上限）
- 历史轮次也应用（开关）

四个时机的顺序 = 收起由早到晚 = 展开范围由窄到宽：

| 时机 | 判据 | 范围 |
|---|---|---|
| 本条完成时 | `done` | 本条 |
| 下一条操作出现时 | `anchorSeq`（节点序号） | **永远单条** |
| **下一批操作出现时**（默认） | `step`（模型输出轮次） | 同批多条 |
| 随操作组收起 | 恒真 | 全部 |

**「下一条操作」与「下一批操作」的差别**（一次模型输出并行派发 A/B/C）：

| 场景 | 下一条操作出现时 | 下一批操作出现时 |
|---|---|---|
| A/B/C 同批并行 | 只有**最后一条**展开 | 三条**一起**展开 |
| A→B→C 分批串行 | 每批**只留最新一条** | 上一批留着，直到下一批出现 |

两个时机的**默认值都是「下一批操作出现时」**：该行保持可见，直到组内出现更新的
一批才收起——「当前正在做的那件事」始终可见，做完的部分自动让位。

**门控有两层**：操作组折叠时思考与工具都不可见，所以关掉「自动展开操作组」后
后四行全部变灰；某层开关关闭时，它自己的时机行也变灰并点名控制者。变灰的控件
保留原来的值，重新打开上层后原样恢复。

五个开关全部关掉 = 完全等于未安装本插件。

### 实现要点

- **不重新注册任何 slot**，而是原地包裹官方已注册的渲染组件
  （`conversation.chat.flow`、`conversation.chat.node#assistant-step`、
  `conversation.chat.node#tool-call`）。所有包裹失败都静默降级为官方行为，
  绝不让 DSH 崩溃。
- 克隆了 23 个官方源文件（`scripts/upstream-manifest.mjs` 是清单）。
  `pnpm drift` 可以在 DSH 升级后检查这些克隆是否已与上游偏离。
- 设置走官方 `configForms`，命名空间 `auto-expand`（= Loader entry id），
  卡片注册在 `plugins.bundle.config` 槽位，key 为包名 `dsh-auto-expand`。

### 修复记录

- **「下一条操作出现时」只有最后一条展开**（2026-10-23 真机复现并修复）：
  一批三条串行命令，只有最后一条自动展开，前两条从头到尾不展开。

  根因是**操作坐标取错了对象**：`anchorSeq` 是节点的**创建**序号，而工具节点在
  **流式阶段**（`phase === 'preparing'`）就被创建，此时 `anchorSeq` 已经定死。
  三条工具的序号在执行前就分出胜负，组内「最新 `anchorSeq`」永远是最后一条，
  其余几条永远通不过判据。

  修法：操作级判据只统计**已经走出 `preparing`** 的成员（`startedAnchorOfNode`），
  未开始的行不参与「最新」比较、也不自动展开。这样最新者会随执行推进而前移，
  得到「A 执行→A 展开，A 完成保持，B 开始→A 收起 B 展开」的逐条交替效果；
  全部完成后只留最后一条，不再整批重开。

  - `collapse-timing.ts` 新增 `toolStarted()` / `startedAnchorOfNode()`
  - `AutoGroupSeat` 改为遍历成员算两个坐标（`useChat` + 节点存储），
    `latestAnchorSeq` 更名 `latestStartedAnchorSeq`
  - `ToolRowState` 增加 `started` 信号
- **收起时机在思考与工具之间不对称**（2026-10-23 修订）：曾给思考裁掉
  「下一条操作出现时」，理由是「一个 step 只有一段思考」。该理由本身成立，但
  **不能据此改写时机集合**——思考同样有 `anchorSeq`，该时机在它身上真实成立，
  且真会产生不同效果。人为裁剪导致两套列表、两套文案、两套 Host 枚举。
  改为：思考与工具共用 `COLLAPSE_TIMINGS`（四个）、共用一段判据
  （`autoOpenFor`），差别只在信号怎么取。同时术语统一为
  「本条 / 操作 / 批次 / 操作组」，「节点」不再进 UI 文案。
- **工具行「下一批操作出现时」判据的两次修正**（P8，真机验收驱动）：
  ① 初版用 `anchorSeq`（节点序号）判断「最新」，导致**并行工具只展开最后一个**
  ——每个工具调用是独立节点、各有独立 `anchorSeq`。改用 `step`（模型输出轮次），
  并行发起的多个工具共享同一 `step`，才是「批次」的正确粒度。
  ② 改用 `step` 后仍报三种怪象（完成即收起、全部完成后反而全展开、下段思考出现时
  全收起）——根因是上游 `ToolResultNode` **不继承 `ToolCallHead`，没有 `step` 字段**，
  工具一完成 `step` 就丢失。改用 `useRef` 在插件侧把 step 固定下来。
  见 `spec/P8-PLAN.md` §2.3 / §2.3.1。
- **已完成 group 手动展开被强制滚到底部**：滚动定位的 effect 用 `open` 翻转
  作判据，无法区分自动展开与手动展开。改用纯业务状态判定。
  详见 `spec/FIX-SCROLL.md` 第 1~7 节。
- **body 自动滚动偶发失效（大段思考触发）**：**三次修复才根治**。
  ① 第一次（P2）的定位补丁因 `useRef(autoOpen)` 初值问题**从未执行过**；
  ② 第二次堵住了 `resize` 分支的误判 —— `.body` 的滚动锚定会让内容变高时自动
  移动 `scrollTop`，被 `ScrollFollow` 误判为「读者上滚」并永久关掉跟随；
  ③ 但锚定位移**同样会产生原生 `scroll` 事件**，那条入口仍是默认判据，
  因此偶发失效依旧存在。第三次改为给 `.body` 加 `overflow-anchor: none`
  （对齐上游 `ChatView.module.css:36-39` 对**外层**容器的处理），从源头消除
  锚定位移，两条入口一次解决。
  详见 `spec/FIX-SCROLL.md` 第 8~18 节。
- **设置写入的三个分支漏洞**：没有写入通道时先改本地状态（开关看起来切换了、
  Host 从未收到写入）；RPC 抛错时既没回滚也没 catch。见 `spec/P6-REPORT.md` 第 5 节。
- **空的 assistant-step 多 6px 间距**：官方 `ChatView.module.css` 的兄弟间距规则
  以官方类名判空，对插件渲染的行恒判为"非空"。见 `spec/P6-REPORT.md` 8.4。
- **两处克隆偏差**：`webSearch` 图标多了 `size={14}`；`pending-bubbles` 多出一条
  上游不存在的 `padding-right: 4px`。见 `spec/P6-REPORT.md` 8.3。

> **不修的官方问题**：`collapseTiming` 设为 `next-input` 时，官方
> `ChatGroupSeat.tsx:182` 的 `capped` 公式会随 `open` 翻转，使 body 在动画测量前
> 被摊成完整高度，表现为折叠时跳变 + 过度上拉 + 底部空白。曾在本插件侧修过一版，
> **已按要求还原**：这是官方的 bug，在插件层长期偏离官方渲染代码会抬高升级成本
> （`pnpm drift` 的 `verbatim` 条目会变成"有未声明改动"）。推演见
> `spec/MOTION-PLAN.md` 第 2.2 节。

### 建议设置

**把「设置 → 通用 → 工作步骤收起时机」改成「下次有新消息时」**，否则大段的
展开/折叠是瞬时跳变（官方默认值就是如此，与本插件无关）。

改完之后在**一轮运行中**：大段折叠有平滑动画，外层对话滚动也跟着平滑。

**已知限制（官方机制的天花板，非本插件引入）**：

| 场景 | 表现 | 原因 |
|---|---|---|
| 查看历史轮次时折叠/展开 | 瞬时跳变 | `data-chat-motion` 作用域只在运行中或刚结束 800ms 内 |
| 手动展开大段 | 瞬时跳变 | 官方 `useFlowHidden` 写死 `grow = false`，展开动画只给 header |
| 思考块折叠/展开 | 瞬时跳变 | `DisclosureRow` 的 `{open && children}` 不在官方动画体系内 |
| 模型生成新内容时 | 视口瞬间跳 | 官方走 `followTail()` 默认 `instant`，滚动状态机在 `ChatView` 里，插件够不到 |
| `next-input` 下折叠 | 跳变 + 上拉 + 底部空白 | 官方 `capped` 翻转 bug，插件不修（见上） |

完整分析与可行方案见 `spec/MOTION-PLAN.md` 第 6 节。

### 有意与官方不一致的地方

| 行为 | 官方 | 本插件 | 理由 |
|---|---|---|---|
| 手动展开的**已结算**思考行，整轮折叠再展开后 | 回到折叠 | 保持展开 | `useAutoDisclosure` 的语义是"用户覆盖持续到自动状态改变"；见 `ARCHITECTURE.md` 5.5 |
| 当前轮次的 group body / 思考块 / 工具结果 | 恒折叠 | 自动展开 | 这就是插件本身 |
### 已知限制

这一节记录的是**接受的行为后果**，不是待修的缺陷。前三条都能在官方实现里找到
同样的依据，插件只是把「用户主动触发」换成了「自动触发」。

- **只在 DSH `0.2.1` 上验证**（`engines.dsh` 限定 `>=0.2.1-rc.2 <0.2.2`）。
- **深度依赖上游内部渲染结构。** 插件整份克隆了 `dsh-client-ui-chat` 的若干组件，
  上游改动会让克隆静默偏离。这不是"可能发生"，而是一定会发生——所以配了
  `pnpm drift` 逐文件比对哈希来**发现**它，`spec/upstream.json` 记录基准。
  升级上游后第一件事就是跑它。
- **自动收起会连带卸载行内的浮层。** 例：`read_image` 的缩略图展开后点开大图，
  若此时该行被自动收起，大图会跟着消失——因为 `ToolRow` 收起时不渲染 children，
  `MessageImage` 的灯箱状态（`useState`）随组件卸载一起销毁
  （`ui-attachment/src/MessageImage.tsx:82`）。**官方手动收起时行为完全相同**，
  插件没有改变这条语义，只是触发者从「用户」变成了「时机」。
  要消除它需要跨包读取 `ui-attachment` 的内部状态并接管其生命周期，
  代价与收益不匹配，**接受为已知限制**。
- **CSS Modules 哈希造成分支差异——已定位且已修，不是悬置风险。**
  插件行带的是插件自己的哈希类名，因此官方 CSS 里以官方类名判断的规则会对插件行
  走另一个分支。这类差异是结构性的、可穷举的：目前发现的唯一实例是
  「空 assistant-step 多出 6px」（官方 `ChatView.module.css:68-73` 把插件行恒判为
  非空），已在 `chat-flow.module.css` 里显式归零修复（见 `spec/P6-REPORT.md` §8.4）。
  `data-*` 属性选择器是全局的，架构上**原样保留**，不属此类。
  若日后真机上出现间距异常，这一类的排查入口是官方 CSS 里按类名判断的规则。

### 设计完成但暂缓实施

| 方案 | 文档 | 内容 |
|---|---|---|
| 设置扩展 | `spec/SETTINGS-EXTENSION.md` | 「完整展示当前轮」开关 + 「历史轮次最大高度」百分比输入。设计已对齐，用户决定暂缓；恢复入口在该文档第 9 节 |
| 折叠动画 | `spec/MOTION-PLAN.md` | group body 已用官方设置打开；思考块动画、「运行中窗口外」的折叠动画待做；内容增长时的滚动平滑判定为不可行 |

这两个文档留着是为了避免重复讨论——尤其 `SETTINGS-EXTENSION.md` 第 1 节钉死了
`closed` / `deferCompletedTurns` / `grouped` 三个概念各自控制什么，它们在讨论中
被混淆过三次。
