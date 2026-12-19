/** 自动收起前把组内焦点交给标题，避免官方焦点保护重新展开 body。 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createElement, useEffect, useLayoutEffect } from 'react'
import TestRenderer from 'react-test-renderer'
import { useAutoDisclosure } from '../src/client/auto-disclosure.ts'
import { handoffFocusForAutoCollapse } from '../src/client/flow/focus-on-collapse.ts'
import { useGroupCollapseController } from '../src/client/flow/use-group-collapse.ts'

const { act, create } = TestRenderer
globalThis.IS_REACT_ACT_ENVIRONMENT = true

function readAutoGroupSeat() {
  return readFileSync(new URL('../src/client/flow/AutoGroupSeat.tsx', import.meta.url), 'utf8')
}

function createFocusDom() {
  const focused = { name: 'focused-row' }
  const outside = { name: 'outside' }
  const document = { activeElement: focused }
  const body = { contains: element => element === focused }
  const focusCalls = []
  const header = {
    focus(options) {
      focusCalls.push(options)
      document.activeElement = header
    },
  }
  return { focused, outside, document, body, header, focusCalls }
}

const DEFAULT_INPUT = {
  timing: 'group',
  condition: 'always',
  manualRowPolicy: 'collapse',
  groupAutoExpand: true,
  groupClosed: false,
  turnClosed: false,
  bodyWindowOpen: true,
}

function FocusFlowProbe({ input, outerHidden, dom, onRender, onReveal }) {
  const controller = useGroupCollapseController(input)
  const group = useAutoDisclosure(controller.autoOpen, controller.groupResetVersion)

  // 与 AutoGroupSeat 的 outerHidden 被动副作用一致：它走手动 setOpen，不是自动 reset。
  useEffect(() => {
    if (outerHidden) group.setOpen(false)
  }, [outerHidden, group.setOpen])

  // 探针只复刻调用顺序；交接本身与 disclosure/reset 全部使用生产实现。
  useLayoutEffect(() => {
    if (controller.decision.shouldCollapse && !group.open) {
      handoffFocusForAutoCollapse(dom.body, dom.header, dom.document, group.following)
    }
  }, [controller.decision.shouldCollapse, group.open, group.following, dom])

  // 后注册的官方 body 保护：焦点仍在 body 内时必须 reveal。
  useLayoutEffect(() => {
    if (!group.open && dom.body.contains(dom.document.activeElement)) {
      onReveal()
      group.setOpen(true)
    }
  }, [group.open, group.setOpen, dom, onReveal])

  onRender({ controller, group })
  return null
}

function mountFocusFlow(t) {
  const dom = createFocusDom()
  let current
  let renderer
  let mounted = true
  let input = { ...DEFAULT_INPUT }
  let outerHidden = false
  let revealCalls = 0
  const onRender = next => { current = next }
  const onReveal = () => { revealCalls++ }
  const element = () => createElement(FocusFlowProbe, { input, outerHidden, dom, onRender, onReveal })

  act(() => { renderer = create(element()) })
  const unmount = () => {
    if (!mounted) return
    mounted = false
    act(() => { renderer.unmount() })
  }
  t.after(unmount)

  return {
    dom,
    get value() { return current },
    get revealCalls() { return revealCalls },
    render(next) {
      input = { ...input, ...next }
      act(() => { renderer.update(element()) })
    },
    setGroupOpen(next) { act(() => { current.group.setOpen(next) }) },
    hideOuter() {
      outerHidden = true
      act(() => { renderer.update(element()) })
    },
  }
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

  assert.equal(handoffFocusForAutoCollapse(body, header, document, true), true)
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

  assert.equal(handoffFocusForAutoCollapse(body, header, document, true), false)
  assert.equal(document.activeElement, outside)
  assert.deepEqual(focusCalls, [])
})

test('body 或 header 缺失：不移动且返回 false', () => {
  const focused = { name: 'focused-row' }
  const document = { activeElement: focused }
  const body = { contains: element => element === focused }
  const focusCalls = []
  const header = { focus: options => focusCalls.push(options) }

  assert.equal(handoffFocusForAutoCollapse(null, header, document, true), false)
  assert.equal(handoffFocusForAutoCollapse(body, null, document, true), false)
  assert.equal(document.activeElement, focused)
  assert.deepEqual(focusCalls, [])
})

test('shouldCollapse 且 open=false 但 followsAuto=false：不交接，官方 reveal 不被屏蔽', () => {
  const dom = createFocusDom()

  assert.equal(handoffFocusForAutoCollapse(dom.body, dom.header, dom.document, false), false)
  assert.equal(dom.document.activeElement, dom.focused)
  assert.deepEqual(dom.focusCalls, [])

  let revealCalls = 0
  if (dom.body.contains(dom.document.activeElement)) revealCalls++
  assert.equal(revealCalls, 1)
})

test('真正自动 reset 后 followsAuto=true：交接焦点且官方 reveal 不触发', (t) => {
  const flow = mountFocusFlow(t)
  flow.render({ groupClosed: true })

  assert.equal(flow.value.controller.decision.shouldCollapse, true)
  assert.equal(flow.value.group.open, false)
  assert.equal(flow.value.group.following, true)
  assert.equal(flow.dom.document.activeElement, flow.dom.header)
  assert.deepEqual(flow.dom.focusCalls, [{ preventScroll: true }])
  assert.equal(flow.revealCalls, 0)
})

for (const source of ['manual', 'outerHidden']) {
  test(`${source} 关闭保持 followsAuto=false：不抢先交接，官方 reveal 正常执行`, (t) => {
    const flow = mountFocusFlow(t)
    flow.render({ groupClosed: true })
    flow.setGroupOpen(true)
    flow.dom.document.activeElement = flow.dom.focused
    flow.dom.focusCalls.length = 0

    if (source === 'manual') flow.setGroupOpen(false)
    else flow.hideOuter()

    assert.equal(flow.value.controller.decision.shouldCollapse, true)
    assert.equal(flow.value.group.following, false)
    assert.equal(flow.value.group.open, true, '官方 reveal 应重新展开')
    assert.equal(flow.dom.document.activeElement, flow.dom.focused)
    assert.deepEqual(flow.dom.focusCalls, [])
    assert.equal(flow.revealCalls, 1)
  })
}

test('调用方只在跟随自动的三维收起路径交接，且 effect 先于官方 body 隐藏 hook', () => {
  const source = readAutoGroupSeat()
  const call = 'handoffFocusForAutoCollapse(bodyElementRef.current, titleButtonRef.current, globalThis.document, followsAuto)'
  const handoff = source.indexOf(call)
  const officialBodyHook = source.indexOf('props.useGroupAction(grouped && !open, reveal)')

  assert.notEqual(handoff, -1)
  assert.notEqual(officialBodyHook, -1)
  assert.ok(handoff < officialBodyHook, '焦点交接 layout effect 必须先注册')
  assert.match(source,
    /if \(controller\.decision\.shouldCollapse && grouped && !open && followsAuto\) \{/)
  assert.match(source, /\}, \[controller\.decision\.shouldCollapse, grouped, open, followsAuto\]\)/,
    'followsAuto 必须参与 layout effect 依赖')
  assert.equal(source.split(call).length - 1, 1,
    '手动折叠与 beforematch 不得增加第二条交接路径')
})

test('标题使用明确 ref，body 合并独立 ref 与官方 ref', () => {
  const source = readAutoGroupSeat()

  assert.match(source, /<button ref=\{titleButtonRef\}/)
  assert.match(source, /bodyElementRef\.current = element/)
  assert.match(source, /actionBodyRef as MutableRefObject<HTMLDivElement \| null>/)
  assert.match(source, /<div ref=\{bodyRef\} id=\{bodyId\}/)
  assert.match(source,
    /useProcessScroll\(\s*actionBodyRef, contentRef, open, grouped, members !== undefined,?\s*\)/,
    '滚动 hook 必须同时接收合并后的 actionBodyRef 与 review 的 body 就绪信号')
})
