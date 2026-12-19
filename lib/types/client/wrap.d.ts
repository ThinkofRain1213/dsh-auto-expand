/**
 * 原地包裹工具。
 *
 * 为什么不是重新注册 slot：`SlotCore.register` 拒绝为已声明的子 slot 再声明一次
 * （`packages/client/ui-slots/src/client/index.ts` 的 "is already declared" 检查，
 * 0.3.0-rc.4 在 :1320；rc.2 在 `src/index.ts`），
 * 而官方 flow entry 已声明 `conversation.chat.node`。不声明 children 就收不到
 * `renderSlot`，也就渲染不了任何行。因此只能改写 `entry.component`：
 * entry 的 children 声明、inject 工厂、locale 与 store 全部保留。
 *
 * 代价：这是未公开 API。所有失败都降级为"插件不生效"，绝不让 DSH 崩溃。
 *
 * ## rc.4 核对（`@deepseek-ai/dsh-client-ui-slots@0.3.0-rc.4`，commit 22a53e17f6）
 *
 * - `StoredEntry`（`ui-slots/src/client/index.ts:900`）仍有可写的 `component`
 *   与 `options.key`；插件只读写这两个字段，`StoredEntryLike` 的最小形状仍成立。
 * - rc.4 为渲染选举新增了 `entriesOfSlot(key)`（`:1430`），但返回的仍是 `rec.entries`
 *   里同一批 entry 对象；渲染器在渲染期直接读 `entry.component`
 *   （`ui-renderer/src/client/scoped-slots.tsx:746/757/838`），
 *   `SlotRegistry.entries(key)`（`ui-renderer/src/client/registry.ts:422`）也仍转发给
 *   `SlotCore.entries(key)`（`:1413`，原始 ledger，含未当选的条目）。
 *   因此原地改写 / 还原 `entry.component` 的包裹机制与 rc.2 完全相同。
 * - `SlotMap` / `LocaleNamespaceMap` 的模块增强目标在 rc.4 迁到 `/client`；
 *   本工具只拿到 `entries` 数组，不涉及类型增强，无需改逻辑。
 */
/**
 * 本工具读写的 entry 形状。只声明真正用到的字段，避免依赖 slot 包的运行时值
 * （它只能做类型导入，见 tsdown 的 purity 门）。
 */
export interface StoredEntryLike {
    component: unknown;
    options: {
        key?: string;
    };
}
/** 包裹目标：slot 名 + keyed slot 的 key（single slot 省略 key）。 */
export interface WrapTarget {
    readonly slot: string;
    readonly key?: string;
}
/** 包装器工厂：接收原组件，返回替换它的组件。 */
export type WrapperFactory = (inner: never) => unknown;
/**
 * 从候选组件中筛出可包裹的（函数或 exotic component）。
 * @param value - 待检查的组件值。
 * @returns 是否是可包裹的组件。
 */
export declare function isWrappable(value: unknown): boolean;
/**
 * 在目标 entry 上原地替换 component。
 *
 * 幂等与所有权：
 *  - 同一 `inner` 不会被**叠加**包裹两次；
 *  - 若 `entry.component` 已经是本插件此前某个实例的包裹，本次调用**接管**
 *    所有权（登记为新的当前 owner）并返回受记录保护的还原函数，而不是返回
 *    NOOP 放任旧实例稍后把包裹撤掉；
 *  - dispose 顺序任意：只有最后一个 owner 离开才恢复官方组件。
 *
 * 安全：entry 不存在、组件不可包裹、赋值被拒或被静默丢弃时都不抛错，只返回
 * NOOP 或记录警告。写入 `entry.component` 的是官方 Inner 的回退边界（见
 * `wrap-error-boundary.tsx`），插件渲染失败时自动退回官方组件。
 *
 * @param entries - 当前 slot 的全部注册项（来自 `ctx.slots.entries(slot)`）。
 * @param target - 目标 slot 与 key。
 * @param make - 包装器工厂。
 * @param tag - 日志前缀，便于定位是哪个包裹点失败。
 * @returns 还原函数；未发生包裹时返回空操作。
 */
export declare function wrapEntry(entries: readonly StoredEntryLike[], target: WrapTarget, make: WrapperFactory, tag: string): () => void;
/** 空操作。 */
export declare const NOOP: () => void;
