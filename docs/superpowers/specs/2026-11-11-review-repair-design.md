# dsh-auto-expand 全量审查修复设计（已批准）

- 日期：2026-11-11
- 基线：`cbc9eacc451593d2bb68cbead7e0986a62fa4494`
- 目标版本：DSH `>=0.2.2-rc.1 <0.2.3`
- 正式位置：`docs/superpowers/specs/2026-11-11-review-repair-design.md`
- 批准说明：用户批准隔离修复路线，并进一步明确 configForms 缺失必须保留插件默认开启行为。
- 依据：旧人工报告、验证底稿、旧 OCR 52 条、默认 OCR 正式 123 条/原始 124 条、五份分域核验报告及主会话跨域裁决。

## 1. 意图与成功标准

把审查中已证明属于**本插件引入或本插件组合方式引入**的问题，按共同根因修成可回归验证的实现，而不是逐条迎合 OCR 建议。成功意味着：每个生产修复都有先失败的真实行为测试；现有公开默认行为不被无意改变；全部项目门禁重新通过；剩余上游限制与未复现项被明确记录，不宣称“全部评论清零”。

## 2. 目标

1. 修复包裹重试、重叠所有权、写回读回、恢复清理与渲染降级。
2. 修复思考/工具 disclosure reset、preparing 门、result remount 坐标及组级坐标回退（后者先证明触发场景）。
3. 修复组关闭首帧高度、滚动挂载/取消、设置异步写入与启动接管。
4. 修复本插件组合引入的思考空包装和宿主注入降级问题。
5. 修复设置卡的非法草稿、保存反馈、可访问名称、数值边界与设置同步维护缺口。
6. 加固本项目的漂移、构建、打包、发布和公开类型契约。
7. 用真实实现/真实消费方测试替代本次缺陷对应的副本和弱断言。

## 3. 非目标与反目标

- 不修改 DSH 上游仓库，不替上游修上游自身缺陷，不设计跨仓 API。
- 不为了“全量”而修复所有评论：驳回项、纯风格、无现网影响的未来假设、与本次无关的重复测试清理不进入生产改动。
- 不改变四个收起时机、默认设置、历史行为、100% 高度公式和“不重新注册 slot”的总体架构。
- 不擅自给高度百分比增加任意产品上界；只拒绝非有限、负数或派生乘法会产生非有限 CSS 数值的输入。
- 不把 `ctx.emit('slots/changed')`、生成 declarations 或单纯补文档冒充完整技术修复。
- 不大规模引入新框架。测试优先使用现有 `node:test`、React 18 对应的轻量 test renderer 和可控宿主桩。
- 不发布、不推送、不提 PR/issue，不在 `main` 上直接实施产品修复。

## 4. 约束与已决定事项

1. **只修插件问题。** 克隆上游的实现只保留插件功能所需差异；`useCalendarDay`、`pending-bubbles`、`use-scroll-follow` 等继承风险不在本次修。
2. **历史行为以 README 为准。** 用户已明确选择：历史 Turn 折叠再展开后，内层思考和工具恢复官方折叠；同步更正 `spec/ARCHITECTURE.md` 的旧“有意差异”。
3. **I-06 暂记上游限制。** 当前上游只有私有 `markDirty` 能递增 SlotRecord.version。此项目不新增上游 API，也不以更深的私有记录 hack 代替；其余包裹修复照做，文档明确“已挂载 Outlet 的即时重读依赖上游正式通知能力”。
4. **M-3 驳回，不改实现。** 上游 ToolRow/QuestionToolRow/BashRow 的 inspect 按钮仅在实际 open 的内容分支渲染；现有 `autoOpen` 与人工覆盖组合没有审查所述可见错误。无需 per-row expanded 或 ToolRow 克隆。
5. **设置以官方 ConfigForm 为写入权威。** 利用其串行 queue、writeGeneration 和 recover/subscription，不在插件里用第二份整份快照回滚与之竞争。
6. **缺失记录与损坏记录分开。** 首次缺失仍遵循既有初始化/无 checkout 跳过契约；损坏、截断、不可读必须失败。
7. **受控升级保留。** `drift:record` 遇到清单版本与 live 不一致时不得先写再警告；必须先失败并要求维护者显式更新期望版本，之后才能记录。
8. **证据边界保留。** 静态确认不写成真机复现；D092 等未复现项先写场景测试，无法证明触发则不强行修改。
9. **缺设置服务不关闭插件。** 用户最终明确：configForms 缺失保留默认开启行为；不得引入 ready=false、缺服务禁用或超时后禁用。I-10 仅拆注入耦合，晚到窗口作为限制记录。

## 5. 方案比较与选择

### 方案 A：本仓保守全量（已选择）

只修插件内可落地根因，保留 I-06 上游限制和继承风险。优点是边界清楚、所有改动可在本仓验证；代价是 Slot 即时通知不能声称完整解决。

### 方案 B：跨仓契约全量（否决）

先给 DSH 增加 Slot 替换和 per-row inspect API，再改插件。用户明确不允许替上游修问题，且 M-3 已被渲染证据驳回，因此没有必要。

### 方案 C：Important 快速包（否决）

只修旧 14 项和发布阻断项，速度较快，但会留下 D099 所有权、默认 OCR 新发现的真实插件问题及失效门禁，不符合本次完整接收后修复的目标。

## 6. 详细设计

### 6.1 包裹、所有权与降级（W1）

涉及 I-01、I-07、I-08、D099、D098、D100、D101。

- `attempt('tool', …)` 每次 `sync` 都执行；一次日志标志只控制日志。
- 初始写入与恢复写入都通过同一安全 helper：捕获异常、写后读回；初始写入不是目标 outer 就返回 NOOP，不登记成功。
- 用 per-entry 活跃所有者栈/等价记录替代单 token：接管登记当前 wrapper 与原组件；任意顺序 dispose 只移除自己的记录；销毁当前 owner 时恢复前一个活跃 owner，没有才恢复官方。entry 重建不串旧所有权。
- installer 按 target 管理当前 restore，替换/重建时释放旧闭包；最终 dispose 逐条 best-effort，单个失败不阻断其余目标。
- flow/assistant 的 `make` 捕获官方 Inner；三个目标外层都有 latch 错误边界。插件侧子树首次失败时用**原始 props**回退官方 Inner：tool 回退不传插件的 useDisclosure、inspectCall 或 ToolRowContext。若异常本就来自官方 Inner，第二次失败必须重新抛给官方 Slot 错误边界，不伪装成可恢复、不重试循环，也不替上游修其自身异常。
- 删除测试/类型不需要的 SlotsService 冗余成员；压力测试在活跃期间断言包裹不变量，而非只在全部销毁后断言。
- I-06 只记录限制，不发明私有上游写法和虚假“立即生效”保证。

### 6.2 Disclosure reset（W2）

涉及 I-02。

- `useAutoDisclosure(autoOpen, resetVersion?)` 保留 autoOpen 变化清 override 的现有语义；resetVersion 变化也清**所有**人工 override（含手动展开与手动收起，不区分来源），并按当前 autoOpen 派生。这是用户选择的官方历史 reset 行为；README 的“手动后不再干预”补充此外层官方 reset 例外。
- `AutoNodeSeat` 已递增的 disclosureReset 通过 React context/等价只读通道提供给 assistant 与 tool 两条路径。
- `AutoReasoningRow` 和 `useAutoToolDisclosure` 都订阅同一版本；隐藏不卸载时也能 reset。
- 测试使用生产 hook，覆盖 autoOpen 翻转、resetVersion 翻转、人工 override 清除和 callback 闭包，不再以内联副本代替。

### 6.3 工具坐标与展开（W3）

涉及 I-03、I-04、D092、D117、D093。

- `started === false` 是四个时机共享的否决门，不只用于 next-call。
- `toolStarted` 对合法 start/result 保持原义，对未知 phase 不 fail-open 为已开始。
- 行级 step 优先使用 `node.location.kind === 'step'` 的稳定坐标，start 字段作回退；result remount 不得写成 0。未知 step 按现有未知态 fail-open，而非误判非最新。
- 移除渲染期写 ref 的 step 记忆方式；若确需保存，使用提交后 effect 与 `liveStep ?? remembered` 的语义。
- 组级 latestStep 先写 start→result 序列测试：优先从 location 恢复成员坐标。若特殊成员结构仍导致计算回退，再用按 `groupKey` 重置的渲染期派生 state/reducer 保存历史最大值（不在渲染期写 ref）；未知计算不降低已知值，全部未知仍 fail-open。组件重挂载不虚构历史值，从当前可证明坐标重新派生，宁可保守展开。
- 查看按钮保持现实现，新增一条基于上游 open 渲染契约的回归说明/测试，防止再次把 prop 表象当可见缺陷。

### 6.4 Flow、关闭高度、滚动与 assistant 组合（W4）

涉及 I-05、I-11、L008、D106、D107。

- 组关闭高度**不发明 transitionend/定时器信号**。完全复用官方 `shownCap/closingCap` 生命周期：shownCap 有定义时记录最后实际 height style；shownCap 变为 undefined（正在关闭）时使用 closingHeight；下一次 shownCap 有定义（重新展开、平铺或手动操作）时按当前设置重算并替换。关闭后的隐藏期不依赖撤销定时器，卸载/重建自然丢弃旧值，reduced-motion 与无动画路径相同。总开关关闭的关闭首帧保留旧样式，下一次展开回官方；历史组手动展开不会被旧自定义高度污染。覆盖 unlimited、50%、100% 和总开关关闭。
- body 使用 callback ref/等价实际挂载信号，让首帧 null、members 后就绪会重新建立 ResizeObserver 和定位；`interrupt()` 与无效 body 分支清 initialPosition。
- 执行真实 `useProcessScroll` 与 `AutoGroupSeat` 接线测试，覆盖 initialize→用户输入→后续 resize 不执行旧 jump。
- signature-only 思考只修插件组合判据：在创建 ProcessReasoning 前调用现有 `reasoningText(block.text).trim()`，空结果不产生包装；不改克隆的 reasoningText 来修上游。
- AutoAssistantNodeView 的 Hook 调用恒定顺序；用子组件/稳定适配器处理可选 contextMenu，校验返回值、fileMentions 和 resolveFilePath，正常宿主透传不变。

### 6.5 设置写入、启动与设置卡（W5）

涉及 I-09、I-10、D095、D102、L001、L014、L015、L035、L036、L037、L049、D002 等。

- 乐观写入只负责立即投影；官方 form.set 的 recovery/subscription 负责成功/失败后的权威对账，移除整份 previous 二次回滚。用 stateful fake form 证明 A 失败/B 成功、外部 sync、同字段、form 替换和异常路径。
- configForms 接管独立注入，不与 locale 捆绑；仅缺 locale 时持久化设置仍工作。**用户最新裁决（取代先前回官方选择）**：configForms 缺失时保留插件默认行为，不设置 `ready=false` 的无限期禁用，也不用超时猜测永久缺失。晚到服务窗口内默认值可能先生效的风险保留为已知限制；本任务不宣称已消除，文档与该默认契约保持一致。
- sync 使用共享字段键/浅比较，避免新增字段忘记扩展等值链；补 Host↔Client 三高度默认值、全量 locale key parity 和 Host apply 生命周期测试。
- configForms.get 使用真实设置泛型，去掉 `Record<string,boolean>` 与双重断言。
- 非法草稿失焦后保留草稿与错误；修正后合法提交。下拉 accessible name 包含行标题与当前值。
- 集中 `applySetting` await 结果，失败以卡片内可访问 status/alert 提示，不静默。
- 高度解析/schema/纯函数共享“非负、有限、派生乘法有限”判据；NaN、Infinity、1e308 等不产生非法 CSS，也不引入任意 1000/10000 产品上界。**兼容性裁决（取代早先的严格 Host schema 决定）**：Host schema 在激活期宽容解析存量值，不得用 `z.transform` / `z.ValidationError` / `z.number().min(0)` 拒绝 `NaN`、`±Infinity`、`1e308`——Loader 会在 `apply` 之前抛错，把用户锁在设置页外，连改成 100 的修复入口都没有；新的非法高度写入由 `setAutoExpandSetting` 在乐观投影之前拒绝；共享 UI 草稿判定与 `groupHeight()` 渲染兜底保证存量值不生成非法 CSS。已知代价：绕过客户端直接写 Host 文档仍可存入非法值，但该字段不生效，插件照常激活且可编辑。
- 锁定数字行的 hint 使用 dimmed 色，同时保持 invalid 红字语义。未来空 Section 等纯维护假设和嵌套三元风格不单独改造。
- X-02 重置/blur 与 X-03 锁定菜单先写事件顺序测试，复现才修；未复现不扩大范围。

### 6.6 漂移、构建与记录（W6）

涉及 I-12、D011、D013–D040 中属于本项目的真实门禁缺口。

- manifest 补齐插件实际依赖的 ui-tool、ui-slots、ui-settings、ui-plugin-manager、ui-primitives 及 `slot-declarations.ts` 等来源；比较完整 `local + kind + sources` 身份。
- 校验 alias、source 格式和相对路径，所有读取失败显式聚合；缺包/live 不可读不得静默。
- readRecord 区分 missing/invalid；invalid 非零失败，missing 保持现有契约。writeRecord 同目录临时文件 + rename 原子替换。
- record-upstream 先收集版本不匹配，存在时不写文件并非零退出；HEAD 用 git 真实解析以支持 worktree，无法取得时失败而非回退固定历史 commit。
- 显式 `--upstream` 成功/失败都不回退环境；缺值显式错误。
- semver helper 保留零依赖但完整处理项目所用比较符、prerelease 与 `~` 下界；clean/dirty 都检查 live peer，并纳入失败决策。
- check-pack 修缺失文件聚合、exports target/条件形状、平台实现内联与 bare/node: builtin 检测；CSS 隔离以 compared=0 为 inconclusive 非零，不受控 I/O 给受控诊断。
- normalize sourcemap 只改 sources，不改 sourcesContent/可执行字符串；当前无消费者的 `.cts` 支持和纯构建风格不做。
- smoke 构造真实 entry/stateful form，验证包裹、重建、恢复、订阅与清理；未知导出不再由万能 Proxy 静默通过。

### 6.7 发布与公开类型（W7）

涉及 I-13、I-14、D120–D123、V1/V2/V3。

- publish 使用包级全局 concurrency；稳定版且严格高于 registry latest 才更新 latest，旧稳定版失败，prerelease 不写 latest（拒绝或明确非 latest 通道，实施时取最小拒绝策略）。同版本重跑保持幂等。
- release 在 verify 后执行 pack:check、逐文件 tracked 断言、`git diff --exit-code -- lib/` 和 untracked 检查；发布的是与 tag committed lib 一致的工作树。
- verify-release 对 `.gitignore`/locale 等 I/O 失败给聚合错误，不直接 ENOENT 堆栈。
- 所有 GitHub Actions 固定到经只读查询确认的完整 SHA，保留版本注释；publish 的 OIDC/provenance 不变。validate 并发按分支身份去重且不误取消 fork PR。
- 生成 `lib/types` declarations，package types 指向产物而非 src；解决官方 PluginConfigViewProps 兼容，并补齐公开类型图实际需要的 peer/type 依赖。生成声明本身不作为缺依赖的掩饰。
- 官方 `PluginConfigViewProps` 的真实来源固定为 `@deepseek-ai/dsh-client-ui-plugin-manager@0.2.2-rc.1`：加入 devDependencies 供构建/夹具使用，并按公开类型图需要加入对应 peer 范围 `>=0.2.2-rc.1 <0.2.3`；不得再用空接口镜像冒充。其他公开类型依赖同样按实际引用处理。
- 新建干净消费者夹具：只装生产/peer 依赖，同时加载上述真实官方声明，`skipLibCheck:false` 下 `tsc --noEmit` 通过，覆盖 TS2307/TS2717 和 `.ts` 扩展导入问题。

## 7. 测试策略

1. 每个生产缺陷先写会红测试，记录预期失败，再写最小实现；每个任务同时跑相关测试与项目全套测试。
2. 保持 `node:test`。为生产 hook/组件测试添加与 React 18.3.1 对齐的轻量 `react-test-renderer` 开发依赖（如实施前证明现有依赖足够则不添加）；用 `createNodeMock`、可控 ResizeObserver 和 stateful form，不把静态源码字符串当行为证明。
3. 浏览器几何、真实 SlotOutlet 版本通知、D092 特殊加载窗口、X-02/X-03 事件顺序没有可靠证据时，明确标 needs-runtime，不声称修复。
4. 测试质量只围绕本次缺陷与失效门禁加固；不追求把 51 个测试维护评论全部改成独立项目。

## 8. Builder 检查闭环

独立 builder 提出的六个阻塞问题已处理：

1. 关闭高度改为复用 `shownCap/closingCap`，不再依赖不存在的统一过渡结束信号。
2. 回退使用原始官方 props；官方 Inner 自身第二次失败继续抛给上游 Slot，不承诺替上游降级。
3. 用户最终明确：configForms 缺失时保留插件默认开启行为，不能变成插件关闭；只拆注入耦合，晚到窗口风险如实保留。
4. 官方类型来源固定为 `ui-plugin-manager@0.2.2-rc.1` 的 dev + peer 契约，并由干净消费者验证。
5. reset 清所有人工 override，这是用户选择的官方历史行为，不区分 override 来源。
6. 组级坐标优先 location；确需单调回退时按 groupKey 派生 state，重挂载不虚构历史。

## 9. 实施单元与顺序

1. 隔离工作区、依赖/基线与测试运行器准备。
2. W1 所有权、重试、读回、恢复与闭包管理。
3. W1 Inner 错误边界与 I-06 限制文档。
4. W2 disclosure reset 与真实 hook 测试。
5. W3 preparing、稳定 step 与组级场景。
6. W4 关闭高度。
7. W4 滚动生命周期。
8. W4 signature-only 与宿主注入降级。
9. W5 设置写入与启动解耦。
10. W5 设置卡、数值、同步、locales 与 Host 生命周期。
11. W6 manifest、记录、semver 与 peer。
12. W6 pack、CSS 隔离、normalize 与 smoke。
13. W7 发布工作流与 release 门禁。
14. W7 公开 declarations 与干净消费者。
15. 文档同步、全量验证、最终独立整体审查。

每个单元独立提交、独立规格/质量复核；实现子代理不并行写同一工作区。跨单元共享接口先在计划中锁定。

## 10. 最终验证

至少执行：

- `pnpm typecheck`
- `pnpm test`（含所有新增回归）
- `pnpm smoke`
- `pnpm verify:css-isolation`
- `pnpm verify:release`
- `pnpm pack:check`
- 精确上游 `66491b05e3` / `dsh-v0.2.2-rc.1` 的 `pnpm drift`
- 干净消费者类型测试
- 受控的发布脚本静态/模拟测试，不真实发布

构建后 Git diff 只包含预期源码、测试、文档、配置与重新生成的提交产物；最终报告逐项说明已修、驳回、上游限制、needs-runtime 和验证证据。
