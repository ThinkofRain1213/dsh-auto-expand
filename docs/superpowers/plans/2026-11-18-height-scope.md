# 自定义高度应用范围三档 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将“历史轮次也应用”布尔开关升级为“关闭自定义高度 / 仅自动展开 / 全部应用”三档范围设置，修正历史高度独立生效与设置页门控。

**Architecture:** 在现有 `group-height.ts` 中集中定义枚举、字段名和纯判据；Host schema 允许新枚举缺省，Client 读取时优先新字段并兼容旧布尔。设置页只调整高度段顺序、门控与分组标题灰化，不改操作组三维收起、行级时机或查看按钮语义。

**Tech Stack:** TypeScript、React 18.3.1、@deepseek-ai/schemastery 3.19、Node `node:test`、tsdown、pnpm。

**Spec:** `docs/superpowers/specs/2026-11-18-height-scope-design.md`（已批准）

## Global Constraints

- 新枚举固定为 `'off' | 'auto-expand' | 'all'`；2026-11-21 起新配置默认 `'off'`，显式旧 `history=false → auto-expand`、`history=true → all`，完全缺失才使用新默认。
- 新字段不带 schema 默认值；已验证 schemastery 缺省时返回 `undefined`，不能遮蔽旧布尔值。
- 高度段顺序固定为 **自定义高度应用范围 → 展开高度（%）→ 不限制高度**（2026-11-20 真机验收后修正）。
- `'all'` 在总开关关闭时仍可对历史组生效；`'off'` 永不写自定义高度；`'auto-expand'` 只保留旧当前窗口行为。
- 范围下拉始终可操作；锁定只禁用输入，保留原值。
- 思考组标题与四个思考/工具自动展开控件在总开关关闭时灰化；工具组标题保持原色，因为隐藏查看按钮的 `off/all` 独立语义不变。
- 不修改本轮已完成的三维组级收起与手动意图代码，除非类型接线必需。
- 不改版本号、不发布、不推送、不改上游；文件使用 LF。

## Review Focus

- 旧配置 `history=true` 且新字段缺失：必须得到 `'all'`，由 Task 2 的真实 Host/Client 读取测试覆盖。
- 新字段缺省与 schema 默认值的迁移陷阱：Task 2 同时断言 Host 解析为 `undefined`、Client 应用默认/旧值。
- `'all'` + 总开关关闭 + 历史组/当前组/`capped` 组合：Task 1 逐项验证，且 `capped=false` 不干预。
- 门控叠加：范围导致锁定与“不限制高度”导致百分比锁定的优先级，由 Task 3 完整矩阵覆盖。
- 分组标题灰化不能误伤始终可用的高度范围下拉和独立查看按钮，由 Task 3 结构/状态测试覆盖。

---

### Task 1: 三档枚举与 `groupHeight()` 纯判据

**Files:**
- Modify: `src/client/group-height.ts`
- Test: `tests/group-height.spec.mjs`

**Interfaces:**
- Produces:
  - `GROUP_HEIGHT_MODES = ['off', 'auto-expand', 'all'] as const`
  - `type GroupHeightMode = 'off' | 'auto-expand' | 'all'`
  - `GROUP_HEIGHT_MODE_FIELD = 'groupHeightMode'`
  - `DEFAULT_GROUP_HEIGHT_MODE = 'off'`（2026-11-21 起）
  - `GroupHeightInput` 以 `mode: GroupHeightMode` 取代 `history: boolean`，其余输入不变
  - `groupHeight(input: GroupHeightInput): GroupHeightStyle | null`

- [x] **Step 1: 把旧测试改为三档行为并先运行 RED**

至少覆盖：
- 常量、默认值与三档顺序。
- `'off'`：current/history、总开关开/关均返回 `null`。
- `'auto-expand'`：仅 `groupAutoExpand=true && isCurrent=true && capped=true` 时应用；历史组不应用。
- `'all'`：总开关关闭时 current/history 均应用；`capped=false` 仍返回 `null`。
- 无上限仍返回 `{ maxHeight: 'none', overflowY: 'visible' }`；100% 仍返回 `null`；小数百分比不变。

Run: `node --import ./scripts/ts-transform.mjs --test tests/group-height.spec.mjs`
Expected: 新用例因 `history` 旧接口/缺少 `mode` 判据而失败。

- [x] **Step 2: 实现枚举与最小判据修改**

顺序固定：`off → !capped → auto-expand 窗口 → unlimited → percent===100 → 百分比`。不要保留 `history` 分支。

- [x] **Step 3: 运行定向测试与 typecheck**

Run: `node --import ./scripts/ts-transform.mjs --test tests/group-height.spec.mjs`
Expected: PASS。
Run: `pnpm typecheck`
Expected: 只允许后续任务尚未接线的明确调用点错误，记录并交给 Task 2/3；不得留下本文件自身类型错误。

- [x] **Step 4: Commit**

```powershell
git add src/client/group-height.ts tests/group-height.spec.mjs
git commit -m "feat: 增加自定义高度三档判据"
```

### Task 2: Host/Client 字段与旧布尔迁移

**Files:**
- Modify: `src/index.ts`
- Modify: `src/client/settings.ts`
- Modify: `src/client/flow/AutoGroupSeat.tsx`（只更新 `groupHeight` 的 `history → mode` 入参）
- Create: `tests/group-height-mode-settings.spec.mjs`
- Modify: `tests/contract-consistency.spec.mjs`

**Interfaces:**
- Consumes: Task 1 的 `GroupHeightMode`、`GROUP_HEIGHT_MODES`、`GROUP_HEIGHT_MODE_FIELD`、`DEFAULT_GROUP_HEIGHT_MODE`。
- Produces:
  - Client `AutoExpandSettings.groupHeightMode: GroupHeightMode`（移除 `groupHeightHistory`）。
  - Host raw settings/Config 允许 `groupHeightMode: GroupHeightMode | undefined`，保留旧 `groupHeightHistory` 仅作迁移来源。
  - Client `ConfigFormLike` 的读取值允许旧可选 `groupHeightHistory?: boolean`。
  - 读取优先级：新字段 → 显式旧 true→all / false→auto-expand → 两者缺失用新默认 off。

- [x] **Step 1: 写真实 schema/快照迁移失败测试**

复用 `tests/group-collapse-settings.spec.mjs` 的 registerHooks 方式，不复制一份大段测试框架：
- Host `Config({})` 的 `groupHeightMode.get() === undefined`。
- Host `Config({ groupHeightHistory: true })` 保留旧 true，新字段仍为 `undefined`；三个新枚举值均可解析。
- Host 从 Task 1 的纯模块导入三档列表与默认值，不复制第二份枚举。
- Client 缺新字段 + `history=true` → `'all'`；`history=false` → `'auto-expand'`；两者缺失 → 新默认 `'off'`。
- 新字段为 `'off'` 时优先于旧 `history=true`。
- `setAutoExpandSetting(GROUP_HEIGHT_MODE_FIELD, 'all')` 写回 Host。
- 快照相等比较包含 `groupHeightMode`，不再比较已移除的旧字段。
- AutoGroupSeat 只把 `settings.groupHeightMode` 传给 `groupHeight` 的 `mode`，不再传 `history`。

Run: `node --import ./scripts/ts-transform.mjs --test tests/group-height-mode-settings.spec.mjs`
Expected: 因新字段/迁移逻辑缺失而失败。

- [x] **Step 2: 实现 Host schema 与 Client 迁移**

Host 新字段使用 `z.union([...GROUP_HEIGHT_MODES]).volatile()`，**不得加 `.default()`**；旧布尔字段保留用于旧配置读取，也不加默认值以区分显式 false 与完全缺失。Client `DEFAULT_SETTINGS` 使用 `'off'`，读取与 equality 替换为新字段。

- [x] **Step 3: 更新 AutoGroupSeat 入参与契约测试**

只把 `history: settings.groupHeightHistory` 改为 `mode: settings.groupHeightMode`；不得改高度之外的 seat 行为。

- [x] **Step 4: 运行完整测试与 typecheck**

Run: `pnpm test`
Expected: PASS（记录总数）。
Run: `pnpm typecheck`
Expected: PASS；若设置页仍使用旧字段导致错误，只允许 Task 3 指定位置的待接线错误，不得用 `any` 掩盖。

- [x] **Step 5: Commit**

```powershell
git add src/index.ts src/client/settings.ts src/client/flow/AutoGroupSeat.tsx tests/group-height-mode-settings.spec.mjs tests/contract-consistency.spec.mjs
git commit -m "feat: 迁移高度范围设置并兼容旧配置"
```

### Task 3: 设置页顺序、门控与分组标题灰化

**Files:**
- Modify: `src/client/settings-card-state.ts`
- Modify: `src/client/settings-card.tsx`
- Modify: `src/client/locales.ts`
- Test: `tests/settings-card-state.spec.mjs`
- Modify: `tests/contract-consistency.spec.mjs`

**Interfaces:**
- Consumes: Client `AutoExpandSettings.groupHeightMode` 与三档常量。
- Produces:
  - `heightValuesLocked = mode === 'off' || (mode === 'auto-expand' && !groupAutoExpand)`。
  - `heightPercent.gate = 'unlimited' | 'mode' | 'none'`，其中 unlimited 锁优先于 mode 锁。
  - `Section` 支持 `gated?: boolean`，只给标题追加现有 `css.gated`，不改 section DOM 结构。

- [x] **Step 1: 写完整门控与顺序失败测试**

断言：
- `'off'`：百分比和无上限均锁，范围下拉不锁。
- `'auto-expand'` + 总开关关闭：两者均锁；总开关开启：按 unlimited 规则。
- `'all'`：总开关开关都不锁；unlimited=true 时仅百分比锁。
- 锁定不修改 checked/value。
- 高度段 JSX 顺序为 mode SelectRow → NumberRow → unlimited SwitchRow。
- 思考 Section 在总开关关闭时传 `gated=true`；工具 Section 因查看按钮独立可用而不灰化，高度 Section 也不因总开关灰化。
- 查看按钮仍不传 locked；`current` 说明仍由 scopeDescription 生成。
- 中英文 key parity、三档选项顺序与标签完整。

Run: `node --import ./scripts/ts-transform.mjs --test tests/settings-card-state.spec.mjs tests/contract-consistency.spec.mjs`
Expected: 新用例失败。

- [x] **Step 2: 实现状态推导与 Section 标题灰化**

高度值锁只由上述公式决定；不要重新引入 `groupHeightHistory`。Section 标题复用 `.gated` 颜色，不改行内控件实现。

- [x] **Step 3: 调整高度段 JSX 与文案**

顺序严格为范围下拉 → 百分比 → 不限制高度。范围下拉永远不传 `locked`；百分比先报 unlimited，再报 mode/master；无上限行的描述说明当前锁定原因。

- [x] **Step 4: 运行完整测试与 typecheck**

Run: `pnpm test`
Expected: PASS（记录总数）。
Run: `pnpm typecheck`
Expected: PASS，无旧 `groupHeightHistory` UI 引用。

- [x] **Step 5: Commit**

```powershell
git add src/client/settings-card-state.ts src/client/settings-card.tsx src/client/locales.ts tests/settings-card-state.spec.mjs tests/contract-consistency.spec.mjs
git commit -m "feat: 重排高度设置并完善关闭态门控"
```

### Task 4: 文档、全量验证与可复现构建

**Files:**
- Modify: `README.md`
- Modify: `spec/CAPABILITY-MATRIX.md`
- Modify: `docs/superpowers/specs/2026-11-18-height-scope-design.md`
- Modify: `docs/superpowers/plans/2026-11-18-height-scope.md`
- Generate: `lib/`

**Interfaces:**
- Consumes: Task 1–3 的全部行为与测试证据。

- [x] **Step 1: 更新用户文档与实施状态**

README 设置表、高度章节、门控总览改为三档与新顺序；能力矩阵记录迁移规则、历史组独立生效和标题灰化。设计标为已实施，不发布版本声明。

- [x] **Step 2: 全量验证**

Run: `pnpm verify`
Expected: typecheck/build/test/smoke/CSS isolation 全部通过；CSS 必须与真实异名插件对照，不能只接受无兄弟的 SKIP。
Run: `pnpm drift -- --upstream "C:\Users\Think\Desktop\项目\deepseek-harness"`
Expected: 全部上游来源无意外漂移。

- [x] **Step 3: 可复现构建与格式检查**

```powershell
git add lib/
pnpm build
git diff --exit-code -- lib/
git diff --check
```

Expected: 二次构建无差异；无 CRLF/空白错误。

- [x] **Step 4: Commit**

```powershell
git add README.md spec/CAPABILITY-MATRIX.md docs/superpowers/specs/2026-11-18-height-scope-design.md docs/superpowers/plans/2026-11-18-height-scope.md lib/
git commit -m "docs: 记录高度范围三档与旧设置迁移"
```

- [ ] **Step 5: 独立全分支审查与真机验收**

使用最强可用模型做全分支审查；重点检查旧配置迁移、`all` 的历史/当前路径、门控优先级和标题灰化。合并后由用户在真实 DSH GUI 验证三档切换与历史高度，不以单元测试冒充 GUI 验收。
