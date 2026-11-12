/**
 * 干净消费者夹具（公开入口）。
 *
 * 这里是**只用包名**的消费者视角：`import … from 'dsh-auto-expand'` 与
 * `'dsh-auto-expand/client'`，与真实用户写的一模一样。它由
 * `scripts/check-type-consumer.mjs` 用 `skipLibCheck:false` 编译。
 *
 * ## 为什么这份夹具必须存在
 *
 * `package.json` 的 `types` 曾经指向 `./src/index.ts`。那让消费者直接编译
 * **源码**：相对导入带 `.ts`/`.tsx` 扩展名（TS5097，需要
 * `allowImportingTsExtensions`）与 `*.module.css`（TS2307，需要仓库里的
 * 通配声明）。两者都是本仓库内部的便利设置，任何真实消费者都不会打开。
 *
 * 现在 `types` 指向生成的 `lib/types/**`，所以这份夹具能编译通过本身就证明：
 *
 *  - 发布的声明产物存在且自洽（相对导入能解析、没有 `.ts` 扩展名）；
 *  - 声明图里引用的每个外部包都在 `dependencies` / `peerDependencies` 里
 *    （由 `tests/type-consumer.spec.mjs` 单独断言，避免「靠 devDependencies
 *    才装得上」的假绿）；
 *  - 公开类型面（Host 设置 schema 与浏览器挂载入口）在没有
 *    `allowImportingTsExtensions`、没有仓库 tsconfig 继承的情况下可用。
 *
 * ## 这里**不**导入的东西
 *
 * 官方 `@deepseek-ai/dsh-client-ui-plugin-manager/client` 的声明图会拖入
 * `@deepseek-ai/dsh-api-remotes/client` 等约 50 个**未随包发布**的
 * devDependency（`mdast`、`lexical`、`@shikijs/langs` …），`skipLibCheck:false`
 * 下必然 TS2307。那是上游声明打包缺陷，不是本插件的公开类型面；把这几百个包
 * 装进来只会制造「真实消费者（只装 prod+peer）仍然红」的假绿。官方声明的
 * 兼容性由 `official-compat.ts` 单独覆盖（那里允许上游诊断，只对本仓库文件
 * 与 TS2717 失败）。
 */

import type {
  AutoExpandSettings,
  CollapseTiming,
  Config,
  InspectButtonHideScope,
} from 'dsh-auto-expand'
import { apply as applyClient, inject } from 'dsh-auto-expand/client'

/** Host 设置 schema 的类型面。 */
export type ConsumerConfig = Config

/** 持久化设置的类型面（浏览器与 Host 共享）。 */
export type ConsumerSettings = AutoExpandSettings

/** 收起时机的取值集合。 */
export type ConsumerTiming = CollapseTiming

/** 「查看」按钮隐藏范围的取值集合。 */
export type ConsumerInspectScope = InspectButtonHideScope

/** 浏览器半边的公开入口：`apply` 与 `inject` 都必须带类型。 */
export const consumerEntry = { applyClient, inject }
