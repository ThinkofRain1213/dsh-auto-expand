/**
 * 生产 `useAutoDisclosure` 的真实 React 状态机测试。
 *
 * 自动判据只影响仍跟随自动的行；只有 resetVersion 变化才能清除手动 override。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import React, { createElement } from 'react'
import TestRenderer from 'react-test-renderer'
import { useAutoDisclosure } from '../src/client/auto-disclosure.ts'

const { act, create } = TestRenderer
globalThis.IS_REACT_ACT_ENVIRONMENT = true

function DisclosureProbe({ autoOpen, resetVersion, onRender }) {
  onRender(useAutoDisclosure(autoOpen, resetVersion))
  return null
}

function mountDisclosure(t, initial = {}) {
  let current
  let renderer
  let mounted = true
  let props = { autoOpen: false, resetVersion: 0, ...initial }
  const onRender = (next) => { current = next }
  const element = () => createElement(DisclosureProbe, { ...props, onRender })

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
    toggle() { act(() => { current.toggle() }) },
  }
}

test('U-1 初始 autoOpen=true 时展开并跟随自动', (t) => {
  const row = mountDisclosure(t, { autoOpen: true })
  assert.equal(row.value.open, true)
  assert.equal(row.value.following, true)
})

test('U-1b 初始 autoOpen=false 时折叠并跟随自动', (t) => {
  const row = mountDisclosure(t)
  assert.equal(row.value.open, false)
  assert.equal(row.value.following, true)
})

test('手动 false override 在 autoOpen 真→假→真时均保留', (t) => {
  const row = mountDisclosure(t, { autoOpen: true })
  row.setOpen(false)
  assert.equal(row.value.open, false)
  assert.equal(row.value.following, false)

  row.render({ autoOpen: false })
  assert.equal(row.value.open, false)
  assert.equal(row.value.following, false)

  row.render({ autoOpen: true })
  assert.equal(row.value.open, false, '自动重新展开不得抢回手动收起')
  assert.equal(row.value.following, false)
})

test('手动 true override 在 autoOpen 假→真→假时均保留', (t) => {
  const row = mountDisclosure(t)
  row.setOpen(true)
  assert.equal(row.value.open, true)
  assert.equal(row.value.following, false)

  row.render({ autoOpen: true })
  assert.equal(row.value.open, true)
  assert.equal(row.value.following, false)

  row.render({ autoOpen: false })
  assert.equal(row.value.open, true, '自动收起不得抢回手动展开')
  assert.equal(row.value.following, false)
})

test('未手动操作时仍跟随 autoOpen 双向翻转', (t) => {
  const row = mountDisclosure(t, { autoOpen: true })
  row.render({ autoOpen: false })
  assert.equal(row.value.open, false)
  assert.equal(row.value.following, true)
  row.render({ autoOpen: true })
  assert.equal(row.value.open, true)
  assert.equal(row.value.following, true)
})

test('resetVersion 变化清除手动 false override', (t) => {
  const row = mountDisclosure(t, { autoOpen: true })
  row.setOpen(false)
  row.render({ resetVersion: 1 })
  assert.equal(row.value.open, true)
  assert.equal(row.value.following, true)
})

test('resetVersion 变化清除手动 true override', (t) => {
  const row = mountDisclosure(t)
  row.setOpen(true)
  row.render({ resetVersion: 1 })
  assert.equal(row.value.open, false)
  assert.equal(row.value.following, true)
})

test('同一 resetVersion 不反复清除 reset 后的新手动操作', (t) => {
  const row = mountDisclosure(t)
  row.setOpen(true)
  row.render({ resetVersion: 1 })
  assert.equal(row.value.open, false)

  row.setOpen(true)
  row.render({ resetVersion: 1 })
  assert.equal(row.value.open, true)
  assert.equal(row.value.following, false)

  row.render({ autoOpen: true, resetVersion: 1 })
  row.render({ autoOpen: false, resetVersion: 1 })
  assert.equal(row.value.open, true, '同一代次内的后续手动选择必须保持')
  assert.equal(row.value.following, false)
})

test('toggle 在 autoOpen=false 时展开，再次切换时收起', (t) => {
  const row = mountDisclosure(t)
  row.toggle()
  assert.equal(row.value.open, true)
  assert.equal(row.value.following, false)
  row.toggle()
  assert.equal(row.value.open, false)
  assert.equal(row.value.following, false)
})

test('toggle 在 autoOpen=true 时收起', (t) => {
  const row = mountDisclosure(t, { autoOpen: true })
  row.toggle()
  assert.equal(row.value.open, false)
  assert.equal(row.value.following, false)
})

test('setOpen 与 autoOpen 相同也记录用户接管', (t) => {
  const row = mountDisclosure(t, { autoOpen: true })
  row.setOpen(true)
  assert.equal(row.value.open, true)
  assert.equal(row.value.following, false)
})

test('resetVersion 不变时人工覆盖持续生效', (t) => {
  const row = mountDisclosure(t, { autoOpen: true, resetVersion: 3 })
  row.setOpen(false)
  row.render({ autoOpen: true, resetVersion: 3 })
  assert.equal(row.value.open, false, '版本未变不得清空覆盖')
  assert.equal(row.value.following, false)
})

test('autoOpen 与 resetVersion 同时变化时按新自动状态派生', (t) => {
  const row = mountDisclosure(t, { autoOpen: true, resetVersion: 0 })
  row.setOpen(false)
  row.render({ autoOpen: false, resetVersion: 1 })
  assert.equal(row.value.open, false)
  assert.equal(row.value.following, true)
})

test('重置前捕获的 setOpen 回调在重置后仍可用（引用稳定）', (t) => {
  const row = mountDisclosure(t, { autoOpen: true, resetVersion: 0 })
  const staleSetOpen = row.value.setOpen
  row.setOpen(false)
  row.render({ autoOpen: true, resetVersion: 1 })
  assert.equal(row.value.following, true)
  // 重置前捕获的旧回调必须仍能写入覆盖（useCallback 无依赖，引用稳定）。
  act(() => { staleSetOpen(false) })
  assert.equal(row.value.open, false)
  assert.equal(row.value.following, false)
})

test('无覆盖时 resetVersion 变化不产生可见差异', (t) => {
  const row = mountDisclosure(t, { autoOpen: false, resetVersion: 0 })
  assert.equal(row.value.open, false)
  row.render({ autoOpen: false, resetVersion: 7 })
  assert.equal(row.value.open, false)
  assert.equal(row.value.following, true)
})

test('resetVersion 从非零初值开始也能正确比较', (t) => {
  const row = mountDisclosure(t, { autoOpen: true, resetVersion: 5 })
  row.setOpen(false)
  row.render({ autoOpen: true, resetVersion: 5 })
  assert.equal(row.value.open, false, '版本不变时保持覆盖')
  row.render({ autoOpen: true, resetVersion: 6 })
  assert.equal(row.value.open, true, '版本变化时清除覆盖')
  assert.equal(row.value.following, true)
})
