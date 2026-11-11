/**
 * 外层 Turn 的 disclosure 重置版本，供内层行（思考行、工具行）订阅。
 *
 * ## 为什么需要这条通道
 *
 * 官方 `ChatNodeSeat` 在 process 被隐藏且正在收起时递增 `disclosureReset`，
 * 官方 `useDisclosure` 检测版本变化即重置（`ChatNodeSeat.tsx:115-124`）。
 * 本插件把内层行的 disclosure 换成了 `useAutoDisclosure`，若不订阅这个版本，
 * 用户手动展开的思考/工具行在整轮折叠再展开后**不会**回到官方的折叠态。
 *
 * 这是真实语义缺口，不是有意差异：官方的 reset 是给「临时展开」兜底的，
 * 那个上下文消失后状态本就该复位。
 *
 * ## 为什么用 Context 而不是 props
 *
 * 官方的 `UseDisclosure` 契约是**无参调用**（`contract/slots.ts:133`），
 * `AutoReasoningRow` 与 `useAutoToolDisclosure` 都深埋在官方组件树里，拿不到
 * 调用它的那一行的任何数据。Context 是在不克隆官方组件的前提下，把版本送到
 * 两处的唯一通道。
 *
 * 配额与语义：
 * - `resetVersion` 变化清空**所有**人工 override（手动展开与手动收起，不区分
 *   来源），随后按**当前** `autoOpen` 重新派生；
 * - 无 Provider 时版本恒为 `0`：没有外层 Turn 座位就不会有官方 reset，
 *   内层行保持 `useAutoDisclosure` 原有的「autoOpen 变化才清覆盖」语义。
 *
 * ## 为什么默认值是 `undefined`
 *
 * `SnapshotStore` 由官方 `@deepseek-ai/dsh-client-store` 提供，而该包的引擎
 * 依赖（`zustand`）只在宿主侧可用；测试进程加载不到它（见
 * `tests/disclosure-reset.spec.mjs` 的替身说明）。因此本模块只做**类型**导入，
 * 运行时不需要任何包即可工作。
 */
import { createContext, useContext, useSyncExternalStore } from 'react'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'

/**
 * 外层 Turn 的 disclosure 重置版本存储。
 *
 * `AutoNodeSeat` 把自己已有的 `disclosureReset` 放进 Provider；两条内层链路
 * 通过 {@link useDisclosureResetVersion} 订阅。
 */
export const DisclosureResetContext = createContext<SnapshotStore<number> | undefined>(undefined)

/** 无 Provider 时的订阅：永不通知。 */
function subscribeNothing(): () => void {
  return () => {}
}

/** 无 Provider 时的版本读取。 */
function readZero(): number {
  return 0
}

/**
 * 订阅当前外层 Turn 的 disclosure 重置版本。
 *
 * 版本变化会触发订阅组件重渲染；`useAutoDisclosure(autoOpen, resetVersion)`
 * 据此清空人工覆盖并按当前 `autoOpen` 重新派生。
 * @returns 当前重置版本；无外层座位时为 `0`。
 */
export function useDisclosureResetVersion(): number {
  const store = useContext(DisclosureResetContext)
  return useSyncExternalStore(
    store?.subscribe ?? subscribeNothing,
    store?.getSnapshot ?? readZero,
    store?.getSnapshot ?? readZero,
  )
}
