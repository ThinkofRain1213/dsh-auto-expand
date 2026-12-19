/**
 * 组内手动展开行登记源，以及思考行和工具行共用的登记 disclosure。
 *
 * 只有 `open && !following` 是手动展开行。登记更新在 layout effect 中进行，
 * 卸载注销放在另一个 layout effect 的 cleanup 中，避免状态更新先删后加造成瞬时归零。
 */
import { useContext, useId, useLayoutEffect, useState } from 'react'
import { useAutoDisclosure, type AutoDisclosure } from './auto-disclosure.ts'
import { GroupOpenContext, type RegisterGroupRow } from './group-open-context.ts'

/** 可订阅的手动展开行数量源。 */
export interface ManualRowRegistry {
  /** 订阅数量变化；返回取消订阅函数。 */
  subscribe(listener: () => void): () => void
  /** 当前手动展开行数量；数值在未变化时保持稳定。 */
  getSnapshot(): number
  /** 更新或注销一行。 */
  registerRow: RegisterGroupRow
}

/** 创建一份按组隔离的手动展开行登记源。 */
export function createManualRowRegistry(): ManualRowRegistry {
  const rows = new Map<string, { readonly open: boolean; readonly following: boolean }>()
  const listeners = new Set<() => void>()
  let manualOpenCount = 0

  const refresh = () => {
    let next = 0
    for (const state of rows.values()) {
      if (state.open && !state.following) next += 1
    }
    if (next === manualOpenCount) return
    manualOpenCount = next
    for (const listener of [...listeners]) listener()
  }

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    getSnapshot() {
      return manualOpenCount
    },
    registerRow(id, state) {
      if (state === null) rows.delete(id)
      else rows.set(id, state)
      refresh()
    },
  }
}

/**
 * 把两种 reset 合并为单调递增的代次：组级收敛代次与外层 Turn 的官方 reset。
 *
 * 不能简单相加：两个来源相互独立，且组切换时组级代次可能降低，可能恰好抵消
 * 外层版本的变化。这里记住两者上一组取值，任一变化就递增一次组合代次。
 */
function useCompositeResetVersion(groupResetVersion: number, turnResetVersion: number): number {
  const [seen, setSeen] = useState({ groupResetVersion, turnResetVersion })
  const [combined, setCombined] = useState(0)
  if (seen.groupResetVersion !== groupResetVersion || seen.turnResetVersion !== turnResetVersion) {
    setSeen({ groupResetVersion, turnResetVersion })
    setCombined(combined + 1)
  }
  return combined
}

/**
 * 使用当前组的 reset 代次，并在 committed render 后登记本行的手动意图。
 *
 * 同时接收外层 Turn 的官方 reset 版本：两者任一变化都只清空一次手动 override，
 * 然后按当前自动判据重新派生（主线的手动意图语义；`autoOpen` 翻转本身不清覆盖）。
 *
 * @param autoOpen - 行级原有自动判据的结果。
 * @param turnResetVersion - 外层 Turn 的官方 `disclosureReset` 版本，缺省为 0。
 * @returns 与原 disclosure 相同的展开状态和手动操作。
 */
export function useRegisteredAutoDisclosure(autoOpen: boolean, turnResetVersion = 0): AutoDisclosure {
  const { registerRow, rowResetVersion } = useContext(GroupOpenContext)
  const resetVersion = useCompositeResetVersion(rowResetVersion, turnResetVersion)
  const disclosure = useAutoDisclosure(autoOpen, resetVersion)
  const id = useId()
  const { open, following } = disclosure

  // 更新只写当前状态，不以 null 作为 effect cleanup；数量不变时登记源不会通知。
  useLayoutEffect(() => {
    registerRow?.(id, { open, following })
  }, [id, open, following, registerRow])

  // 注销是独立的生命周期语义，不能混入上方更新 effect 的 cleanup。
  useLayoutEffect(() => () => {
    registerRow?.(id, null)
  }, [id, registerRow])

  return disclosure
}
