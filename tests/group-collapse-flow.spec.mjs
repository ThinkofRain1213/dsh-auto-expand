/**
 * 真实控制器、组 disclosure、GroupOpenContext 与行 disclosure 的组合流程。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import TestRenderer from 'react-test-renderer'
import { useAutoDisclosure } from '../src/client/auto-disclosure.ts'
import { useGroupCollapseController } from '../src/client/flow/use-group-collapse.ts'
import { GroupOpenContext } from '../src/client/group-open-context.ts'
import { useRegisteredAutoDisclosure } from '../src/client/manual-row-registry.ts'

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

function RowProbe({ autoOpen, onRender }) {
  onRender(useRegisteredAutoDisclosure(autoOpen))
  return null
}

function GroupFlowProbe({ input, onRender, onRowRender }) {
  const controller = useGroupCollapseController(input)
  const group = useAutoDisclosure(controller.autoOpen, controller.groupResetVersion)
  // 行级窗口保持 Task 4 之前的公式，不能误用组 body 的 controller.autoOpen。
  const auto = input.groupAutoExpand && !input.groupClosed
  onRender({ controller, group })
  return createElement(
    GroupOpenContext.Provider,
    {
      value: {
        open: group.open,
        auto,
        latestStep: undefined,
        latestStartedAnchorSeq: undefined,
        rowResetVersion: controller.rowResetVersion,
        registerRow: controller.registry.registerRow,
      },
    },
    createElement(RowProbe, { autoOpen: auto && group.open, onRender: onRowRender }),
  )
}

function mountFlow(t, initial = {}) {
  let current
  let currentRow
  let renderer
  let mounted = true
  let props = { ...DEFAULT_INPUT, ...initial }
  const element = () => createElement(GroupFlowProbe, {
    input: props,
    onRender: (next) => { current = next },
    onRowRender: (next) => { currentRow = next },
  })

  act(() => { renderer = create(element()) })
  const unmount = () => {
    if (!mounted) return
    mounted = false
    act(() => { renderer.unmount() })
  }
  t.after(unmount)

  return {
    get value() { return { ...current, row: currentRow } },
    render(next) {
      props = { ...props, ...next }
      act(() => { renderer.update(element()) })
    },
    setGroupOpen(next) { act(() => { current.group.setOpen(next) }) },
    setRowOpen(next) { act(() => { currentRow.setOpen(next) }) },
  }
}

test('never 的组合流程只展开当前轮窗口，历史与未知 presentation 均不自动展开', (t) => {
  const history = mountFlow(t, {
    timing: 'never', groupClosed: true, turnClosed: true, bodyWindowOpen: false,
  })
  assert.equal(history.value.controller.decision.shouldCollapse, false)
  assert.equal(history.value.controller.autoOpen, false)
  assert.equal(history.value.group.open, false)

  const unknown = mountFlow(t, {
    timing: 'never', groupClosed: true, turnClosed: false, bodyWindowOpen: false,
  })
  assert.equal(unknown.value.controller.autoOpen, false)
  assert.equal(unknown.value.group.open, false)

  for (const timing of ['turn', 'never']) {
    const current = mountFlow(t, {
      timing, groupClosed: true, turnClosed: false, bodyWindowOpen: true,
    })
    assert.equal(current.value.controller.autoOpen, true, timing)
    assert.equal(current.value.group.open, true, timing)
    assert.equal(current.value.group.following, true, timing)
  }
})

test('always + collapse：组与行收起，同一 reset 不抢回之后的新手动展开', (t) => {
  const flow = mountFlow(t)
  assert.equal(flow.value.group.open, true)
  assert.equal(flow.value.row.open, true)
  flow.setRowOpen(true)
  assert.equal(flow.value.row.following, false)
  assert.equal(flow.value.controller.manualOpenCount, 1)

  flow.render({ groupClosed: true })
  assert.equal(flow.value.group.open, false)
  assert.equal(flow.value.group.following, true)
  assert.equal(flow.value.row.open, false)
  assert.equal(flow.value.row.following, true)
  assert.equal(flow.value.controller.groupResetVersion, 1)
  assert.equal(flow.value.controller.rowResetVersion, 1)
  assert.equal(flow.value.controller.manualOpenCount, 0)

  flow.setRowOpen(true)
  flow.render({})
  assert.equal(flow.value.row.open, true)
  assert.equal(flow.value.row.following, false)
  assert.equal(flow.value.controller.manualOpenCount, 1)
  assert.equal(flow.value.controller.groupResetVersion, 1)
  assert.equal(flow.value.controller.rowResetVersion, 1)
})

test('always + preserve：只收组，手动重开组后行 override 仍保留', (t) => {
  const flow = mountFlow(t, { manualRowPolicy: 'preserve' })
  flow.setRowOpen(true)
  flow.render({ groupClosed: true })

  assert.equal(flow.value.group.open, false)
  assert.equal(flow.value.row.open, true)
  assert.equal(flow.value.row.following, false)
  assert.equal(flow.value.controller.groupResetVersion, 1)
  assert.equal(flow.value.controller.rowResetVersion, 0)
  assert.equal(flow.value.controller.manualOpenCount, 1)

  flow.setGroupOpen(true)
  assert.equal(flow.value.group.open, true)
  assert.equal(flow.value.group.following, false)
  assert.equal(flow.value.row.open, true)
  assert.equal(flow.value.row.following, false)
})

test('turn + no-manual-rows：手动行阻止收起，最后一行关闭后才收组', (t) => {
  const flow = mountFlow(t, { timing: 'turn', condition: 'no-manual-rows' })
  flow.setRowOpen(true)
  flow.render({ groupClosed: true, turnClosed: true })

  assert.equal(flow.value.controller.decision.conditionAllows, false)
  assert.equal(flow.value.controller.autoOpen, true)
  assert.equal(flow.value.group.open, true)
  assert.equal(flow.value.row.open, true)
  assert.equal(flow.value.controller.groupResetVersion, 0)
  assert.equal(flow.value.controller.rowResetVersion, 0)

  flow.setRowOpen(false)
  assert.equal(flow.value.controller.manualOpenCount, 0)
  assert.equal(flow.value.controller.decision.shouldCollapse, true)
  assert.equal(flow.value.group.open, false)
  assert.equal(flow.value.row.open, false)
  assert.equal(flow.value.row.following, true)
  assert.equal(flow.value.controller.groupResetVersion, 1)
  assert.equal(flow.value.controller.rowResetVersion, 1)
})
