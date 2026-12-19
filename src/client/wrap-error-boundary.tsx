/**
 * 插件包裹层的一次性错误回退边界。
 *
 * 为什么需要它：`wrapEntry` 用插件组件**原地替换**官方 `entry.component`。
 * 一旦插件自身的渲染代码抛错（例如上游数据结构变化、hook 抛错），官方 Slot
 * 的错误边界会把整行/整组替换成空——表现为「这一行凭空消失」。包裹层应当
 * 在**首次**失败时退回官方组件，让用户至少看到官方渲染结果。
 *
 * 契约：
 *  - 成功路径：原样渲染插件 `outer`，不增加任何行为；
 *  - 首次失败：用**原始 props** 渲染官方 `inner`。插件自己的 `useDisclosure`、
 *    `inspectCall`、`ToolRowContext` 都在 `outer` 子树内，不会进入回退分支；
 *  - 回退是**一次性**（latch）的：失败后即使 props 变化也不再尝试 `outer`。
 *    官方 `inner` 若再次失败，错误直接抛给更上层（官方 Slot）边界——本组件
 *    不重试、不伪装成可恢复，也不替上游修其自身异常；
 *  - 失败本身记录一次错误日志（与 `wrapEntry` 其余降级一致）。
 *
 * 该边界由 `wrapEntry` 在**最终**写入 `entry.component` 之前套上，因此 Task 1
 * 的 owner 记录看到的 `wrapper` 就是这个边界，接管/还原语义不受影响。
 */
import { Component, type ComponentType, type ErrorInfo, type ReactNode } from 'react'

/** 日志前缀；与 `wrapEntry` 的 tag 无关，边界本身不接收 tag。 */
const TAG = '[dsh-auto-expand]'

/**
 * 边界自身接收的 props：就是官方/插件组件原本收到的 slot props。
 *
 * 不能把 `inner` / `outer` 放进 props——那样它们会被透传给渲染出的组件。
 */
type SlotProps = Record<string, unknown>

/** 边界状态：只记录「是否已经回退过」。 */
interface BoundaryState {
  readonly failed: boolean
}

/**
 * 用官方 `inner` 作为插件 `outer` 的一次性错误回退。
 *
 * 返回一个**新的** class 组件：每个包裹点各自一份，避免不同 slot 之间共享
 * 错误状态。返回类型保持 `ComponentType<never>`，与 `wrapEntry` 的
 * `WrapperFactory` 契约一致（调用方无需了解 props 形状）。
 *
 * @param inner - 官方组件（回退目标）。
 * @param outer - 插件组件（正常渲染目标）。
 * @returns 先渲染 `outer`、失败后渲染 `inner` 的边界组件。
 */
export function withInnerFallback(
  inner: ComponentType<never>,
  outer: ComponentType<never>,
): ComponentType<never> {
  // `ComponentType<never>` 无法直接用于 JSX 展开 props，这里收窄成实际 props 形状。
  const Inner = inner as unknown as ComponentType<SlotProps>
  const Outer = outer as unknown as ComponentType<SlotProps>

  class InnerFallbackBoundary extends Component<SlotProps, BoundaryState> {
    override state: BoundaryState = { failed: false }

    static getDerivedStateFromError(): BoundaryState {
      return { failed: true }
    }

    override componentDidCatch(error: Error, info: ErrorInfo): void {
      console.error(`${TAG} 插件包裹层渲染失败，已回退官方组件`, error, info.componentStack)
    }

    override render(): ReactNode {
      // 回退分支只渲染官方 Inner 并原样传 slot props；插件自己的 hook 与
      // context 在 Outer 子树内，不会泄漏进回退渲染。
      return this.state.failed
        ? <Inner {...this.props} />
        : <Outer {...this.props} />
    }
  }

  return InnerFallbackBoundary as unknown as ComponentType<never>
}
