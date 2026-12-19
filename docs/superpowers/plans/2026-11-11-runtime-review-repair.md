# Runtime Review Repair Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复审查确认属于本插件的包裹、disclosure、工具坐标、Flow、滚动和设置问题，并用真实行为回归证明。

**Architecture:** 保持原地包裹和四个时机，不重新注册 slot。各任务共享现有纯函数与轻量 React 测试桩；设置写入以官方 ConfigForm recovery 为权威，configForms 缺失仍按默认开启工作。

**Tech Stack:** TypeScript/TSX、React 18.3.1、Node 26 `node:test`、`react-test-renderer@18.3.1`（需要组件/hook 测试时添加）、现有 pnpm/tsdown 工具链。

**Spec:** `docs/superpowers/specs/2026-11-11-review-repair-design.md`

## Global Constraints

- 只修本插件引入的问题；不得修改 DSH 上游仓库或替上游修其自身缺陷。
- DSH 契约保持 `>=0.2.2-rc.1 <0.2.3`；不重新注册 slot，不改四个收起时机和默认设置。
- **configForms 缺失保留默认开启行为；禁止 ready=false、缺服务禁用或超时禁用。** I-10 只拆注入耦合，晚到窗口记录为限制。
- I-06 的上游 Slot version 通知仅记录限制，不用私有 `markDirty` hack，不声称已修。
- M-3 查看按钮不改实现；按钮仅在上游 open 内容分支渲染，现有语义没有所述可见缺陷。
- 历史 Turn reset 清所有人工 override，以 README 官方行为为准。
- 高度不设任意产品上界；只接受非负、有限且派生乘法有限的百分比。
- 所有生产修复先写并运行会红测试；每项任务跑相关测试和 `pnpm test`，提交前跑 `pnpm typecheck`。
- 不推送、不发布、不提 PR/issue；每个任务独立提交和独立复核。

## Review Focus

- 重叠 installer、entry 重建和冻结对象：任何活跃 owner 都不能静默丢包裹，Task 1 用状态机和冻结测试固定。
- result/remount、preparing 和外层 reset：行与组不得误收或提前展开，Tasks 3–4 用生产 hook 和坐标序列固定。
- configForms 晚到/缺失与写入交错：缺失仍默认开启，写入以官方 recovery 对账，Task 8 用 stateful form 固定。
- 关闭首帧、body 首帧 null、非法高度草稿：不得跳回错误高度、丢失 observer 或清掉用户输入，Tasks 5、6、9、10 固定。
- 官方 Inner 自身异常与插件异常不同：插件异常可回退一次，官方异常继续交上游，Task 2 固定。

---

### Task 1: 包裹所有权、重试与安全恢复

**Files:**
- Modify: `src/client/wrap.ts`
- Modify: `src/client/install-wrappers.ts`
- Test: `tests/wrap.spec.mjs`
- Test: `tests/wrap-resilience.spec.mjs`
- Test: `tests/wrap-stress.spec.mjs`

**Interfaces:**
- Consumes: 现有 `wrapEntry(entries, target, make, tag): () => void` 与 `installWrappers(ctx, components, tag?)` 签名不变。
- Produces: per-entry 活跃 owner 记录；后续 Task 2 复用安全的 `wrapEntry` 安装点。

- [ ] **Step 1: 写失败回归**

新增/改写测试：`A 包裹 → B 接管 → B 先销毁时 A 包裹仍在`、任意顺序 dispose、`tool-only entry 重建后重新包裹`、classic 非严格赋值下冻结 entry 初次写入返回 NOOP、`包裹后冻结时 dispose 不抛且其余目标仍恢复`、活跃期间压测不变量。同步把压测 PRNG 改为 `Math.imul` 和 `[0,1)` 随机域，按 entry 精确断言官方组件。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/wrap.spec.mjs tests/wrap-resilience.spec.mjs tests/wrap-stress.spec.mjs`
Expected: D099 逆序销毁、toolReportDone、冻结读回和恢复清理至少各有一条符合根因的失败。

- [ ] **Step 3: 实现最小生命周期修复**

在 `wrap.ts` 用 per-entry owner 栈/等价记录支持接管和任意顺序销毁；初次/恢复写入统一捕获并读回。`install-wrappers.ts` 每次 sync 都 attempt tool，日志只打印一次；按 target 替换并释放 restore，最终逐条 best-effort 清理。删除 SlotsService 未使用的 inject/register 类型与对应测试桩。

- [ ] **Step 4: 验证相关与全套测试**

Run: 上述 targeted 命令，然后 `pnpm test && pnpm typecheck`
Expected: 全部通过，无未预期异常输出。

- [ ] **Step 5: Commit**

```bash
git add src/client/wrap.ts src/client/install-wrappers.ts tests/wrap.spec.mjs tests/wrap-resilience.spec.mjs tests/wrap-stress.spec.mjs
git commit -m "fix: 修复包裹所有权与恢复生命周期"
```

### Task 2: 官方 Inner 的一次性错误回退

**Files:**
- Create: `src/client/wrap-error-boundary.tsx`
- Modify: `src/client/wrap.ts`
- Modify: `package.json`
- Modify: `pnpm-lock.yaml`
- Modify: `README.md`
- Modify: `spec/ARCHITECTURE.md`
- Test: `tests/wrap-error-boundary.spec.mjs`

**Interfaces:**
- Consumes: Task 1 的 `wrapEntry` 安装点。
- Produces: `withInnerFallback(inner, outer): ComponentType<never>`；首次插件 outer 错误用原始 props 渲染 inner，回退 inner 再次失败继续抛给父边界。

- [ ] **Step 1: 添加测试依赖并写失败测试**

Run: `pnpm add -D react-test-renderer@18.3.1`
新增测试：插件 outer 抛错显示官方 Inner 且不带插件覆盖 props；官方 fallback 再抛错时错误向父级传播；成功路径完全渲染 outer。当前辅助模块不存在，测试先失败。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/wrap-error-boundary.spec.mjs`
Expected: FAIL，原因是 `withInnerFallback`/模块尚不存在。

- [ ] **Step 3: 实现通用边界并接入 wrapEntry**

实现 latch 边界，由 `wrapEntry` 用原 Inner 包住已构造 outer。回退只传原始 props；不传插件 useDisclosure、inspectCall 或 ToolRowContext。第二次失败不得形成重试循环。同步在 README/ARCHITECTURE 记录 I-06 的上游 Slot version 限制，不声称已提供即时通知。

- [ ] **Step 4: 验证**

Run: targeted 测试、`pnpm test && pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 5: Commit**

```bash
git add package.json pnpm-lock.yaml src/client/wrap.ts src/client/wrap-error-boundary.tsx tests/wrap-error-boundary.spec.mjs README.md spec/ARCHITECTURE.md
git commit -m "fix: 为包裹组件增加官方渲染回退"
```

### Task 3: 历史 Turn 的 disclosure reset

**Files:**
- Create: `src/client/disclosure-reset-context.ts`
- Modify: `src/client/auto-disclosure.ts`
- Modify: `src/client/flow/AutoNodeSeat.tsx`
- Modify: `src/client/assistant/AutoReasoningRow.tsx`
- Modify: `src/client/tool/use-tool-disclosure.ts`
- Modify: `spec/ARCHITECTURE.md`
- Modify: `README.md`
- Test: `tests/auto-disclosure.spec.mjs`
- Test: `tests/disclosure-reset.spec.mjs`

**Interfaces:**
- Consumes: Task 2 的 `react-test-renderer`。
- Produces: `useAutoDisclosure(autoOpen: boolean, resetVersion?: number): AutoDisclosure`；`DisclosureResetContext` 持有 SnapshotStore<number>，`useDisclosureResetVersion(): number`。

- [ ] **Step 1: 用生产 hook 写失败测试**

替换内联 hook 副本，断言 autoOpen 翻转、手动 override、resetVersion 变化清所有 override。新增外层 Turn reset 测试：reasoning 与 tool 两条路径都在版本变化后回当前自动状态。修正旧 U-3/U-3b 等只巧合相等、未断言 following 的用例。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/auto-disclosure.spec.mjs tests/disclosure-reset.spec.mjs`
Expected: resetVersion 参数/上下文缺失及两条未订阅路径按预期失败。

- [ ] **Step 3: 实现 reset 两链路与文档**

`AutoNodeSeat` 提供现有 disclosureReset store；两个消费者通过 context 订阅并传入生产 hook。README 说明外层官方 reset 例外，删除 ARCHITECTURE 的“有意不重置”旧结论。

- [ ] **Step 4: 验证**

Run: targeted 测试、`pnpm test && pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 5: Commit**

```bash
git add src/client/disclosure-reset-context.ts src/client/auto-disclosure.ts src/client/flow/AutoNodeSeat.tsx src/client/assistant/AutoReasoningRow.tsx src/client/tool/use-tool-disclosure.ts tests/auto-disclosure.spec.mjs tests/disclosure-reset.spec.mjs README.md spec/ARCHITECTURE.md
git commit -m "fix: 恢复历史 Turn 的内层披露重置"
```

### Task 4: preparing 与 result/remount 工具坐标

**Files:**
- Modify: `src/client/tool/tool-auto-open.ts`
- Modify: `src/client/tool/tool-row-context.ts`
- Modify: `src/client/tool/AutoToolCallTree.tsx`
- Modify: `src/client/collapse-timing.ts`
- Modify: `src/client/flow/AutoGroupSeat.tsx`
- Test: `tests/tool-disclosure.spec.mjs`
- Test: `tests/collapse-timing.spec.mjs`
- Create: `tests/tool-remount.spec.mjs`

**Interfaces:**
- Consumes: Task 3 的 disclosure 行为。
- Produces: `ToolRowState.step: number | undefined`；step 读取顺序为 `node.location.kind === 'step'` → start root.step → unknown fail-open；`toolRowAutoOpen` 对 `started=false` 四时机均 false。

- [ ] **Step 1: 写失败真值表与 remount 场景**

覆盖四时机 preparing、`toolStarted` 未知 phase、start→result→unmount→remount、`isLatestStep(undefined, 5) === true`。组级场景使用 step5/6 工具 start→result 序列；若 location 能消除回退，不增加历史 state，只有测试仍证明回退时才按 groupKey 加单调派生。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/tool-disclosure.spec.mjs tests/collapse-timing.spec.mjs tests/tool-remount.spec.mjs`
Expected: self/next-node/group preparing 和 result remount step=0 按预期失败。

- [ ] **Step 3: 实现统一 started 门与稳定坐标**

移除渲染期写 ref；用 location/start/unknown 派生 step，必要时提交后 effect。组级只修插件聚合，不改上游节点实现；未知坐标保持 fail-open。补查看按钮只在上游 open 内容分支渲染的契约注释/测试，不改 inspect 判据。

- [ ] **Step 4: 验证**

Run: targeted 测试、`pnpm test && pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 5: Commit**

```bash
git add src/client/tool/tool-auto-open.ts src/client/tool/tool-row-context.ts src/client/tool/AutoToolCallTree.tsx src/client/collapse-timing.ts src/client/flow/AutoGroupSeat.tsx tests/tool-disclosure.spec.mjs tests/collapse-timing.spec.mjs tests/tool-remount.spec.mjs
git commit -m "fix: 稳定工具展开阶段与批次坐标"
```

### Task 5: 组关闭首帧保留实际高度

**Files:**
- Create: `src/client/flow/closing-height.ts`
- Modify: `src/client/flow/AutoGroupSeat.tsx`
- Test: `tests/group-height.spec.mjs`
- Create: `tests/closing-height.spec.mjs`

**Interfaces:**
- Consumes: 现有 `GroupHeightStyle`、`shownCap/closingCap` 生命周期。
- Produces: `resolveClosingHeight(previous, shownCap, current): GroupHeightStyle | null`；shownCap undefined 返回 previous，否则返回 current。

- [ ] **Step 1: 写失败状态序列**

覆盖 unlimited、50%、100%、总开关关闭：展开实际 style → shownCap undefined 的关闭首帧仍为此 style → 下次 shownCap 有定义按当前设置重算；历史手动展开不得沿用旧自定义值，卸载重建从 null 开始。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/group-height.spec.mjs tests/closing-height.spec.mjs`
Expected: 当前 `closed=true, history=false` 立即返回 null 的序列失败。

- [ ] **Step 3: 实现 closingHeight**

在 AutoGroupSeat 用与 closingCap 相同的渲染期派生 state 保存 height；不添加 transitionend/定时器，不改官方 capped/closingCap 公式。

- [ ] **Step 4: 验证**

Run: targeted 测试、`pnpm test && pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 5: Commit**

```bash
git add src/client/flow/closing-height.ts src/client/flow/AutoGroupSeat.tsx tests/group-height.spec.mjs tests/closing-height.spec.mjs
git commit -m "fix: 保留组关闭首帧的实际高度"
```

### Task 6: 滚动首挂载与用户中断

**Files:**
- Modify: `src/client/flow/use-process-scroll.ts`
- Modify: `src/client/flow/AutoGroupSeat.tsx`
- Test: `tests/process-scroll.spec.mjs`
- Test: `tests/scroll-align.spec.mjs`

**Interfaces:**
- Consumes: Task 2 的 React 测试环境。
- Produces: `useProcessScroll(bodyRef, contentRef, open, grouped, bodyReady: boolean)`；AutoGroupSeat 传 `members !== undefined` 作为实际挂载等价信号。

- [ ] **Step 1: 写真实 hook/接线失败测试**

用 `createNodeMock` 和可控 ResizeObserver 覆盖：首次 bodyReady=false/body=null，随后 true 必须 bind 并定位；initialize 后用户输入，后续合法 resize 不得执行旧 jump；cleanup 取消 observer。AutoGroupSeat 首次自动展开仍依次 initialize('bottom')+realign。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/process-scroll.spec.mjs tests/scroll-align.spec.mjs`
Expected: body 就绪后 effect 不重跑、interrupt 后旧定位残留按预期失败。

- [ ] **Step 3: 实现最小生命周期修复**

把 bodyReady 纳入 effect 依赖；interrupt 与无效 body 分支清 initialPosition；不改上游 ScrollFollow 的 reduced-motion/scrollend 继承行为。

- [ ] **Step 4: 验证**

Run: targeted 测试、`pnpm test && pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 5: Commit**

```bash
git add src/client/flow/use-process-scroll.ts src/client/flow/AutoGroupSeat.tsx tests/process-scroll.spec.mjs tests/scroll-align.spec.mjs
git commit -m "fix: 补齐滚动挂载与中断生命周期"
```

### Task 7: signature-only 与宿主注入降级

**Files:**
- Modify: `src/client/assistant/AutoAssistantMarkdown.tsx`
- Modify: `src/client/assistant/AutoAssistantNodeView.tsx`
- Test: `tests/reasoning-text.spec.mjs`
- Create: `tests/assistant-composition.spec.mjs`

**Interfaces:**
- Consumes: Task 2 的 React 测试环境。
- Produces: 仅当 `reasoningText(block.text).trim() !== ''` 才创建 ProcessReasoning；可选 contextMenu 通过组件分支/稳定适配器保持 Hook 顺序。

- [ ] **Step 1: 写失败组合测试**

signature-only 输入不得产生 `[data-turn-process-inline]` 包装；注入齐全/缺失/运行中变化不抛 hook-order；useContextMenu 返回 undefined、fileMentions/resolveFilePath 缺失均退化为无手势，正常 props 不变。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/reasoning-text.spec.mjs tests/assistant-composition.spec.mjs`
Expected: 空包装与条件 Hook/未防护回调按预期失败。

- [ ] **Step 3: 实现插件组合层修复**

只改 AutoAssistantMarkdown 的包装判据，不改克隆 reasoningText；在 AutoAssistantNodeView 用恒定 Hook 顺序和可选值形状校验实现降级。

- [ ] **Step 4: 验证**

Run: targeted 测试、`pnpm test && pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 5: Commit**

```bash
git add src/client/assistant/AutoAssistantMarkdown.tsx src/client/assistant/AutoAssistantNodeView.tsx tests/reasoning-text.spec.mjs tests/assistant-composition.spec.mjs
git commit -m "fix: 修复思考包装与宿主注入降级"
```

### Task 8: 设置写入对账与启动解耦

**Files:**
- Modify: `src/client/settings-write.ts`
- Modify: `src/client/settings.ts`
- Modify: `src/client/index.ts`
- Test: `tests/settings-write.spec.mjs`
- Create: `tests/settings-startup.spec.mjs`

**Interfaces:**
- Consumes: 官方 ConfigForm 串行 queue、writeGeneration、recover/subscription。
- Produces: `writeOptimistic` 不再执行第二份整份快照回滚；`attachSettingsForm` 接口不变；configForms 接管与 locale 注册为独立 inject。

- [ ] **Step 1: 用 stateful fake form 写失败测试**

覆盖 deferred A 失败/B 成功、外部 sync、同字段、form 替换、拒绝与抛错；fake form 必须模拟官方 recovery/subscription。另写启动测试：仅缺 locale 仍 attach；configForms 永久缺失不调用 attach 但 installWrappers 仍运行且默认开启。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/settings-write.spec.mjs tests/settings-startup.spec.mjs`
Expected: 整份 previous 回滚覆盖 B，locale+configForms 同 inject 耦合按预期失败。

- [ ] **Step 3: 实现官方 recovery 对账与独立注入**

乐观更新后立即写 Host，不在插件内二次回滚；由 form 的权威通知对账。拆开 configForms 与 locale/config 卡片注册，保留缺 configForms 时默认开启，禁止 ready=false。

- [ ] **Step 4: 验证**

Run: targeted 测试、`pnpm test && pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 5: Commit**

```bash
git add src/client/settings-write.ts src/client/settings.ts src/client/index.ts tests/settings-write.spec.mjs tests/settings-startup.spec.mjs
git commit -m "fix: 对齐设置写入权威与启动注入"
```

### Task 9: 设置卡草稿、反馈与可访问性

**Files:**
- Modify: `src/client/settings-card.tsx`
- Modify: `src/client/settings-card.module.css`
- Create: `tests/settings-card.spec.mjs`
- Modify: `tests/settings-card-state.spec.mjs`

**Interfaces:**
- Consumes: Tasks 2 与 8 的 React 环境和设置写入。
- Produces: 卡片集中 `applySetting(field, value): Promise<void>` 内部 await 并显示错误；NumberRow 非法草稿失焦保留；SelectRow accessible name 含标题和当前值。

- [ ] **Step 1: 写失败组件测试**

输入 `abc`→blur 后草稿/红字仍在，修正后提交；refuse/reject 显示可访问错误；两个同值时机下拉名称可区分；locked hint dimmed 且 invalid 保持红色。X-02 重置/blur 与 X-03 菜单打开期间外部锁定先写事件序列，只有复现才改对应行为。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/settings-card.spec.mjs tests/settings-card-state.spec.mjs`
Expected: 草稿被旧值覆盖、静默保存、同名按钮和 hint 选择器按预期失败。

- [ ] **Step 3: 实现最小卡片修复**

非法草稿时跳过旧值重同步；所有写入口集中 await 并反馈；用 useId/aria-labelledby 关联标题与当前值；CSS 只调整本插件 hint/invalid，不改上游样式。

- [ ] **Step 4: 验证**

Run: targeted 测试、`pnpm test && pnpm typecheck && pnpm verify:css-isolation`
Expected: 全部通过。

- [ ] **Step 5: Commit**

```bash
git add src/client/settings-card.tsx src/client/settings-card.module.css tests/settings-card.spec.mjs tests/settings-card-state.spec.mjs
git commit -m "fix: 修复设置卡草稿反馈与可访问性"
```

### Task 10: 高度数值与设置契约加固

**Files:**
- Create: `src/shared/group-height-validation.ts`
- Modify: `src/index.ts`
- Modify: `src/client/group-height.ts`
- Modify: `src/client/settings-card.tsx`
- Modify: `src/client/settings.ts`
- Modify: `src/client/locales.ts`
- Modify: `src/client/index.ts`
- Test: `tests/group-height.spec.mjs`
- Test: `tests/contract-consistency.spec.mjs`
- Create: `tests/host-lifecycle.spec.mjs`

**Interfaces:**
- Consumes: Tasks 8–9 的设置行为。
- Produces: `MAX_GROUP_HEIGHT_PERCENT = Number.MAX_VALUE / 4` 与 `isValidGroupHeightPercent(value: number): boolean`；**兼容性裁决（取代早先的严格 Host schema 决定）**：Host schema 对存量值宽容解析（不在激活期用 `z.transform` / `z.ValidationError` 拒绝），`setAutoExpandSetting` 在新的非法高度写入投影前拒绝，UI 草稿判定与 `groupHeight` 渲染兜底共用判据。

- [ ] **Step 1: 写失败边界与契约测试**

覆盖 NaN、±Infinity、1e308、MAX_VALUE、-1、2.5、null；不得出现 Infinitypx/NaNpx。补三高度默认值 Host↔Client、全量 zh/en key parity、逐字段 sync 通知、真实 configForms 泛型和 Host apply 晚到/清理/重复进入。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/group-height.spec.mjs tests/contract-consistency.spec.mjs tests/host-lifecycle.spec.mjs`
Expected: 非有限 schema 接受、派生溢出及缺失契约按预期失败。

- [ ] **Step 3: 实现共享数值判据与维护加固**

schema 只做类型与默认值，**绝不在激活期抛错**（早先的 `z.transform` + `z.ValidationError` 与 `z.number().min(0)` 均已撤销）；`setAutoExpandSetting` 在乐观投影之前拒绝新的非法高度写入；UI/schema/groupHeight 共用有限派生判据，`groupHeight()` 对存量非法值不生成内联样式。settings.sync 改共享键浅比较，en 加 `satisfies Record<SettingsKey,string>`，去掉 configForms 双重断言。Host apply 若已满足晚到/清理/重复进入契约则只补测试；只有测试证明泄漏或重复注册才修改 apply。

- [ ] **Step 4: 验证**

Run: targeted 测试、`pnpm test && pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 5: Commit**

```bash
git add src/shared/group-height-validation.ts src/index.ts src/client/group-height.ts src/client/settings-card.tsx src/client/settings.ts src/client/locales.ts src/client/index.ts tests/group-height.spec.mjs tests/contract-consistency.spec.mjs tests/host-lifecycle.spec.mjs
git commit -m "fix: 加固高度数值与设置契约"
```

## Runtime Completion Gate

- [ ] 全部 10 个任务均有独立干净复核，未解决的 Critical/Important 为零。
- [ ] `pnpm typecheck && pnpm test && pnpm smoke && pnpm verify:css-isolation` 全部通过。
- [ ] 运行时文档明确：I-06 上游限制、configForms 晚到窗口、D092/X-02/X-03 未复现部分、继承上游风险未修。
- [ ] 构建产物只在后续统一构建任务更新，避免每个任务重复生成大 bundle。
