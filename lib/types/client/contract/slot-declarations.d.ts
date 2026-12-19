/**
 * 本插件用到的外部槽位声明。
 *
 * 克隆自 `ui-plugin-manager:slot-contract.ts` 的 `plugins.bundle.config`
 * 槽位声明（只摘取一个槽位）。上游：
 * `@deepseek-ai/dsh-client-ui-plugin-manager@0.2.2-rc.1`，commit 66491b05e3。
 *
 * `plugins.bundle.config` 由 `@deepseek-ai/dsh-client-ui-plugin-manager`
 * 通过 declaration merging 合并进 `SlotMap`。这个槽位的 `owner` 是官方
 * `PluginConfigViewProps`。
 *
 * ## 为什么是 type-only 导入官方类型，而不是本地镜像
 *
 * 这里曾经声明过一个**空接口** `PluginConfigViewProps {}` 作为镜像，理由是
 * 「本插件只用 `PropsRuntime` 的组合约束，不需要 `form` 字段」。那是一次
 * 发布缺陷：两处 `declare module` 增强在同一个程序里合并时，TypeScript 要求
 * 同名属性类型**完全相同**，于是
 *
 *     TS2717: Subsequent property declarations must have the same type.
 *     Property 'plugins.bundle.config' must be of type
 *     '{ …; owner: PluginConfigViewProps; }',
 *     but here has type '{ …; owner: PluginConfigViewProps; }'.
 *
 * 报错信息里的两个类型**渲染成同一个名字**——因为它们是两个不同的符号。
 * `pnpm typecheck` 用 `skipLibCheck: true`，而 TS2717 被归到 `.d.ts` 的第二次
 * 声明上，于是本地永远绿；只有在 `skipLibCheck: false` 的干净消费者里才暴露。
 *
 * 现在 `PluginConfigViewProps` 就是官方那个符号（type-only 导入，构建后完全
 * 擦除），两处声明指向同一类型，合并合法。`SlotMap` 增强本身保留：即使某个
 * 消费者只加载本包的声明，`PropsRuntime<'plugins.bundle.config'>` 仍然可解析。
 *
 * **维护要点**：`@deepseek-ai/dsh-client-ui-plugin-manager` 同时是
 * devDependency（构建与夹具用）与 peerDependency（运行时由 shell 提供）。
 * 升级上游时 `kind`/`scope`/`owner` 三件套必须逐字同步
 * （`tests/type-consumer.spec.mjs` 与 `tests/contract-consistency.spec.mjs`
 * 一起守住）。
 */
import type { PluginConfigViewProps } from '@deepseek-ai/dsh-client-ui-plugin-manager/client';
declare module '@deepseek-ai/dsh-client-ui-slots' {
    interface SlotMap {
        /**
         * 某个 bundle 自己的配置区，按 bundle 包名分派，渲染在该 bundle 页面上
         * 「描述」与「包含的组件」之间（仅 `view: 'page'`）。
         *
         * 上游定义：`ui-plugin-manager/src/client/slot-contract.ts`。
         */
        'plugins.bundle.config': {
            kind: 'keyed';
            scope: 'root';
            owner: PluginConfigViewProps;
        };
    }
}
