/**
 * 包裹安装逻辑。
 *
 * 刻意与 React 组件实现分离：这里只处理「往 slot entry 上写 component」的
 * 生命周期，自身不 import React。它经 `wrap.ts` 间接依赖回退边界
 * （`wrap-error-boundary.tsx`，需要 React 的 `Component`）；React 是
 * devDependency，因此 `node --test` 仍可直接加载本模块做单测。
 *
 * 背景：插件通过**原地替换 `entry.component`** 接管渲染。这种做法的最大
 * 风险不是渲染本身，而是**所有权**——谁装的、谁该还原、另一个实例（或另一个
 * 插件）后来改过没有。本项目已经踩过一次（见 `spec/P4-ROLLBACK.md`），
 * 这里把所有权规则集中在一处。
 */
import type { ComponentType } from 'react';
import { type StoredEntryLike } from './wrap.ts';
/** `ctx.slots` 的最小形状：只取用到的部分。 */
export interface SlotsService {
    entries(key: string): readonly StoredEntryLike[];
}
/** 本模块需要的客户端 context。 */
export interface WrapperContext {
    readonly slots: SlotsService;
    on(event: 'slots/changed', listener: (key: string) => void): () => void;
}
/** 三个包裹目标各自的组件。 */
export interface WrapperComponents {
    /** `conversation.chat.flow` 的替代组件。 */
    readonly flow: ComponentType<never>;
    /** `conversation.chat.node:assistant-step` 的替代组件。 */
    readonly assistant: ComponentType<never>;
    /** `conversation.chat.node:tool-call` 的包装器工厂。 */
    readonly tool: (inner: ComponentType<never>) => ComponentType<never>;
    /**
     * 新增行的额外包裹目标（`tool.call.toolview` 的本地 state 视图、
     * `conversation.chat.node` 的 context/system-prompt 等、命令子槽）。
     * 缺省时空数组，保持既有三目标调用方兼容。
     */
    readonly extra?: readonly ExtraWrapperTarget[];
}
/** 一条额外包裹目标。 */
export interface ExtraWrapperTarget {
    /** 本目标在安装器内的唯一 id（避免与 flow/assistant/tool 重名）。 */
    readonly id: string;
    /** 目标槽位。 */
    readonly slot: string;
    /** keyed 槽的 key；single 槽不需要。 */
    readonly key?: string;
    /** 包装器工厂；忽略 inner 的直接替换组件也写 `() => component`。 */
    readonly make: (inner: ComponentType<never>) => ComponentType<never>;
}
/** 包裹目标：flow（single slot，无 key）。 */
export declare const FLOW_TARGET: {
    readonly slot: "conversation.chat.flow";
};
/** 包裹目标：assistant-step（keyed slot）。 */
export declare const ASSISTANT_TARGET: {
    readonly slot: "conversation.chat.node";
    readonly key: "assistant-step";
};
/** 包裹目标：tool-call（keyed slot）。 */
export declare const TOOL_TARGET: {
    readonly slot: "conversation.chat.node";
    readonly key: "tool-call";
};
/**
 * 在 slot 变化后重新尝试包裹，直到三个目标都成功。
 *
 * 包裹必须等官方 entry 注册之后才能进行，而插件激活顺序与 slot 注册顺序
 * 没有硬保证，因此这里订阅 `slots/changed` 做重试。每次事件后重新读取
 * `ctx.slots.entries(...)`，因为 entry 数组会在注册变化时被替换。
 * @param ctx - 客户端 context。
 * @param components - 三个目标各自的组件实现。
 * @param tag - 日志前缀。
 * @returns 还原全部包裹并停止监听的函数。
 */
export declare function installWrappers(ctx: WrapperContext, components: WrapperComponents, tag?: string): () => void;
