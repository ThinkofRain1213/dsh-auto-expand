/**
 * 手动行登记源与真实 GroupOpenContext / useRegisteredAutoDisclosure 集成测试。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import React, { createElement } from 'react'
import TestRenderer from 'react-test-renderer'
import { GroupOpenContext } from '../src/client/group-open-context.ts'
import {
  createManualRowRegistry,
  useRegisteredAutoDisclosure,
} from '../src/client/manual-row-registry.ts'

const { act, create } = TestRenderer
globalThis.IS_REACT_ACT_ENVIRONMENT = true

function RegisteredRowProbe({ autoOpen, onRender }) {
  onRender(useRegisteredAutoDisclosure(autoOpen))
  return null
}

function mountRegisteredRow(t, { registry, autoOpen = false, rowResetVersion = 0 }) {
  let current
  let renderer
  let mounted = true
  let props = { autoOpen, rowResetVersion }
  const onRender = (next) => { current = next }
  const element = () => createElement(
    GroupOpenContext.Provider,
    {
      value: {
        open: true,
        auto: props.autoOpen,
        latestStep: undefined,
        latestStartedAnchorSeq: undefined,
        rowResetVersion: props.rowResetVersion,
        registerRow: registry.registerRow,
      },
    },
    createElement(RegisteredRowProbe, { autoOpen: props.autoOpen, onRender }),
  )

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
    setOpen(next) { act(() => { current.setOpen(next) }) },
    unmount,
  }
}

test('自动展开与自动收起都不计入手动展开行', (t) => {
  const registry = createManualRowRegistry()
  const row = mountRegisteredRow(t, { registry, autoOpen: true })
  assert.equal(row.value.open, true)
  assert.equal(row.value.following, true)
  assert.equal(registry.getSnapshot(), 0)

  row.render({ autoOpen: false })
  assert.equal(row.value.open, false)
  assert.equal(row.value.following, true)
  assert.equal(registry.getSnapshot(), 0)
})

test('手动展开计数，autoOpen 翻转和重复登记不产生瞬时归零', (t) => {
  const registry = createManualRowRegistry()
  const notifications = []
  registry.subscribe(() => { notifications.push(registry.getSnapshot()) })
  const row = mountRegisteredRow(t, { registry })

  row.setOpen(true)
  assert.equal(registry.getSnapshot(), 1)
  row.render({ autoOpen: true })
  assert.equal(row.value.open, true)
  assert.equal(row.value.following, false)
  row.render({ autoOpen: false })
  row.render({ autoOpen: false })
  assert.equal(registry.getSnapshot(), 1)
  assert.deepEqual(notifications, [1], '数量未变时不得通知，更不得先删后加')
})

test('手动收起不计数，且零到零不通知', (t) => {
  const registry = createManualRowRegistry()
  const notifications = []
  registry.subscribe(() => { notifications.push(registry.getSnapshot()) })
  const row = mountRegisteredRow(t, { registry, autoOpen: true })

  row.setOpen(false)
  assert.equal(row.value.open, false)
  assert.equal(row.value.following, false)
  assert.equal(registry.getSnapshot(), 0)
  assert.deepEqual(notifications, [])
})

test('卸载注销，重挂载从当前实例重新登记且没有残留', (t) => {
  const registry = createManualRowRegistry()
  const first = mountRegisteredRow(t, { registry })
  first.setOpen(true)
  assert.equal(registry.getSnapshot(), 1)

  first.unmount()
  assert.equal(registry.getSnapshot(), 0)

  const second = mountRegisteredRow(t, { registry })
  assert.equal(second.value.open, false)
  assert.equal(second.value.following, true)
  assert.equal(registry.getSnapshot(), 0)
})

test('StrictMode 卸载提交注销，通知序列没有瞬时归零或重复通知', () => {
  const registry = createManualRowRegistry()
  const notifications = []
  registry.subscribe(() => { notifications.push(registry.getSnapshot()) })
  let current
  let renderer
  const element = () => createElement(
    React.StrictMode,
    null,
    createElement(
      GroupOpenContext.Provider,
      {
        value: {
          open: true,
          auto: false,
          latestStep: undefined,
          latestStartedAnchorSeq: undefined,
          rowResetVersion: 0,
          registerRow: registry.registerRow,
        },
      },
      createElement(RegisteredRowProbe, {
        autoOpen: false,
        onRender: (next) => { current = next },
      }),
    ),
  )

  act(() => { renderer = create(element()) })
  assert.equal(registry.getSnapshot(), 0)
  assert.deepEqual(notifications, [], 'StrictMode 首次 effect 重放不得产生瞬时通知')

  act(() => { current.setOpen(true) })
  assert.equal(registry.getSnapshot(), 1)
  // React 19 的 test renderer 将卸载提交放入调度；用 act 同步提交后，
  // 注销仍由 layout effect cleanup 完成，不等待新的一轮渲染。
  act(() => { renderer.unmount() })
  assert.equal(registry.getSnapshot(), 0, '卸载提交后就必须注销')
  assert.deepEqual(notifications, [1, 0])
})

test('注销仍必须由 layout effect cleanup 完成，不能等待 passive effect', () => {
  const source = readFileSync(new URL('../src/client/manual-row-registry.ts', import.meta.url), 'utf8')
  assert.match(source, /useLayoutEffect\(\(\) => \(\) => \{\s*registerRow\?\.\(id, null\)/)
  assert.doesNotMatch(source, /\buseEffect\b/, '登记生命周期只能使用 useLayoutEffect')
})

test('reset 后归零，同一 reset 不抢回之后的新手动展开', (t) => {
  const registry = createManualRowRegistry()
  const notifications = []
  registry.subscribe(() => { notifications.push(registry.getSnapshot()) })
  const row = mountRegisteredRow(t, { registry })
  row.setOpen(true)
  assert.equal(registry.getSnapshot(), 1)

  row.render({ rowResetVersion: 1 })
  assert.equal(row.value.open, false)
  assert.equal(row.value.following, true)
  assert.equal(registry.getSnapshot(), 0)

  row.setOpen(true)
  row.render({ rowResetVersion: 1 })
  row.render({ autoOpen: true, rowResetVersion: 1 })
  row.render({ autoOpen: false, rowResetVersion: 1 })
  assert.equal(row.value.open, true)
  assert.equal(row.value.following, false)
  assert.equal(registry.getSnapshot(), 1)
  assert.deepEqual(notifications, [1, 0, 1])
})

test('登记源聚合多行，只在手动展开数量变化时通知', () => {
  const registry = createManualRowRegistry()
  const notifications = []
  const unsubscribe = registry.subscribe(() => { notifications.push(registry.getSnapshot()) })

  registry.registerRow('a', { open: true, following: false })
  registry.registerRow('b', { open: true, following: true })
  registry.registerRow('b', { open: true, following: false })
  registry.registerRow('b', { open: true, following: false })
  registry.registerRow('a', { open: false, following: false })
  registry.registerRow('b', null)
  assert.equal(registry.getSnapshot(), 0)
  assert.deepEqual(notifications, [1, 2, 1, 0])

  unsubscribe()
  registry.registerRow('c', { open: true, following: false })
  assert.deepEqual(notifications, [1, 2, 1, 0])
})
