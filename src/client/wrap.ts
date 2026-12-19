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

import { withInnerFallback } from './wrap-error-boundary.tsx'

/**
 * 本工具读写的 entry 形状。只声明真正用到的字段，避免依赖 slot 包的运行时值
 * （它只能做类型导入，见 tsdown 的 purity 门）。
 */
export interface StoredEntryLike {
  component: unknown
  options: { key?: string }
}

/** 包裹目标：slot 名 + keyed slot 的 key（single slot 省略 key）。 */
export interface WrapTarget {
  readonly slot: string
  readonly key?: string
}

/** 包装器工厂：接收原组件，返回替换它的组件。 */
export type WrapperFactory = (inner: never) => unknown

/**
 * 已包裹的组件 → 它包裹的**原始**组件。
 *
 * 用 Map 而不是 Set：接管一个既有包裹时需要知道该还原成什么。
 */
const wrappedComponents = new WeakMap<object, unknown>()

/**
 * 一条 entry 上的活跃 owner 记录。
 *
 * `wrapper` 是登记时 entry 上生效的包裹组件，`original` 是它最终要还原成的
 * 官方组件。接管既有包裹时 `wrapper` 不变（不二次包裹），但每次调用仍登记
 * 独立记录。
 */
interface OwnerRecord {
  readonly wrapper: unknown
  readonly original: unknown
}

/**
 * entry 对象 → 活跃 owner 栈（末尾为当前 owner）。
 *
 * 为什么是栈而不是单个令牌：插件被重新应用时，新实例可能**先**跑起来、旧
 * 实例的异步销毁**后**才完成，销毁顺序本身也没有保证。单个令牌下，只要
 * 「接管者先销毁」或「先登记者后销毁」，它的还原就会无条件把 component 写回
 * 官方版本，把仍活跃的包裹一起抹掉——表现就是「自动展开突然失效，直到重启」。
 * 栈让任意顺序 dispose 只移除自己的记录，最后一个 owner 离开时才恢复官方组件。
 *
 * 键是 entry **对象身份**：槽位条目被重建时是全新对象，不串旧所有权。
 */
const ownerStacks = new WeakMap<object, OwnerRecord[]>()
/**
 * 从候选组件中筛出可包裹的（函数或 exotic component）。
 * @param value - 待检查的组件值。
 * @returns 是否是可包裹的组件。
 */
export function isWrappable(value: unknown): boolean {
  return typeof value === 'function'
    || (typeof value === 'object' && value !== null && '$$typeof' in value)
}

/**
 * 统一的 component 写入：捕获异常并**读回**确认。
 *
 * 为什么必须读回：ESM/严格模式下写入冻结对象会抛错，而 classic 脚本
 * （非严格模式）下同样的赋值会**静默丢弃**。只 try/catch 会把后者误报成
 * 成功并登记所有权，之后既不会重试、也还原不了。两种模式都以读回为准。
 *
 * @param entry - 目标 entry。
 * @param value - 要写入的组件。
 * @param target - 目标 slot 与 key（仅用于日志）。
 * @param tag - 日志前缀。
 * @param phase - 写入阶段（包裹 / 还原），只影响日志文案。
 * @returns 写入确实生效时为真。
 */
function assignComponent(
  entry: StoredEntryLike,
  value: unknown,
  target: WrapTarget,
  tag: string,
  phase: '包裹' | '还原',
): boolean {
  const label = `${target.slot}${target.key === undefined ? '' : `:${target.key}`}`
  const consequence = phase === '包裹' ? '插件在该位置不生效' : '该位置的包裹未能恢复'
  try {
    entry.component = value
  } catch (error) {
    console.error(`${tag} 无法${phase} ${label} 的 component（entry 可能被冻结），${consequence}`, error)
    return false
  }
  if (entry.component !== value) {
    console.error(`${tag} 无法${phase} ${label} 的 component（写入被静默丢弃，entry 可能被冻结），${consequence}`)
    return false
  }
  return true
}

/**
 * 登记一个 owner。
 * @param entry - 目标 entry。
 * @param record - 新的 owner 记录。
 */
function pushOwner(entry: StoredEntryLike, record: OwnerRecord): void {
  const stack = ownerStacks.get(entry as object) ?? []
  stack.push(record)
  ownerStacks.set(entry as object, stack)
}

/**
 * 释放一个 owner：只移除它自己的记录。
 *
 * 若它正好是当前 owner（栈末尾），回退到**前一个活跃 owner** 的包裹；没有
 * 活跃 owner 时才恢复官方组件。若 component 已被第三方改写，保留第三方写入
 * （与既有语义一致：不覆盖别人的修改）。
 *
 * @param entry - 目标 entry。
 * @param record - 要释放的 owner 记录。
 * @param target - 目标 slot 与 key。
 * @param tag - 日志前缀。
 */
function releaseOwner(
  entry: StoredEntryLike,
  record: OwnerRecord,
  target: WrapTarget,
  tag: string,
): void {
  const stack = ownerStacks.get(entry as object)
  if (stack === undefined) return
  const index = stack.indexOf(record)
  if (index < 0) return

  stack.splice(index, 1)
  if (stack.length === 0) ownerStacks.delete(entry as object)
  // 不是当前 owner：component 仍属于更晚登记的 owner，不需要回退。
  if (index !== stack.length) return
  // 第三方写入优先：只在 component 仍是本 owner 写入的值时回退。
  if (entry.component !== record.wrapper) return
  const previous = stack.length === 0 ? undefined : stack[stack.length - 1]
  assignComponent(entry, previous === undefined ? record.original : previous.wrapper,
    target, tag, '还原')
}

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
export function wrapEntry(
  entries: readonly StoredEntryLike[],
  target: WrapTarget,
  make: WrapperFactory,
  tag: string,
): () => void {
  const entry = entries.find(candidate =>
    target.key === undefined || candidate.options.key === target.key)
  if (entry === undefined) return NOOP

  const current = entry.component

  // 已经是本插件的包裹（来自更早的实例）：接管，而不是再包一层。
  if (wrappedComponents.has(current as object)) {
    const record: OwnerRecord = {
      wrapper: current,
      original: wrappedComponents.get(current as object),
    }
    pushOwner(entry, record)
    return () => releaseOwner(entry, record, target, tag)
  }

  const inner = current
  if (!isWrappable(inner)) {
    console.warn(`${tag} 无法包裹 ${target.slot}${target.key === undefined ? '' : `:${target.key}`}`
      + '：组件不可包裹，插件在该位置不生效')
    return NOOP
  }

  let outer: unknown
  try {
    outer = make(inner as never)
  } catch (error) {
    console.error(`${tag} 构造 ${target.slot} 包装器失败，插件在该位置不生效`, error)
    return NOOP
  }
  if (!isWrappable(outer)) {
    console.error(`${tag} 为 ${target.slot} 构造的包装器不是组件，插件在该位置不生效`)
    return NOOP
  }

  // 最终注册的是「官方 Inner 的一次性回退边界」：插件 outer 渲染失败时用原始
  // props 渲染官方 Inner；官方 Inner 再失败则继续抛给父/官方 Slot 边界，不在
  // 这里重试。所有权记录看到的是这个边界（而不是裸 outer），接管与还原语义
  // 因此保持不变。
  //
  // 边界**构造**也必须留在守卫内：它内部的 `class … extends Component` 在
  // React 降级/不可用时会抛 TypeError，泄漏出去就会打穿整个插件激活（而不是
  // 只让这一个包裹点不生效）。
  let boundary: unknown
  try {
    boundary = withInnerFallback(inner as never, outer as never)
  } catch (error) {
    console.error(`${tag} 构造 ${target.slot} 回退边界失败，插件在该位置不生效`, error)
    return NOOP
  }

  // 初始写入与恢复写入走同一条路径：捕获异常 + 读回。写入未生效就不登记
  // 所有权（否则会卡在「已安装」状态，永不重试）。
  if (!assignComponent(entry, boundary, target, tag, '包裹')) return NOOP

  wrappedComponents.set(boundary as object, inner)
  const record: OwnerRecord = { wrapper: boundary, original: inner }
  pushOwner(entry, record)
  return () => releaseOwner(entry, record, target, tag)
}

/** 空操作。 */
export const NOOP = (): void => {}
