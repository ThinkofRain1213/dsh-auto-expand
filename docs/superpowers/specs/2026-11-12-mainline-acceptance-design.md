# 主线 rc.2 合并验收设计

## 目标

在不修改 `main`、不推送、不发布的前提下，把 `main@c1fafd2`（0.3.2 / DSH rc.2）与 `review-repair` 的全部修复在隔离克隆中合并，并证明合并结果可以进入主线验收。

## 已确认事实

- 分支基点为 `cbc9eac`；main 已新增 rc.2 源码、样式、依赖与漂移记录变更。
- 隔离合并预演产生 5 个冲突：`package.json`、`pnpm-lock.yaml`、`scripts/check-drift.mjs`、`spec/upstream.json`、`lib/client.js.map`。
- `AutoGroupSeat.tsx` 可自动合并；main 的 `RunningProcessActivity`、context 图标和 reasoning 间距修改必须保留。
- 当前 main 为 0.3.2，review 分支为 0.3.1。最终集成版本保持 main 的 0.3.2，不回退。

## 方案选择

### 已选：统一 rc.2 后验收

保留 main 的 0.3.2 与全部 rc.2 源码改动，将 8 个上游包和相应开发依赖统一到 `0.2.2-rc.2`。使用精确 `ddac96760b` checkout 运行受控 `record-upstream`，重建锁文件、JS、map 和 declarations，再运行完整门禁。

优点：与主线现状一致，所有新漂移检查都在真实目标版本上验证，不产生混合 rc.1/rc.2 的不可发布记录。

### 备选但未选：只提交冲突报告

保留 rc.1 分支并停止，不宣称可合并。用户已选择继续统一 rc.2 验收。

## 实施约束

- 所有写入只发生在 `.agent/temp` 的隔离克隆和本分支的验收文档；不直接修改 main，不修改 DSH 上游。
- 冲突解决以 main 的版本为基准，不能掩盖或删除 review 分支的任何修复。
- `spec/upstream.json` 只能由受控 record 生成，禁止手工编造哈希。
- 锁文件与生成物由正常 pnpm/build 产生；连续构建后必须无差异。
- 若 rc.2 漂移暴露本插件源码不兼容，先添加会失败的证明，再做最小插件修复；不得替上游修问题。
- 缺 `configForms` 默认开启、owner 栈、错误边界、传输失败对账、CSS compared>0 等既有裁决不得回退。

## 验收门禁

1. 合并冲突全部解决，无冲突标记，保留 main 的 rc.2 源码与样式。
2. 精确 `ddac96760b` 的 8 包/44 来源漂移检查通过。
3. 完整 `pnpm verify`、606+ 测试、smoke、真实不同插件 CSS 对照、49+ 声明检查通过。
4. `verify:release`、`pack:check`、第二次构建、lib diff/untracked 检查通过。
5. 独立只读复核确认没有 main 回退、review 修复丢失、虚假类型/发布/CSS 证据。
6. 最终只报告“隔离合并结果是否通过验收”；实际合并、推送和发布仍由用户另行决定。
