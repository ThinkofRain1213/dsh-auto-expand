# 操作组三维收起编排 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为操作组增加“时机 / 条件 / 手动行处理”三维自动收起设置，尊重用户手动选择，并修复自动收起被官方焦点保护撤回的问题。

**Architecture:** 三个持久化设置驱动共享纯判据；每个操作组持有手动行登记源与一次性 reset 代次。旧有行级 `autoOpenFor` 不变，新增手动意图层让 override 优先于自动翻转；只在真实 `shouldCollapse` 时 reset 并交接焦点。

**Tech Stack:** TypeScript、React 18.3.1、Schemastery、`node:test`、`react-test-renderer@18.3.1`（仅测试）、现有 tsdown/pnpm 门禁。

**Spec:** `docs/superpowers/specs/2026-11-18-group-collapse-controls-design.md`

## Global Constraints

- 默认组合严格为 `group + always + collapse`。
- 三个新字段为 `groupCollapseTiming`、`groupCollapseCondition`、`groupManualRowPolicy`；旧存档靠 schema 默认值读取，不写迁移。
- 时机仅为 `group | turn | never`；条件仅为 `always | no-manual-rows`；手动行策略仅为 `collapse | preserve`。
- 总开关关闭时三个下拉全锁；`never` 时条件和策略全锁；`no-manual-rows` 时策略锁定。锁定只禁输入，不清值。
- 旧有四个行级时机、默认值和 `autoOpenFor` 判据不变；本轮不增加行级“永不收起”。
- 手动展开行严格为 `open === true && following === false`；自动展开行不得计入。
- `autoOpen` 翻转不得清除手动 override；只有明确的一次性 reset 才清除。
- 只在 `shouldCollapse` 时 reset 组、按策略 reset 行；控制器 `autoOpen` 另受
  `bodyWindowOpen = closed !== true || presentation?.turnClosed === false` 约束，共享判据不变。
- 只在 `shouldCollapse && grouped && !open && followsAuto` 时交接焦点；同一事件不得反复 reset。
- 不修改上游，不改官方焦点保护，不通过 DOM 猜行状态，不引入大型测试框架。
- 不发布、不推送、不提 PR/issue；不改版本号，不写发布声明。
- 所有文件使用 LF；构建后不得引入 sourcemap 可复现性差异。

## Review Focus

1. **手动收起/重新展开后 `autoOpen` 又翻转**：用户结果必须保留，只有 reset 才清除；由 Task 3 的真实 hook 序列测试覆盖。
2. **`no-manual-rows` 条件与卸载/重挂载**：不得把自动行或已卸载行计入，最后一个手动行关闭后才允许收起；由 Task 3 登记测试和 Task 4 控制器测试覆盖。
3. **设置即时切换与同一事件重复渲染**：只在签名进入/变化时 reset 一次，之后新的手动操作不被抢回；由 Task 4 测试覆盖。
4. **焦点仍在组内时的自动收起**：先聚焦组标题再执行官方隐藏，条件不允许收起时不移动焦点；由 Task 5 测试覆盖。
5. **无意义设置组合**：`never` 锁两个后继项，`no-manual-rows` 锁策略且保留原值；由 Task 2 的全门控矩阵覆盖。
6. **整轮多个组的手动行数量不同**：每个组独立判断，不能一个组的手动行阻止其它组收起；由 Task 4 两个独立控制器实例测试覆盖。

---

### Task 1: 三字段设置与共享纯判据

**Files:**
- Create: `src/shared/group-collapse.ts`
- Modify: `src/index.ts`
- Modify: `src/client/settings.ts`
- Test: `tests/group-collapse.spec.mjs`
- Test: `tests/group-collapse-settings.spec.mjs`
- Modify: `tests/contract-consistency.spec.mjs`

**Interfaces:**
- Consumes: 现有 Host schema 与 Client `DEFAULT_SETTINGS` / `attachSettingsForm()`。
- Produces:
  - `GROUP_COLLAPSE_TIMINGS = ['group', 'turn', 'never'] as const`
  - `GROUP_COLLAPSE_CONDITIONS = ['always', 'no-manual-rows'] as const`
  - `GROUP_MANUAL_ROW_POLICIES = ['collapse', 'preserve'] as const`
  - `GroupCollapseTiming`、`GroupCollapseCondition`、`GroupManualRowPolicy`
  - `decideGroupCollapse(input: GroupCollapseInput): GroupCollapseDecision`
  - `GroupCollapseDecision = { due, conditionAllows, shouldCollapse, resetRows: boolean }`
  - Client/Host 三个字段常量与默认值：`'group'`、`'always'`、`'collapse'`。

- [ ] **Step 1: 写共享判据和设置持久化的失败测试**

`tests/group-collapse.spec.mjs` 直接 import `decideGroupCollapse`，至少断言：

- 默认输入且 `groupClosed=true` → `due/conditionAllows/shouldCollapse/resetRows` 全真。
- `turn` 在 `groupClosed=true, turnClosed=false` 时 `shouldCollapse=false`，`turnClosed=true` 时才为真。
- `never` 在任何 closed 组合下 `due/shouldCollapse` 均假。
- `no-manual-rows` 且 `manualOpenCount>0` 时 `conditionAllows/shouldCollapse` 均假；归零后为真。
- `preserve` 在实际收起时 `shouldCollapse=true, resetRows=false`。
- `groupAutoExpand=false` 时 `shouldCollapse/resetRows` 均假。

`tests/group-collapse-settings.spec.mjs` 断言 `Config.parse({})` 产出三个默认值，`DEFAULT_SETTINGS` 与 Host 默认值一致，fake form 缺字段读取默认、提供值时覆盖并能通过 `setAutoExpandSetting()` 写回。

- [ ] **Step 2: 运行测试，确认因模块/字段不存在而失败**

Run: `pnpm test`
Expected: FAIL，找不到 `src/shared/group-collapse.ts` 或三个设置字段。

- [ ] **Step 3: 实现共享类型、纯判据和 Host/Client 设置**

`src/shared/group-collapse.ts` 只放枚举、类型、输入/输出和 `decideGroupCollapse`，不 import React 或 Host 服务：

```ts
export interface GroupCollapseInput {
  readonly timing: GroupCollapseTiming
  readonly condition: GroupCollapseCondition
  readonly manualRowPolicy: GroupManualRowPolicy
  readonly groupAutoExpand: boolean
  readonly groupClosed: boolean
  readonly turnClosed: boolean
  readonly manualOpenCount: number
}
```

按 Spec §8.2 实现 `due / conditionAllows / shouldCollapse / resetRows`。`src/index.ts` 与 `src/client/settings.ts` 都复用共享枚举和默认值；字段名常量仍按现有契约在两侧显式声明。Host schema 使用 `z.union([...VALUES]).default(DEFAULT).volatile()`，Client 的读取、相等比较和 `AutoExpandSettings` 同步覆盖三个字段。

- [ ] **Step 4: 更新字段契约并运行设置测试**

`tests/contract-consistency.spec.mjs` 的字段提取覆盖三个新常量，Host/Client 字段数从 9 改为 12，并新增共享枚举与默认值一致性断言。

Run: `pnpm test`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add src/shared/group-collapse.ts src/index.ts src/client/settings.ts tests/group-collapse.spec.mjs tests/group-collapse-settings.spec.mjs tests/contract-consistency.spec.mjs
git commit -m "feat: 增加操作组三维收起设置与纯判据"
```

### Task 2: 设置页三下拉与逐级门控

**Files:**
- Modify: `src/client/settings-card-state.ts`
- Modify: `src/client/settings-card.tsx`
- Modify: `src/client/locales.ts`
- Modify: `tests/settings-card-state.spec.mjs`
- Modify: `tests/contract-consistency.spec.mjs`

**Interfaces:**
- Consumes: Task 1 的三个字段、枚举和默认值。
- Produces:
  - `SettingsCardValues extends SwitchValues`，增加 `groupCollapseTiming`、`groupCollapseCondition`。
  - `SettingsCardState` 增加 `groupTiming`、`groupCondition`、`manualRowPolicy` 三个 `SelectRowState`。
  - 新门控原因：`'never'`、`'no-manual-rows'`，不改变既有 `'workGroup' | 'own'` 的含义。

- [ ] **Step 1: 写逐级门控失败测试**

在 `tests/settings-card-state.spec.mjs` 的构造值中补默认 `'group' / 'always'`，新增完整矩阵：

- 总开关关闭：三个新行均 `locked=true` 且原设置值不被改写。
- `never`：`groupCondition` 因 `'never'` 锁定，`manualRowPolicy` 因 `'never'` 锁定。
- `no-manual-rows`：`groupCondition` 未锁，`manualRowPolicy` 因 `'no-manual-rows'` 锁定。
- 默认组合：三行均未锁。
- 既有思考/工具/高度门控断言保持不变。

- [ ] **Step 2: 运行测试，确认新增状态缺失**

Run: `pnpm test`
Expected: FAIL，`groupTiming/groupCondition/manualRowPolicy` 不存在或门控不符。

- [ ] **Step 3: 实现状态推导、三行下拉和中英文文案**

`settings-card-state.ts` 只推导锁状态，不改设置值。`settings-card.tsx` 在操作组 Section 的总开关后按“时机 → 条件 → 手动行处理”插入三个 `SelectRow`，选项顺序与 Task 1 常量一致，写入口使用字段常量。

`locales.ts` 增加三行的标题、描述、选项及两种锁定原因；`timingGroup` 中文改为“所属操作组结束时”，英文改为同义表述。锁描述明确：
- `never`：没有收起事件，后两项无意义。
- `no-manual-rows`：真正收起时必无手动行，第三项无意义。

- [ ] **Step 4: 更新写入口/locale 契约并验证**

Run: `pnpm test`
Expected: PASS；三个写入口均为字段常量，中英文 key 完整且顺序一致。

- [ ] **Step 5: 提交**

```bash
git add src/client/settings-card-state.ts src/client/settings-card.tsx src/client/locales.ts tests/settings-card-state.spec.mjs tests/contract-consistency.spec.mjs
git commit -m "feat: 设置页增加三维收起控制与逐级门控"
```

### Task 3: 手动意图 hook、行登记与两类行接入

**Files:**
- Modify: `package.json`
- Modify: `pnpm-lock.yaml`
- Modify: `src/client/auto-disclosure.ts`
- Modify: `src/client/group-open-context.ts`
- Create: `src/client/manual-row-registry.ts`
- Modify: `src/client/assistant/AutoReasoningRow.tsx`
- Modify: `src/client/tool/use-tool-disclosure.ts`
- Modify: `tests/auto-disclosure.spec.mjs`
- Create: `tests/manual-row-registry.spec.mjs`
- Create: `tests/row-disclosure-wiring.spec.mjs`

**Interfaces:**
- Consumes: 现有 `GroupOpenContext`、React 18.3.1。
- Produces:
  - `useAutoDisclosure(autoOpen: boolean, resetVersion?: number): AutoDisclosure`
  - `RegisterGroupRow = (id: string, state: { open: boolean; following: boolean } | null) => void`
  - `GroupOpenContext` 新增可选 `registerRow?: RegisterGroupRow` 与必填 `rowResetVersion: number`（默认 `0`）。
  - `createManualRowRegistry(): { subscribe, getSnapshot, registerRow }`；`getSnapshot()` 返回手动展开行数量。
  - `useRegisteredAutoDisclosure(autoOpen: boolean): AutoDisclosure`，供思考与工具行统一使用。

- [ ] **Step 1: 安装轻量真实 hook 测试设施**

仅添加与现有 React 完全一致的 `react-test-renderer@18.3.1` 开发依赖，不添加 jsdom 或大型测试框架。

Run: `pnpm add -D react-test-renderer@18.3.1`
Expected: `package.json` 与 lockfile 更新，React 主依赖版本不变。

- [ ] **Step 2: 用生产 hook 写失败测试**

将 `tests/auto-disclosure.spec.mjs` 的内联 hook 副本替换为 `react-test-renderer` 驱动的生产 `useAutoDisclosure` 探针，覆盖：

- `autoOpen` 真→假、假→真均保留手动 `false` / `true` override。
- 未手动操作时仍跟随 `autoOpen`。
- `resetVersion` 变化才清 override；同一版本重复渲染不清。
- reset 后新的手动操作再次生效，不被同一版本反复清除。

`tests/manual-row-registry.spec.mjs` 用真实 context/provider 与 `useRegisteredAutoDisclosure` 覆盖：自动展开不计数、手动展开计数、手动收起不计数、卸载注销、重挂载不残留、reset 后归零。

- [ ] **Step 3: 运行测试，确认旧语义失败**

Run: `pnpm test`
Expected: FAIL，旧 hook 在 `autoOpen` 翻转时清 override，登记模块不存在。

- [ ] **Step 4: 实现手动意图和登记源**

`useAutoDisclosure` 删除 `autoOpen` 翻转清 override 的状态逻辑，仅保留 `override ?? autoOpen`；新增可选 `resetVersion`，仅在其变化时清 override。`following` 仍为 `override === undefined`。

`manual-row-registry.ts` 用稳定数值快照和监听器集合实现登记；只有 `open && !following` 才计数，数量没变不通知。`useRegisteredAutoDisclosure` 读取 context 的 `rowResetVersion/registerRow`，在 layout effect 更新登记，单独在卸载 effect 注销，避免更新时先删后加造成瞬时归零。

- [ ] **Step 5: 接入思考和工具行并验证**

两个行级调用点统一改用 `useRegisteredAutoDisclosure(autoOpen)`，不传组状态、不改 `autoOpenFor`。`row-disclosure-wiring.spec.mjs` 断言两个生产调用点都走共享 hook，现有行级纯判据测试继续运行。

Run: `pnpm test`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add package.json pnpm-lock.yaml src/client/auto-disclosure.ts src/client/group-open-context.ts src/client/manual-row-registry.ts src/client/assistant/AutoReasoningRow.tsx src/client/tool/use-tool-disclosure.ts tests/auto-disclosure.spec.mjs tests/manual-row-registry.spec.mjs tests/row-disclosure-wiring.spec.mjs
git commit -m "feat: 分离手动意图并登记组内展开行"
```

### Task 4: 组级控制器与 AutoGroupSeat 编排

**Files:**
- Create: `src/client/flow/use-group-collapse.ts`
- Modify: `src/client/flow/AutoGroupSeat.tsx`
- Create: `tests/use-group-collapse.spec.mjs`
- Create: `tests/group-collapse-flow.spec.mjs`

**Interfaces:**
- Consumes: Task 1 判据、Task 3 registry / context / disclosure。
- Produces:

```ts
export interface GroupCollapseController {
  readonly autoOpen: boolean
  readonly groupResetVersion: number
  readonly rowResetVersion: number
  readonly registry: ReturnType<typeof createManualRowRegistry>
  readonly manualOpenCount: number
  readonly decision: GroupCollapseDecision
}
export type GroupCollapseControllerInput = Omit<GroupCollapseInput, 'manualOpenCount'> & {
  readonly bodyWindowOpen: boolean
}
export function useGroupCollapseController(input: GroupCollapseControllerInput): GroupCollapseController
```

- [ ] **Step 1: 写控制器与完整状态序列失败测试**

`tests/use-group-collapse.spec.mjs` 用 `react-test-renderer` 驱动生产控制器：

- 默认组未关闭时 `autoOpen=true` 且 reset 不递增；组关闭后 `autoOpen=false`，组/行 reset 各递增一次。
- `preserve` 只递增组 reset；`never` 不递增。
- `never` 下历史 `closed + turnClosed` 与 presentation 未知的已关闭组均 `autoOpen=false`；
  当前轮 `turnClosed=false` 的已关闭组在 `turn/never` 下仍 `autoOpen=true`。
- 相同签名重复渲染不递增；从 `preserve` 切到 `collapse` 且仍满足条件时只递增一次。
- 切到更晚时机或 `never` 时不 reset；仅当前轮窗口内自动跟随的 `autoOpen` 可按新条件翻真。
- 两个控制器实例分别登记手动行，整轮结束时独立计算。

`tests/group-collapse-flow.spec.mjs` 组合真实控制器、组 disclosure、context 和行 disclosure，复现：运行组 → 行手动展开 → 组/轮结束 → 按三种策略得到不同结果；reset 后再次手动展开不被同一事件抢回。

- [ ] **Step 2: 运行测试，确认控制器不存在**

Run: `pnpm test`
Expected: FAIL，找不到 `use-group-collapse.ts`。

- [ ] **Step 3: 实现控制器**

控制器用 `useState` 固定 registry，`useSyncExternalStore` 订阅数量，调用 `decideGroupCollapse`。
`bodyWindowOpen` 是控制器额外输入，不传给共享纯判据；
`autoOpen = groupAutoExpand && bodyWindowOpen && !decision.shouldCollapse`。

以 `'${timing}|${condition}|${manualRowPolicy}'` 作为活跃签名；`shouldCollapse=false` 时签名为 `null`。签名进入或变化时：
- 组 reset 递增一次；
- 仅 `decision.resetRows=true` 时行 reset 递增一次。

使用 React 渲染期派生态收敛，不在 effect 中晚一帧 reset，不对 `null` 签名递增。

- [ ] **Step 4: 接入 AutoGroupSeat**

- `useAutoDisclosure(controller.autoOpen, controller.groupResetVersion)`。
- 下发给行的 `auto` 保持旧公式 `settings.groupAutoExpand && closed !== true`，不改用 controller 的组 body `autoOpen`。
- `groupOpenState` 增加 `registerRow: controller.registry.registerRow` 与 `rowResetVersion`，并保持 memo 引用只在依赖变化时更新。
- `turnClosed` 取 `presentation?.turnClosed === true`；`bodyWindowOpen` 严格取
  `closed !== true || presentation?.turnClosed === false` 并传入控制器；所有 hook 保持在
  `members === undefined` 提前返回之前。
- 不改滚动、高度、`capped`、官方 outerHidden 逻辑。

- [ ] **Step 5: 运行控制器、行级与现有测试**

Run: `pnpm test`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add src/client/flow/use-group-collapse.ts src/client/flow/AutoGroupSeat.tsx tests/use-group-collapse.spec.mjs tests/group-collapse-flow.spec.mjs
git commit -m "feat: 实现操作组三维收起编排"
```

### Task 5: 自动收起前的焦点交接

**Files:**
- Create: `src/client/flow/focus-on-collapse.ts`
- Modify: `src/client/flow/AutoGroupSeat.tsx`
- Test: `tests/focus-on-collapse.spec.mjs`

**Interfaces:**
- Consumes: Task 4 的 `decision.shouldCollapse`、组 `open/grouped/followsAuto`。
- Produces: `handoffFocusForAutoCollapse(body, header, document?, followsAuto?): boolean`；仅在跟随自动且焦点位于 body 内时调用 `header.focus({ preventScroll: true })` 并返回 `true`。

- [ ] **Step 1: 写焦点回归失败测试**

用最小 fake body/header/document 验证：

- 焦点在 body 内 → 移到 header，随后 `body.contains(document.activeElement) === false`，官方保护不会再 `reveal()`。
- 焦点在 body 外、body/header 缺失 → 不移动，返回 `false`。
- 条件不允许收起时调用方不触发交接；`followsAuto=false` 时即使 `shouldCollapse=true, open=false`
  也不交接，不对手动折叠、官方 `outerHidden` 或 `beforematch` 新增行为。
- 用真实控制器与 disclosure 验证：自动 reset 后 `following=true` 才交接；手动
  `setOpen(false)` 与 `outerHidden` 关闭后官方 `reveal()` 仍执行。

- [ ] **Step 2: 运行测试，确认辅助函数不存在**

Run: `pnpm test`
Expected: FAIL，找不到 `focus-on-collapse.ts`。

- [ ] **Step 3: 实现焦点辅助函数与接线**

`focus-on-collapse.ts` 只读 `document.activeElement` 和 `body.contains()`，不写其它 DOM。

`AutoGroupSeat` 给 `ProcessGroupHeader` 的按钮增加明确 ref；为 body 增加独立元素 ref，并与官方 `useGroupAction` 返回 ref 合并。新增 layout effect 必须注册在官方 `useGroupAction` 的隐藏 effect **之前**，且只在 `shouldCollapse && grouped && !open && followsAuto` 时调用辅助函数，`followsAuto` 必须加入依赖数组。条件不允许收起、`never`、官方 `outerHidden` 或手动 `setOpen/toggle` 关闭时不执行。

- [ ] **Step 4: 验证焦点与完整类型/测试**

Run: `pnpm test`
Run: `pnpm typecheck`
Expected: 全部 PASS，无 hooks 顺序或 ref 类型错误。

- [ ] **Step 5: 提交**

```bash
git add src/client/flow/focus-on-collapse.ts src/client/flow/AutoGroupSeat.tsx tests/focus-on-collapse.spec.mjs
git commit -m "fix: 自动收起前交接组内焦点"
```

### Task 6: 文档、文案缺口修复、全量验证与可复现构建

**Files:**
- Modify: `README.md`
- Modify: `spec/CAPABILITY-MATRIX.md`
- Modify: `docs/superpowers/specs/2026-11-18-group-collapse-controls-design.md`（只标记实施状态，不改已批准语义）
- Modify: `docs/superpowers/plans/2026-11-18-group-collapse-controls.md`（记录本任务吸收的文案缺口）
- Modify: `src/client/locales.ts`
- Modify: `tests/contract-consistency.spec.mjs`
- Modify: `lib/`（构建产物）
- No release metadata changes.

**Interfaces:**
- Consumes: Task 1–5 的最终行为，以及 Task 2 审查确认的文案 spec 缺口。
- Produces: 与三维设置和手动意图一致的用户文档、无误导文案及完整验证证据。

- [ ] **Step 1: 修复 Task 2 审查路由来的文案缺口**

Task 2 审查确认：`workGroupDesc` 仍写死「该组结束后自动收起」，与 `turn` /
`never` 选项矛盾。必须处理，不得静默保留。

- `workGroupDesc` 中英文改为「按下方收起时机自动收起」的中性语义。
- `groupTimingDesc` 中英文改为「操作组什么时候自动收起」的中性语义。
- `gatedByNeverTiming` 改为位置无关的点名说明：时机为「不自动收起」，没有收起
  事件，收起条件与手动行处理两项都无意义；英文同步。
- `tests/contract-consistency.spec.mjs` 增加防回归断言：总开关/时机描述不得再
  写死「结束后自动收起」，且 `never` 锁说明必须点名两项设置、不得依赖位置。

- [ ] **Step 2: 更新用户文档**

README 增加三个设置的默认组合、逐级门控、整轮/不自动收起语义及手动意图优先级；
明确旧有四个行级时机不变。能力矩阵记录默认行为、手动保留、条件跳过和官方焦点
保护边界。不改版本号、CHANGELOG 或发布声明。

- [ ] **Step 3: 跑完整项目门禁**

Run: `pnpm verify`
Expected: typecheck、build、全部测试、smoke、CSS 隔离均通过，`ALL CHECKS PASSED`。

Run: `pnpm drift -- --upstream <本机上游 checkout>`
Expected: 无意外上游漂移；不得为掩盖误改而执行 `drift:record`。

- [ ] **Step 4: 检查产物与工作区**

Run: `git diff --check`
Expected: 无空白错误；源码和产物均为 LF。

Run: `git add lib/; pnpm build; git diff --exit-code -- lib/`
Expected: 第一轮 `verify` 产生的预期产物先暂存，第二次构建后没有新的未暂存差异，
证明重复构建可复现。若出现 sourcemap 差异，先修 LF/构建来源，不提交不可复现产物。

- [ ] **Step 5: 提交文档与最终产物**

```bash
git add README.md spec/CAPABILITY-MATRIX.md docs/superpowers/specs/2026-11-18-group-collapse-controls-design.md docs/superpowers/plans/2026-11-18-group-collapse-controls.md src/client/locales.ts tests/contract-consistency.spec.mjs lib/
git commit -m "docs: 记录操作组三维收起与手动意图语义"
```

- [ ] **Step 6: 最终报告**

逐项报告三维行为矩阵、原始焦点复现、设置即时切换、完整测试数和构建证据。明确
未发布、未推送、未改上游；真实 DSH 手工验收与发布需用户后续单独授权。
