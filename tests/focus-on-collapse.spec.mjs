/** 自动收起前把组内焦点交给标题，避免官方焦点保护重新展开 body。 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { handoffFocusForAutoCollapse } from '../src/client/flow/focus-on-collapse.ts'

function readAutoGroupSeat() {
  return readFileSync(new URL('../src/client/flow/AutoGroupSeat.tsx', import.meta.url), 'utf8')
}

test('焦点在 body 内：preventScroll 移到标题，官方保护不再 reveal', () => {
  const focused = { name: 'focused-row' }
  const document = { activeElement: focused }
  const body = { contains: element => element === focused }
  const focusCalls = []
  const header = {
    focus(options) {
      focusCalls.push(options)
      document.activeElement = header
    },
  }

  assert.equal(handoffFocusForAutoCollapse(body, header, document), true)
  assert.deepEqual(focusCalls, [{ preventScroll: true }])
  assert.equal(document.activeElement, header)
  assert.equal(body.contains(document.activeElement), false)

  // 与上游 useSearchableHidden 的保护判据一致：焦点已离开，不得重新展开。
  let revealCalls = 0
  if (body.contains(document.activeElement)) revealCalls++
  assert.equal(revealCalls, 0)
})

test('焦点已在 body 外：不移动且返回 false', () => {
  const focused = { name: 'focused-row' }
  const outside = { name: 'outside' }
  const document = { activeElement: outside }
  const body = { contains: element => element === focused }
  const focusCalls = []
  const header = { focus: options => focusCalls.push(options) }

  assert.equal(handoffFocusForAutoCollapse(body, header, document), false)
  assert.equal(document.activeElement, outside)
  assert.deepEqual(focusCalls, [])
})

test('body 或 header 缺失：不移动且返回 false', () => {
  const focused = { name: 'focused-row' }
  const document = { activeElement: focused }
  const body = { contains: element => element === focused }
  const focusCalls = []
  const header = { focus: options => focusCalls.push(options) }

  assert.equal(handoffFocusForAutoCollapse(null, header, document), false)
  assert.equal(handoffFocusForAutoCollapse(body, null, document), false)
  assert.equal(document.activeElement, focused)
  assert.deepEqual(focusCalls, [])
})

test('调用方只在三维自动收起路径交接，且 effect 先于官方 body 隐藏 hook', () => {
  const source = readAutoGroupSeat()
  const handoff = source.indexOf('handoffFocusForAutoCollapse(bodyElementRef.current, titleButtonRef.current)')
  const officialBodyHook = source.indexOf('props.useGroupAction(grouped && !open, reveal)')

  assert.notEqual(handoff, -1)
  assert.notEqual(officialBodyHook, -1)
  assert.ok(handoff < officialBodyHook, '焦点交接 layout effect 必须先注册')
  assert.match(source,
    /if \(controller\.decision\.shouldCollapse && grouped && !open\) \{\s*handoffFocusForAutoCollapse\(bodyElementRef\.current, titleButtonRef\.current\)/)
  assert.equal(source.split('handoffFocusForAutoCollapse(bodyElementRef.current, titleButtonRef.current)').length - 1, 1,
    '手动折叠与 beforematch 不得增加第二条交接路径')
})

test('标题使用明确 ref，body 合并独立 ref 与官方 ref', () => {
  const source = readAutoGroupSeat()

  assert.match(source, /<button ref=\{titleButtonRef\}/)
  assert.match(source, /bodyElementRef\.current = element/)
  assert.match(source, /actionBodyRef as MutableRefObject<HTMLDivElement \| null>/)
  assert.match(source, /<div ref=\{bodyRef\} id=\{bodyId\}/)
  assert.match(source, /useProcessScroll\(actionBodyRef, contentRef, open, grouped\)/)
})
