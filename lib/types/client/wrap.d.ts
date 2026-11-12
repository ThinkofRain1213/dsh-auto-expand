/**
 * 原地包裹工具。
 *
 * 为什么不是重新注册 slot：`SlotCore.register` 拒绝为已声明的子 slot 再声明一次
 * （`packages/client/ui-slots/src/index.ts` 的 "is already declared" 检查），
 * 而官方 flow entry 已声明 `conversation.chat.node`。不声明 children 就收不到
 * `renderSlot`，也就渲染不了任何行。因此只能改写 `entry.component`：
 * entry 的 children 声明、inject 工厂、locale 与 store 全部保留。
 *
 * 代价：这是未公开 API。所有失败都降级为"插件不生效"，绝不让 DSH 崩溃。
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
