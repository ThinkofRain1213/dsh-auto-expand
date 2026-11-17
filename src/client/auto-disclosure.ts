/**
 * 自动状态 + 手动覆盖的 disclosure。
 *
 * 自动判据只影响仍跟随自动的行；用户一旦手动操作，其 override 会跨自动翻转保留。
 * 只有 resetVersion 变化代表的一次性 reset 才能清除 override。
 *
 * 为什么用派生态而非 useEffect：`useEffect` 会在 reset 后先渲染一帧旧状态，
 * 视觉上是一次闪烁。渲染期 setState 会让 React 立即重跑本组件，不产生额外帧。
 * 这与 `ui-renderer` 的 `useMaybeIncarnation`（scoped-slots.tsx:737-765）同源。
 */
import { useCallback, useState } from 'react'

/** 自动状态 + 手动覆盖的 disclosure。 */
export interface AutoDisclosure {
  /** 当前是否展开。 */
  readonly open: boolean
  /**
   * 当前展开状态是否仍跟随自动状态（即未被用户覆盖）。
   *
   * 用于区分"插件自动展开"与"用户手动展开"：前者需要补滚动定位，
   * 后者必须交给官方 `toggle`，否则已完成的 group 会被强行滚到底部。
   */
  readonly following: boolean
  /** 用户显式设置展开状态。 */
  setOpen(open: boolean): void
  /** 用户切换展开状态。 */
  toggle(): void
}

/**
 * 跟随自动状态的 disclosure，允许用户覆盖，并仅在 reset 代次变化时清除覆盖。
 *
 * @param autoOpen - 当前"应当处于"的自动状态。
 * @param resetVersion - 一次性 reset 代次；只有值变化才清除手动 override。
 * @returns 当前展开状态、是否仍跟随自动，以及用户操作。
 */
export function useAutoDisclosure(autoOpen: boolean, resetVersion = 0): AutoDisclosure {
  // 已观察到的 reset 代次。autoOpen 不在这里：它不能清除用户手动意图。
  const [seenResetVersion, setSeenResetVersion] = useState(resetVersion)
  // 用户覆盖。undefined 表示跟随自动。
  const [override, setOverride] = useState<boolean | undefined>(undefined)

  // 派生态：渲染期检测 reset 并同步。React 的 setState-during-render 会立即
  // 重跑本组件，不产生额外的可见帧；同一代次重复渲染不会再次清除。
  if (resetVersion !== seenResetVersion) {
    setSeenResetVersion(resetVersion)
    setOverride(undefined)
  }

  const open = override ?? autoOpen
  const setOpen = useCallback((next: boolean) => { setOverride(next) }, [])
  const toggle = useCallback(() => {
    // `prev` 可能是 undefined（跟随自动），此时以当前 autoOpen 取反。
    setOverride(prev => !(prev ?? autoOpen))
  }, [autoOpen])

  return { open, following: override === undefined, setOpen, toggle }
}
