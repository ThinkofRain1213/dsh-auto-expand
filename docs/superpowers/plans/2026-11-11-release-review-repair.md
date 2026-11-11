# Release And Contract Review Repair Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复本项目的漂移、构建、打包、发布和公开类型门禁，使失败能够真实阻断错误产物。

**Architecture:** 漂移记录比较完整来源身份，所有门禁 fail closed（首次缺失/无 checkout 的既有跳过除外）。发布使用包级锁与真实 semver 通道保护；类型从独立 declaration 构建发布，并由干净消费者验证。

**Tech Stack:** Node 26 ESM scripts、TypeScript 5.9 declarations、pnpm、GitHub Actions、node:test、现有 tsdown/schemastery。

**Spec:** `docs/superpowers/specs/2026-11-11-review-repair-design.md`

## Global Constraints

- 只修本插件的脚本、配置和公开契约；不得修改 DSH 上游仓库或替上游修缺陷。
- 上游基线保持 `66491b05e3` / `dsh-v0.2.2-rc.1`；受控升级仍可执行，但不得静默写错配记录。
- 首次缺失记录/无 checkout 保持现有初始化或跳过契约；损坏、截断、不可读必须失败。
- configForms 缺失保留插件默认开启行为，本计划不得引入运行时 ready 禁用。
- 不真实发布、不推送、不提 PR/issue；registry 查询只用于受控测试或未来 CI，不在本任务执行 npm publish。
- 所有生产修复先写并运行会红测试；每项任务跑相关测试和 `pnpm test`，提交前跑 `pnpm typecheck`。

## Review Focus

- 损坏/缺失记录、worktree `.git` 文件和显式错误 checkout：不得伪造 commit 或静默跳过，Tasks 1–2 固定。
- prerelease、旧稳定版、同版本重跑与未发布包：latest 只能前进，Task 5 固定。
- 缺 lib、通配 exports、条件/null target、bare Node builtin、平台实现内联：check-pack 必须聚合失败而非假绿/崩溃，Task 3 固定。
- 无 sibling CSS、空 slots、万能 Proxy 和 map 中可执行字符串：门禁不得空转或误改，Tasks 3–4 固定。
- 官方声明先加载且 `skipLibCheck:false`、仅生产/peer 依赖：公开类型不得 TS2307/TS2717，Task 6 固定。

---

### Task 1: 漂移清单与完整来源身份

**Files:**
- Modify: `scripts/upstream-manifest.mjs`
- Modify: `scripts/check-drift.mjs`
- Modify: `src/client/contract/slot-declarations.ts`（只调整来源注释，不改类型）
- Test: `tests/drift-manifest.spec.mjs`
- Create: `tests/drift-identity.spec.mjs`

**Interfaces:**
- Consumes: 精确上游 `66491b05e3` 快照和现有 PACKAGES/ENTRIES。
- Produces: 完整 `local + kind + sources` 身份比较；补齐 ui-tool/ui-slots/ui-settings/ui-plugin-manager/ui-primitives 来源。

- [ ] **Step 1: 写失败清单与身份测试**

仅改 sources、kind、增删来源都必须 stale；slot-declarations 未登记必须失败；未知 alias、原型键、绝对路径、`..`、无冒号 source 必须受控失败。测试不得硬编码旧 15 阈值或只认两个包。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/drift-manifest.spec.mjs tests/drift-identity.spec.mjs`
Expected: 当前 local-only 比较与缺包/路径校验按预期失败。

- [ ] **Step 3: 实现清单和身份修复**

补齐实际插件依赖来源，规范化身份比较，检查 record 包缺项/live 不可读和 hash 错误。本任务不改 upstream.json；由 Task 2 用受控 record 流程更新，不手工伪造哈希。

- [ ] **Step 4: 验证**

Run: targeted 测试、`pnpm test && pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 5: Commit**

```bash
git add scripts/upstream-manifest.mjs scripts/check-drift.mjs spec/upstream.json src/client/contract/slot-declarations.ts tests/drift-manifest.spec.mjs tests/drift-identity.spec.mjs
git commit -m "fix: 补齐漂移来源与身份检查"
```

### Task 2: 记录 I/O、HEAD、checkout 与 semver/peer

**Files:**
- Create: `scripts/semver.mjs`
- Modify: `scripts/upstream-io.mjs`
- Modify: `scripts/record-upstream.mjs`
- Modify: `scripts/check-drift.mjs`
- Modify: `spec/upstream.json`（通过本任务受控 record 流程更新）
- Test: `tests/contract-consistency.spec.mjs`
- Create: `tests/upstream-io.spec.mjs`
- Create: `tests/check-drift.spec.mjs`
- Create: `tests/semver.spec.mjs`

**Interfaces:**
- Consumes: Task 1 的完整 manifest。
- Produces: `compareVersions(a, b): -1|0|1`、`satisfiesSimple(version, range): boolean`；record read 区分 missing/invalid；`readHeadCommit` 支持 worktree；Task 5 复用 `compareVersions`。

- [ ] **Step 1: 写失败反例**

覆盖 rc.0/rc.1、精确 prerelease、`~1.2.3` 对 1.2.0/1.2.4；坏 JSON exit 1、缺失保持既有契约；版本错配不写文件；`.git` 文件 worktree 正确 HEAD；显式无效 --upstream 不回退环境；clean/dirty 都检查 live peer；原子写失败保留旧记录。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/upstream-io.spec.mjs tests/check-drift.spec.mjs tests/semver.spec.mjs tests/contract-consistency.spec.mjs`
Expected: prerelease/tilde、坏基线、HEAD 伪造、版本错配先写和 peer 跳过按预期失败。

- [ ] **Step 3: 实现零依赖 semver 与安全 I/O**

完整处理项目使用的比较符/prerelease/tilde。readRecord 区分 missing/invalid；writeRecord 同目录临时文件+rename；版本错配先失败不写；HEAD 用真实 git 解析，失败不回落固定 commit；显式 checkout 优先级与缺值报错。随后用该受控流程更新 Task 1 的 upstream.json，并纳入本任务提交。

- [ ] **Step 4: 验证**

Run: targeted 测试、`pnpm test && pnpm typecheck`
Expected: 全部通过。

- [ ] **Step 5: Commit**

```bash
git add scripts/semver.mjs scripts/upstream-io.mjs scripts/record-upstream.mjs scripts/check-drift.mjs spec/upstream.json tests/upstream-io.spec.mjs tests/check-drift.spec.mjs tests/semver.spec.mjs tests/contract-consistency.spec.mjs
git commit -m "fix: 加固上游记录与版本门禁"
```

### Task 3: check-pack 与 CSS 隔离反假绿

**Files:**
- Modify: `scripts/check-pack.mjs`
- Modify: `scripts/verify-css-isolation.mjs`
- Modify: `scripts/verify-release.mjs`（只加入本任务需要的 lib 文件存在/tracked 精确断言）
- Test: `tests/contract-consistency.spec.mjs`
- Create: `tests/check-pack.spec.mjs`
- Create: `tests/css-isolation.spec.mjs`
- Create: `tests/verify-release.spec.mjs`

**Interfaces:**
- Consumes: Tasks 1–2 的发布元数据。
- Produces: 递归 exports string target 检查、平台实现/bare+node: builtin 检查、CSS compared>0 门禁、当前两个 JS 与其 maps 的精确 tracked 断言；Task 6 再扩展 lib/types。

- [ ] **Step 1: 写失败门禁夹具**

缺 lib/index.js 聚合失败不 ENOENT；通配 target typo、null/嵌套条件受控失败；内联 ui-slots、`require("fs")`/`require("fs/promises")` 必须失败；无 sibling/全部 skip 非零；只跟踪一个 lib 或缺 .gitignore/locale 时给聚合错误。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/check-pack.spec.mjs tests/css-isolation.spec.mjs tests/verify-release.spec.mjs tests/contract-consistency.spec.mjs`
Expected: 当前假绿、崩溃和 tracked.length>0 按预期失败。

- [ ] **Step 3: 实现聚合检查**

使用 `node:module.builtinModules`、递归 exports target 和平台模块正向/反向断言；CSS compared 计数与受控 I/O；verify-release 逐文件 tracked，类型产物在 Task 6 完成后纳入。

- [ ] **Step 4: 验证**

Run: targeted 测试、`pnpm test && pnpm typecheck && pnpm verify:css-isolation`
Expected: 全部通过。

- [ ] **Step 5: Commit**

```bash
git add scripts/check-pack.mjs scripts/verify-css-isolation.mjs scripts/verify-release.mjs tests/check-pack.spec.mjs tests/css-isolation.spec.mjs tests/verify-release.spec.mjs tests/contract-consistency.spec.mjs
git commit -m "fix: 阻止打包与 CSS 门禁假绿"
```

### Task 4: sourcemap 与真实 smoke 路径

**Files:**
- Modify: `scripts/normalize-bundle.mjs`
- Modify: `scripts/smoke-client.mjs`
- Create: `tests/normalize-bundle.spec.mjs`
- Create: `tests/smoke-client.spec.mjs`

**Interfaces:**
- Consumes: Task 1 的包裹生命周期和 Task 3 的产物检查。
- Produces: map 仅规范化 sources；smoke 使用真实 flow/assistant/tool entries 与 stateful form，未知导出显式失败。

- [ ] **Step 1: 写失败夹具**

map sourcesContent 中 pnpm 路径字符串不得变化；slots 从空到 entry 重建必须包裹/恢复；form subscribe/set 必须驱动快照和 cleanup；未知平台导出和第二份平台实现必须失败。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/normalize-bundle.spec.mjs tests/smoke-client.spec.mjs`
Expected: 全局替换、空 entries、无状态 form、万能 Proxy 按预期失败。

- [ ] **Step 3: 实现最小 smoke 与 map 修复**

map 解析 JSON 后只处理 sources；smoke 使用显式导出 map、真实 entry/stateful form，并断言平台实现未内联。不得为通过 smoke 放宽生产纯度门。

- [ ] **Step 4: 验证**

Run: targeted 测试、`pnpm test && pnpm typecheck && pnpm smoke`
Expected: 全部通过。

- [ ] **Step 5: Commit**

```bash
git add scripts/normalize-bundle.mjs scripts/smoke-client.mjs tests/normalize-bundle.spec.mjs tests/smoke-client.spec.mjs
git commit -m "fix: 让 sourcemap 与客户端 smoke 检查真实路径"
```

### Task 5: 发布通道与 committed-lib 一致性

**Files:**
- Create: `scripts/publish-channel.mjs`
- Modify: `.github/workflows/publish.yml`
- Modify: `.github/workflows/validate.yml`
- Modify: `scripts/verify-release.mjs`
- Create: `tests/publish-channel.spec.mjs`
- Create: `tests/publish-contract.spec.mjs`
- Modify: `tests/verify-release.spec.mjs`

**Interfaces:**
- Consumes: Task 2 的 `compareVersions` 与 Task 3 的 pack/tracked 检查。
- Produces: `assertPublishChannel(version: string, currentLatest: string | undefined): 'latest'`；稳定且严格更新才允许 latest，prerelease/旧版失败，未发布包允许稳定首发。

- [ ] **Step 1: 写失败发布矩阵**

latest=1.0.0 时 1.0.1 允许、0.9.0 失败、1.0.0-beta.1 失败、空 latest 允许；同版本由既有幂等跳过处理。静态断言包级 concurrency、publish 前 pack:check、git diff/untracked lib 门禁、所有 actions 为完整 40 位 SHA、validate 分支去重不误伤 fork。

- [ ] **Step 2: 运行测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/publish-channel.spec.mjs tests/publish-contract.spec.mjs tests/verify-release.spec.mjs`
Expected: 当前按 tag 锁、无条件 latest、publish 缺 diff 和可变 action tag 按预期失败。

- [ ] **Step 3: 实现发布保护与 workflow 门禁**

publish 使用包级锁；读取 registry dist-tags.latest 后调用 publish-channel；旧版/预发布拒绝。verify 后运行 pack:check 和 committed/untracked lib 检查。通过只读 `gh api` 查询并固定 actions 完整 SHA，保留版本注释；不改 OIDC/provenance，不执行发布。

- [ ] **Step 4: 验证**

Run: targeted 测试、`pnpm test && pnpm typecheck && pnpm verify:release && pnpm pack:check`
Expected: 全部通过，构建后 lib 差异受控。

- [ ] **Step 5: Commit**

```bash
git add scripts/publish-channel.mjs .github/workflows/publish.yml .github/workflows/validate.yml scripts/verify-release.mjs tests/publish-channel.spec.mjs tests/publish-contract.spec.mjs tests/verify-release.spec.mjs
git commit -m "fix: 加固发布通道与产物一致性"
```

### Task 6: 公开 declarations 与干净消费者

**Files:**
- Create: `tsconfig.types.json`
- Modify: `package.json`
- Modify: `pnpm-lock.yaml`
- Modify: `tsdown.config.ts`（仅确需 declaration 路径/构建集成时）
- Modify: `scripts/verify-release.mjs`
- Modify: `src/client/contract/slot-declarations.ts`
- Create: `scripts/check-type-consumer.mjs`
- Create: `tests/fixtures/type-consumer/index.ts`
- Create: `tests/fixtures/type-consumer/tsconfig.json`
- Create: `tests/type-consumer.spec.mjs`
- Generated: `lib/types/**`

**Interfaces:**
- Consumes: Task 5 的发布门禁。
- Produces: `build:types = tsc -p tsconfig.types.json`；输出 `lib/types/index.d.ts` 与 `lib/types/client/index.d.ts`；package types 指向它们；官方 `PluginConfigViewProps` 来自 `ui-plugin-manager@0.2.2-rc.1`。

- [ ] **Step 1: 写失败消费者夹具**

夹具同时加载本包与官方声明，`skipLibCheck:false`，覆盖根/client 导入。先证明当前 src 类型入口产生 TS2307/TS2717 或相对 `.ts` 扩展解析问题；记录实际缺失依赖，不凭空添加全部上游包。

- [ ] **Step 2: 运行消费者测试确认红**

Run: `node --import ./scripts/ts-transform.mjs --test tests/type-consumer.spec.mjs`
Expected: 当前公开类型图至少一个已确认类型错误。

- [ ] **Step 3: 实现 declaration 构建与依赖收缩**

`tsconfig.types.json` 设置 `noEmit:false`、`emitDeclarationOnly:true`、`declarationDir:"lib/types"`、`rewriteRelativeImportExtensions:true`。将 build:types 接入 build；types/exports 指向产物。用官方 type-only PluginConfigViewProps 替换空镜像；添加其 devDependency `0.2.2-rc.1` 与必要 peer 范围 `>=0.2.2-rc.1 <0.2.3`，其他 peer 仅按实际声明引用添加。

- [ ] **Step 4: 验证**

Run: `pnpm build:types && node --import ./scripts/ts-transform.mjs --test tests/type-consumer.spec.mjs && pnpm test && pnpm typecheck && pnpm verify:release && pnpm pack:check`
Expected: 干净消费者和全部门禁通过，发布包含 lib/types 且 tracked 精确。

- [ ] **Step 5: Commit**

```bash
git add tsconfig.types.json package.json pnpm-lock.yaml tsdown.config.ts src/client/contract/slot-declarations.ts scripts/check-type-consumer.mjs scripts/verify-release.mjs tests/fixtures/type-consumer tests/type-consumer.spec.mjs lib/types
git commit -m "fix: 发布自洽的公开类型声明"
```

## Release Completion Gate

- [ ] 全部 6 个任务均有独立干净复核，未解决的 Critical/Important 为零。
- [ ] `pnpm typecheck && pnpm test && pnpm smoke && pnpm verify:css-isolation && pnpm verify:release && pnpm pack:check` 全部通过。
- [ ] 精确 `66491b05e3` / `dsh-v0.2.2-rc.1` 的 `pnpm drift` 通过；受控记录过程没有写错配版本。
- [ ] 干净消费者 `skipLibCheck:false` 通过；发布模拟矩阵通过；未执行真实发布。
- [ ] `lib/`、maps 与 `lib/types/` 均为预期生成物且 git 状态受控，最终 diff 经主会话审查。
