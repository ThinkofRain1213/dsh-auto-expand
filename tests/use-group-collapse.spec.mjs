/**
 * 组级控制器：真实 registry 订阅、判据与一次性 reset 状态序列。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import TestRenderer from 'react-test-renderer'
import { useGroupCollapseController } from '../src/client/flow/use-group-collapse.ts'

const { act, create } = TestRenderer
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const DEFAULT_INPUT = {
  timing: 'group',
  condition: 'always',
  manualRowPolicy: 'collapse',
  groupAutoExpand: true,
  groupClosed: false,
  turnClosed: false,
  bodyWindowOpen: true,
}

function ControllerProbe({ input, onRender }) {
  onRender(useGroupCollapseController(input))
  return null
}

function mountController(t, initial = {}) {
  let current
  let renderer
  let mounted = true
  let props = { ...DEFAULT_INPUT, ...initial }
  const onRender = (next) => { current = next }
  const element = () => createElement(ControllerProbe, { input: props, onRender })

  act(() => { renderer = create(element()) })
  const unmount = () => {
    if (!mounted) return
    mounted = false
    act(() => { renderer.unmount() })
  }
  t.after(unmount)

  return {
    get value() { return current },
    render(next) {
      props = { ...props, ...next }
      act(() => { renderer.update(element()) })
    },
    register(id, state) {
      act(() => { current.registry.registerRow(id, state) })
    },
  }
}

test('默认运行组自动展开且不 reset，组关闭后组与行各 reset 一次', (t) => {
  const group = mountController(t)
  assert.equal(group.value.autoOpen, true)
  assert.equal(group.value.groupResetVersion, 0)
  assert.equal(group.value.rowResetVersion, 0)
  assert.equal(group.value.manualOpenCount, 0)
  assert.equal(group.value.decision.shouldCollapse, false)

  group.render({ groupClosed: true })
  assert.equal(group.value.autoOpen, false)
  assert.equal(group.value.groupResetVersion, 1)
  assert.equal(group.value.rowResetVersion, 1)
  assert.equal(group.value.decision.shouldCollapse, true)
  assert.equal(group.value.decision.resetRows, true)
})

test('preserve 实际收起时只递增组 reset', (t) => {
  const group = mountController(t, { groupClosed: true, manualRowPolicy: 'preserve' })
  assert.equal(group.value.autoOpen, false)
  assert.equal(group.value.groupResetVersion, 1)
  assert.equal(group.value.rowResetVersion, 0)
  assert.equal(group.value.decision.resetRows, false)
})

test('never 不自动展开已结束的历史组，也不产生 reset', (t) => {
  const group = mountController(t, {
    timing: 'never',
    groupClosed: true,
    turnClosed: true,
    bodyWindowOpen: false,
  })
  assert.equal(group.value.autoOpen, false)
  assert.equal(group.value.groupResetVersion, 0)
  assert.equal(group.value.rowResetVersion, 0)
  assert.equal(group.value.decision.due, false)
})

test('never 在 presentation 未知且组已关闭时保守保持历史组关闭', (t) => {
  const group = mountController(t, {
    timing: 'never',
    groupClosed: true,
    turnClosed: false,
    bodyWindowOpen: false,
  })
  assert.equal(group.value.autoOpen, false)
  assert.equal(group.value.groupResetVersion, 0)
  assert.equal(group.value.rowResetVersion, 0)
  assert.equal(group.value.decision.shouldCollapse, false)
})

test('turn / never 仍允许当前轮内已关闭的组自动展开', (t) => {
  for (const timing of ['turn', 'never']) {
    const group = mountController(t, {
      timing,
      groupClosed: true,
      turnClosed: false,
      bodyWindowOpen: true,
    })
    assert.equal(group.value.autoOpen, true, timing)
    assert.equal(group.value.groupResetVersion, 0, timing)
    assert.equal(group.value.rowResetVersion, 0, timing)
  }
})

test('相同签名不重复 reset，preserve 切 collapse 只再 reset 一次', (t) => {
  const group = mountController(t, { groupClosed: true, manualRowPolicy: 'preserve' })
  group.render({ groupClosed: true, manualRowPolicy: 'preserve' })
  assert.equal(group.value.groupResetVersion, 1)
  assert.equal(group.value.rowResetVersion, 0)

  group.render({ manualRowPolicy: 'collapse' })
  assert.equal(group.value.groupResetVersion, 2)
  assert.equal(group.value.rowResetVersion, 1)
  group.render({})
  assert.equal(group.value.groupResetVersion, 2)
  assert.equal(group.value.rowResetVersion, 1)
})

test('默认档切到 never 不 reset，只恢复当前轮窗口而不展开历史组', (t) => {
  const current = mountController(t, { groupClosed: true, turnClosed: false, bodyWindowOpen: true })
  assert.equal(current.value.autoOpen, false)
  assert.equal(current.value.groupResetVersion, 1)
  current.render({ timing: 'turn' })
  assert.equal(current.value.autoOpen, true)
  assert.equal(current.value.groupResetVersion, 1)
  current.render({ timing: 'never' })
  assert.equal(current.value.autoOpen, true)
  assert.equal(current.value.groupResetVersion, 1)
  assert.equal(current.value.rowResetVersion, 1)

  const history = mountController(t, { groupClosed: true, turnClosed: true, bodyWindowOpen: false })
  assert.equal(history.value.autoOpen, false)
  assert.equal(history.value.groupResetVersion, 1)
  history.render({ timing: 'never' })
  assert.equal(history.value.autoOpen, false)
  assert.equal(history.value.groupResetVersion, 1)
  assert.equal(history.value.rowResetVersion, 1)
})

test('总开关关闭时 autoOpen=false，null 签名不产生 reset', (t) => {
  const group = mountController(t, { groupAutoExpand: false, groupClosed: true })
  assert.equal(group.value.decision.due, true)
  assert.equal(group.value.decision.shouldCollapse, false)
  assert.equal(group.value.autoOpen, false)
  assert.equal(group.value.groupResetVersion, 0)
  assert.equal(group.value.rowResetVersion, 0)
})

test('两个控制器分别订阅独立 registry，手动行只影响所属组', (t) => {
  const first = mountController(t, { condition: 'no-manual-rows' })
  const second = mountController(t, { condition: 'no-manual-rows' })
  assert.notEqual(first.value.registry, second.value.registry)

  first.register('manual', { open: true, following: false })
  assert.equal(first.value.manualOpenCount, 1)
  assert.equal(second.value.manualOpenCount, 0)
  first.render({ groupClosed: true })
  second.render({ groupClosed: true })
  assert.equal(first.value.autoOpen, true)
  assert.equal(first.value.groupResetVersion, 0)
  assert.equal(first.value.rowResetVersion, 0)
  assert.equal(second.value.autoOpen, false)
  assert.equal(second.value.groupResetVersion, 1)
  assert.equal(second.value.rowResetVersion, 1)

  first.register('manual', null)
  assert.equal(first.value.manualOpenCount, 0)
  assert.equal(first.value.autoOpen, false)
  assert.equal(first.value.groupResetVersion, 1)
  assert.equal(first.value.rowResetVersion, 1)
  assert.equal(second.value.groupResetVersion, 1)
  assert.equal(second.value.rowResetVersion, 1)
})
