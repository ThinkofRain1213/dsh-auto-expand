/**
 * 官方声明兼容性夹具（**不是**干净消费者）。
 *
 * 这个程序同时加载：
 *
 *  1. `@deepseek-ai/dsh-client-ui-plugin-manager/client` 的**真实官方声明**
 *     （`PluginConfigViewProps` 与它自己那份 `plugins.bundle.config` 的
 *     `SlotMap` 增强）；
 *  2. 本仓库 `src/client/contract/slot-declarations.ts` 的 `SlotMap` 增强。
 *
 * 两者在同一个 `@deepseek-ai/dsh-client-ui-slots/client` 命名空间里合并。若本仓库还
 * 保留**空接口镜像**（历史实现），两处 `owner` 的类型不同 —— TypeScript 会报
 * TS2717「Subsequent property declarations must have the same type」。改用官方
 * `import type` 后两处指向**同一个符号**，合并合法。
 *
 * ## 为什么这个程序允许失败、而 `index.ts` 不允许
 *
 * 官方 `ui-plugin-manager` 发布的声明图引用了约 50 个**没有随包发布**的
 * devDependency（`@deepseek-ai/dsh-api-remotes/client` 还会继续拖入
 * `/types` 子路径包，以及 `mdast` / `lexical` / `@shikijs/langs` 等第三方）。
 * `skipLibCheck:false` 下这些必然 TS2307，属于上游声明打包缺陷。
 *
 * 把这几百个包塞进 devDependencies 能让这里变绿，但真实消费者只装
 * `dependencies` + `peerDependencies`，仍然会红 —— 那是**假绿**。因此本程序
 * 的判据是：
 *
 *  - **TS2717 必须为零**（镜像回归）；
 *  - **任何诊断都不得来自本仓库的文件**（`src/**` 或 `lib/types/**`）；
 *  - 上游诊断只记录、不判失败（由报告如实统计）。
 */
import type { PluginConfigViewProps } from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'

/** 官方 `PluginConfigViewProps` 必须能单独解析。 */
export type OfficialConfigView = PluginConfigViewProps

/**
 * `plugins.bundle.config` 的 `PropsRuntime` 必须能解析 —— 它依赖两处
 * `SlotMap` 增强合并成功（TS2717 的判据）。
 */
export type MergedSlotRuntime = PropsRuntime<'plugins.bundle.config'>
