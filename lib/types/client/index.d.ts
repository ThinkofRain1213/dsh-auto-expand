import type { Context } from '@deepseek-ai/cordis';
/**
 * 本插件依赖的 cordis 服务。
 *
 * `slots` 是硬依赖（包裹目标 + 设置卡片槽位）。`locale` 与 `configForms`
 * 通过可选注入接入：缺失时插件以默认设置与原始 key 文案工作，而不是整体失效。
 */
export declare const inject: string[];
/**
 * 挂载浏览器半边。
 *
 * 两件事：
 *  1. 包裹三个渲染组件——**核心功能**，只依赖 `slots`，永远挂载；
 *  2. 设置页——**可选功能**，拆成两个互相独立的 inject（见
 *     `installOptionalSettings`）：`configForms` 就绪才接管写入权威，
 *     `locale` 就绪才注册字典与卡片。
 *
 * 旧实现把两者绑在同一个 `inject(['locale', 'configForms'], …)` 里，任何
 * 一个服务晚到/缺失都会连带禁掉另一个。缺任意一个都应让插件以默认值
 * （全开）工作，而**不是**整体失效；禁止 `ready=false` 式禁用。
 *
 * 用 `ctx.inject(deps, cb)` 而不是 `ctx.get()` 判空：`get()` 在 `apply`
 * 时刻读，服务晚到就永久错过；`inject` 没有这个竞态，且子作用域随父 fiber
 * 一起销毁，不需要手动清理。
 * @param ctx - 客户端 context，携带 slot 注册表。
 */
export declare function apply(ctx: Context): void;
