# 主线 rc.2 合并验收 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在隔离克隆中完成 main@0.3.2/rc.2 与 review-repair 的合并，并用完整证据证明结果可进入主线验收。

**Architecture:** 以 main 的 rc.2 为版本基线，将 review 分支的新漂移来源也统一升级到 rc.2。先解决清单/依赖冲突，再由受控 record 和正常 build 重建记录、锁文件与生成物；任何额外源码修复必须由 rc.2 上的失败测试驱动。

**Tech Stack:** Git、Node 26、pnpm、TypeScript、node:test、tsdown、schemastery。

**Spec:** `docs/superpowers/specs/2026-11-12-mainline-acceptance-design.md`

## Global Constraints

- 不直接修改 main，不修改 DSH 上游，不推送、发布、建 tag、PR 或 issue。
- 最终版本保持 `0.3.2`，上游 checkout 固定为 `ddac96760b`，8 个包版本统一为 `0.2.2-rc.2`。
- 保留 main 的 `RunningProcessActivity`、context 图标、reasoning 间距与既有 changelog；不得回退 review 分支修复。
- `spec/upstream.json` 只能由受控 record 生成；锁文件与 `lib/**` 只能由正常 pnpm/build 生成。
- 缺 `configForms` 默认开启、owner 栈、错误边界、写入对账、CSS compared>0 等既有裁决不得回退。

## Review Focus

- main 的 rc.2 源码在自动合并后是否仍存在：Task 1 的静态契约。
- 是否形成 rc.1/rc.2 混合记录或旧哈希：Task 1 的精确 record/drift。
- review 分支修复是否在合并时丢失：Task 2 的全量测试和 smoke。
- map、declarations、锁文件是否与合并源码一致：Task 2 的连续构建和 verify:release。
- CSS/发布结果是否假绿：Task 3 的真实 sibling 对照与独立复核。

---

### Task 1: 解决冲突并统一 rc.2 基线

**Files:**
- Modify: `package.json`
- Modify: `pnpm-lock.yaml`
- Modify: `scripts/check-drift.mjs`
- Modify: `scripts/upstream-manifest.mjs`
- Modify: `spec/upstream.json`
- Modify: `src/client/flow/AutoGroupSeat.tsx`（仅自动合并结果需要修正时）

**Interfaces:**
- Consumes: main `c1fafd2` 与 review 分支最新提交。
- Produces: 无冲突标记的 rc.2 工作树，可供 record/build 使用。

- [ ] **Step 1: 写并运行失败契约**

运行 `git diff --check` 检查冲突；用 Node 读取 `package.json` 和 `scripts/upstream-manifest.mjs`，断言版本为 0.3.2、8 包均为 rc.2、开发依赖包含 plugin-manager rc.2。预期：当前 5 个冲突与 rc.1 残留导致失败。

- [ ] **Step 2: 解决非生成物冲突**

保留 `scripts/check-drift.mjs` 的通用来源说明；保留 package.json 的 0.3.2、公开 types/exports、peers 和 build 脚本，将全部相关 devDependencies 统一为 rc.2 并保留 plugin-manager。检查 `AutoGroupSeat.tsx` 自动合并结果仍同时含 main 的 rc.2 类型/图标和 review 的关闭高度、滚动、坐标改动。

- [ ] **Step 3: 重建锁文件与受控上游记录**

从 main 侧锁文件开始运行 `pnpm install`；将 PACKAGES 的 8 包统一为 rc.2，随后对精确 `ddac96760b` checkout 执行 `node scripts/record-upstream.mjs --upstream <rc2-checkout>`。预期：写入 33 文件、44 来源、8 包，commit 为 `ddac96760b`。

- [ ] **Step 4: 验证本任务**

运行 `node scripts/check-drift.mjs --upstream <rc2-checkout>`、`git diff --check` 和版本契约。预期：无冲突、无 rc.1 记录残留、44/44 漂移通过；若出现源码内容漂移，记录并交 Task 2，不改哈希消音。

### Task 2: 构建合并结果并处理已证明的 rc.2 不兼容

**Files:**
- Modify: `lib/client.js`
- Modify: `lib/client.js.map`
- Modify: `lib/index.js`
- Create: `lib/types/**`
- Modify: 仅由失败测试证明需要的本插件 `src/**` / `tests/**`

**Interfaces:**
- Consumes: Task 1 的 rc.2 记录和锁文件。
- Produces: 与合并源码一致且可复现的 JS/map/declarations。

- [ ] **Step 1: 运行构建和测试确认实际失败**

执行 `pnpm install --frozen-lockfile`、`pnpm typecheck && pnpm build && pnpm test`。预期：合并修复应通过；任何失败按“main 回退、review 回退、rc.2 新接口”分类，先保存原始输出。

- [ ] **Step 2: 只对已证明问题做最小修复**

若存在 rc.2 不兼容，先写或保留能重现该问题的失败测试，再修改本插件源码；不得修改上游或放宽断言。若失败来自生成物冲突，仅通过正常 build 解决。

- [ ] **Step 3: 运行完整当前产物门禁**

执行 `pnpm smoke && pnpm verify:types && pnpm verify:release && pnpm pack:check`。预期：smoke `boundary=verified`、map 当前源码=true、传输失败=reconciled；干净消费者零诊断，49+ 声明 own=0/TS2717=0；发布产物自检通过。

- [ ] **Step 4: 验证可复现性**

再次执行 `pnpm build`、`git diff --exit-code -- lib/` 和 `git ls-files --others --exclude-standard -- lib/`。预期：diff 为空、untracked 为空。

### Task 3: 完整隔离验收与独立复核

**Files:**
- Create: `.agent/temp` 下的验收日志与复核报告（不入库）

**Interfaces:**
- Consumes: Tasks 1–2 的合并工作树。
- Produces: 是否可并入 main 的证据化结论；不执行实际合并。

- [ ] **Step 1: 准备真实 CSS 对照**

在隔离克隆的同级目录复制一个真实已构建的不同 DSH 插件（至少 `dsh-smooth-stream` 的 package.json 与 lib/client.js），核对复制前后 SHA-256 相同。不得使用本插件另一份 checkout 或假 CSS 文件。

- [ ] **Step 2: 运行最终完整门禁**

在设置 `DSH_SOURCE_CHECKOUT=<ddac96760b>` 后运行 `pnpm verify && pnpm verify:release && pnpm pack:check`，随后运行 pinned drift、lib diff/untracked 与 `git status --short`。预期：全部 exit 0；测试 606+；CSS compared≥1；最终状态受控。

- [ ] **Step 3: 独立只读复核**

向 fresh reviewer 提供 main/review 合并 diff、冲突解决清单和验证日志，重点检查 main 回退、review 修复丢失、rc.1/rc.2 混合、生成物陈旧及假 CSS/类型证据。Critical/Important 必须清零后才能给出可合并结论。

- [ ] **Step 4: 交付验收报告**

报告合并 HEAD、冲突解决、全部命令和计数、needs-ci/needs-runtime 限制。明确“仅隔离验收通过”，实际合并、推送和发布仍等待用户决定。
