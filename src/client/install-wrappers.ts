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
import type { ComponentType } from 'react'
import { NOOP, wrapEntry, type StoredEntryLike } from './wrap.ts'

/** `ctx.slots` 的最小形状：只取用到的部分。 */
export interface SlotsService {
  entries(key: string): readonly StoredEntryLike[]
}

/** 本模块需要的客户端 context。 */
export interface WrapperContext {
  readonly slots: SlotsService
  on(event: 'slots/changed', listener: (key: string) => void): () => void
}

/** 三个包裹目标各自的组件。 */
export interface WrapperComponents {
  /** `conversation.chat.flow` 的替代组件。 */
  readonly flow: ComponentType<never>
  /** `conversation.chat.node:assistant-step` 的替代组件。 */
  readonly assistant: ComponentType<never>
  /** `conversation.chat.node:tool-call` 的包装器工厂。 */
  readonly tool: (inner: ComponentType<never>) => ComponentType<never>
  /**
   * 新增行的额外包裹目标（`tool.call.toolview` 的本地 state 视图、
   * `conversation.chat.node` 的 context/system-prompt 等、命令子槽）。
   * 缺省时空数组，保持既有三目标调用方兼容。
   */
  readonly extra?: readonly ExtraWrapperTarget[]
}

/** 一条额外包裹目标。 */
export interface ExtraWrapperTarget {
  /** 本目标在安装器内的唯一 id（避免与 flow/assistant/tool 重名）。 */
  readonly id: string
  /** 目标槽位。 */
  readonly slot: string
  /** keyed 槽的 key；single 槽不需要。 */
  readonly key?: string
  /** 包装器工厂；忽略 inner 的直接替换组件也写 `() => component`。 */
  readonly make: (inner: ComponentType<never>) => ComponentType<never>
}

/** 包裹目标：flow（single slot，无 key）。 */
export const FLOW_TARGET = { slot: 'conversation.chat.flow' } as const

/** 包裹目标：assistant-step（keyed slot）。 */
export const ASSISTANT_TARGET = { slot: 'conversation.chat.node', key: 'assistant-step' } as const

/** 包裹目标：tool-call（keyed slot）。 */
export const TOOL_TARGET = { slot: 'conversation.chat.node', key: 'tool-call' } as const

/** 一条已安装记录：当前 entry 对象、写后组件与还原闭包。 */
interface InstalledRecord {
  readonly entry: StoredEntryLike
  readonly component: unknown
  readonly restore: () => void
}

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
export function installWrappers(
  ctx: WrapperContext,
  components: WrapperComponents,
  tag = '[dsh-auto-expand]',
): () => void {
  /**
   * 已安装记录：target id → 当前 entry、写后组件与还原闭包。
   *
   * 不能用一个只增不减的 `done` 集合：槽位条目可能被重建（新对象、组件回到
   * 官方实现），那时必须释放旧闭包并重新包裹；否则 `slots/changed` 来了也会
   * 被当成「已完成」跳过，自动展开静默失效。
   *
   * 按 target 管理当前 restore：替换/重建时释放旧闭包，避免旧 entry 的
   * 所有者记录无限累积。
   */
  const installed = new Map<string, InstalledRecord>()

  /**
   * Step 0 诊断：`tool-call` 包裹的生效报告只打印一次。
   *
   * 为什么需要它：`wrapEntry` 在 entry 不存在、组件不可包裹、或 entry 被
   * 上游冻结时，都会**静默**降级为 NOOP（刻意设计——绝不让 DSH 崩溃）。
   * 但这意味着「插件不生效」与「官方行为」在真机上一模一样。
   *
   * 注意：它**只控制日志**。每次 `sync` 都必须重新 attempt tool，否则 tool
   * 条目单独重建后永远不会再被包裹（日志标志把重试一起短路了）。
   */
  let toolReportDone = false

  /**
   * 释放一条安装记录（best-effort）。
   * @param record - 要释放的记录。
   */
  const release = (record: InstalledRecord): void => {
    try {
      record.restore()
    } catch (error) {
      // 单个目标的还原失败不能阻断其余目标的清理。
      console.error(`${tag} 释放包裹失败（继续清理其余目标）`, error)
    }
  }

  /**
   * 尝试包裹一个目标。
   * @param id - 去重标识。
   * @param target - slot 名与可选 key。
   * @param make - 包装器工厂。
   * @returns 该目标是否已包裹（本次成功，或此前已成功）。
   */
  const attempt = (
    id: string,
    target: { slot: string; key?: string },
    make: (inner: ComponentType<never>) => ComponentType<never>,
  ): boolean => {
    const entries = ctx.slots.entries(target.slot)
    const entry = entries.find(candidate =>
      target.key === undefined || candidate.options.key === target.key)
    if (entry === undefined) return false

    const record = installed.get(id)
    // 同一条 entry 且组件仍是本插件写入的那个：已经装好，无需动作。
    if (record !== undefined && record.entry === entry && record.component === entry.component) {
      return true
    }

    // 条目被重建或组件被改写：旧闭包已经不对应任何活跃包裹，先释放再重装。
    if (record !== undefined) {
      release(record)
      installed.delete(id)
    }

    const restore = wrapEntry(entries, target, make as never, tag)
    if (restore === NOOP) return false
    installed.set(id, { entry, component: entry.component, restore })
    return true
  }

  const sync = (): void => {
    attempt('flow', FLOW_TARGET, () => components.flow)
    attempt('assistant', ASSISTANT_TARGET, () => components.assistant)
    // 每次 sync 都 attempt tool；日志标志只控制日志，不能反过来压掉重试。
    const toolWrapped = attempt('tool', TOOL_TARGET, components.tool)
    if (toolWrapped && !toolReportDone) {
      toolReportDone = true
      console.info(`${tag} tool-call 包裹已生效（Step 0 诊断：未出现此行即表示包裹被静默降级）`)
    }
    for (const target of components.extra ?? []) {
      attempt(target.id, { slot: target.slot, ...target.key === undefined ? {} : { key: target.key } }, target.make)
    }
  }

  sync()
  // `tool-call` 与 `assistant-step` 同属 `conversation.chat.node`；额外目标可能
  // 位于 `tool.call.toolview`、`conversation.chat.commandview` 等子槽，必须一并
  // 监听它们的 slots/changed，否则晚注册/重建的官方 entry 永远补不上包裹。
  const retrySlots = new Set([
    FLOW_TARGET.slot,
    ASSISTANT_TARGET.slot,
    ...(components.extra ?? []).map(target => target.slot),
  ])
  const off = ctx.on('slots/changed', (key: string) => {
    if (retrySlots.has(key)) sync()
  })

  return () => {
    off()
    // 最终清理逐条 best-effort：单个目标还原失败不能阻断其余目标。
    for (const record of installed.values()) release(record)
    installed.clear()
  }
}
