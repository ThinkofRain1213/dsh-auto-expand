/**
 * 自动收起前把 body 内的焦点交给组标题，避免官方隐藏保护重新展开 body。
 *
 * @param body - 即将自动收起的组 body。
 * @param header - 接收焦点的组标题按钮。
 * @param document - 元素所属文档；测试可注入最小 fake document。
 * @param followsAuto - 是否仍跟随自动状态；官方或手动关闭必须为 `false`，不得抢官方 reveal。
 * @returns 焦点原本位于 body 内并已交给标题时返回 `true`。
 */
export function handoffFocusForAutoCollapse(
  body: HTMLElement | null,
  header: HTMLElement | null,
  document: Document = globalThis.document,
  followsAuto = true,
): boolean {
  if (!followsAuto || body === null || header === null) return false
  const activeElement = document.activeElement
  if (activeElement === null || !body.contains(activeElement)) return false
  header.focus({ preventScroll: true })
  return true
}
