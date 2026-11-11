/**
 * `useAutoDisclosure` 状态机单元测试。
 *
 * 走**真实 import**（`react-test-renderer` 提供真实 React dispatcher），
 * 不再内联 hook 副本——内联副本与源码脱节后测试仍会通过，正是本次审查发现
 * 的问题之一。
 *
 * 覆盖三组语义：
 *   1. `autoOpen` 翻转清空人工覆盖（U-1 ~ U-6）；
 *   2. `following` 区分「自动展开」与「用户手动接管」；
 *   3. `resetVersion` 变化清空**所有**人工覆盖（含手动展开与手动收起），
 *      并按**当前** `autoOpen` 重新派生（R-1 ~ R-7）。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import TestRenderer from 'react-test-renderer'

import { useAutoDisclosure } from '../src/client/auto-disclosure.ts'

// `react-test-renderer` 的 `act` 需要显式声明测试环境；否则 React 18 会抛
// 「not configured to support act(...)」。
globalThis.IS_REACT_ACT_ENVIRONMENT = true

/** 最近一次渲染得到的生产 hook 返回值。 */
let latest

/**
 * 生产 hook 的探针组件。
 *
 * 只做两件事：调用 hook、把结果记到 `latest`。所有用例断言的都是这个
 * 真实返回值，不存在任何内联副本。
 * @param {object} props - `autoOpen` 与可选的 `resetVersion`。
 * @returns {null} 不渲染任何内容。
 */
function Probe({ autoOpen, resetVersion = 0 }) {
  latest = useAutoDisclosure(autoOpen, resetVersion)
  return null
}

/**
 * 挂载探针。
 * @param {boolean} autoOpen - 自动状态。
 * @param {number} [resetVersion] - 外层 Turn 的重置版本。
 * @returns {object} 渲染器。
 */
function mount(autoOpen, resetVersion = 0) {
  let renderer
  TestRenderer.act(() => {
    renderer = TestRenderer.create(React.createElement(Probe, { autoOpen, resetVersion }))
  })
  return renderer
}

/**
 * 用新 props 重渲染，并返回最新的 hook 结果。
 * @param {object} renderer - `react-test-renderer` 实例。
 * @param {boolean} autoOpen - 自动状态。
 * @param {number} [resetVersion] - 外层 Turn 的重置版本。
 * @returns {object} 最新的 `AutoDisclosure`。
 */
function update(renderer, autoOpen, resetVersion = 0) {
  TestRenderer.act(() => {
    renderer.update(React.createElement(Probe, { autoOpen, resetVersion }))
  })
  return latest
}

/**
 * 在 `act` 中执行一次用户操作。
 * @param {Function} action - 用户操作（`setOpen` / `toggle`）。
 */
function press(action) {
  TestRenderer.act(() => {
    action()
  })
}

// ── U 组：autoOpen 翻转 ─────────────────────────────────────────────────

test('U-1 初始 autoOpen=true 时展开且跟随自动', () => {
  mount(true)
  assert.equal(latest.open, true)
  assert.equal(latest.following, true)
})

test('U-1b 初始 autoOpen=false 时折叠且跟随自动', () => {
  mount(false)
  assert.equal(latest.open, false)
  assert.equal(latest.following, true)
})

test('U-2 autoOpen=true 时手动折叠，用户接管', () => {
  mount(true)
  assert.equal(latest.open, true)
  press(() => latest.setOpen(false))
  assert.equal(latest.open, false, '手动折叠应生效')
  assert.equal(latest.following, false, '手动操作后不再跟随自动策略')
})

test('U-3 autoOpen 由 true 变 false 时自动折叠并清空覆盖', () => {
  const renderer = mount(true)
  assert.equal(latest.open, true)
  // 先手动折叠，制造一个 override
  press(() => latest.setOpen(false))
  assert.equal(latest.open, false)
  assert.equal(latest.following, false)
  // autoOpen 变为 false：override 应被清空
  update(renderer, false)
  assert.equal(latest.open, false, 'autoOpen 变化后应折叠（与 autoOpen 一致）')
  assert.equal(latest.following, true, '必须断言 following——open 相等也可能只是巧合')
})

test('U-3b 手动展开后 autoOpen 变 false 仍清空覆盖（following 为真）', () => {
  const renderer = mount(false)
  assert.equal(latest.open, false)
  // 手动展开一个已折叠的 group
  press(() => latest.setOpen(true))
  assert.equal(latest.open, true, '手动展开应生效')
  assert.equal(latest.following, false)
  // autoOpen 变化：覆盖应丢弃，即使 open 恰好仍为 true
  update(renderer, true)
  assert.equal(latest.open, true)
  assert.equal(latest.following, true, 'open 恰好相等不是「仍被覆盖」——following 必须为真')
})

test('U-4 autoOpen=false 时手动展开且持续保持', () => {
  const renderer = mount(false)
  assert.equal(latest.open, false)
  press(() => latest.setOpen(true))
  assert.equal(latest.open, true, '手动展开应保持')
  assert.equal(latest.following, false)
  update(renderer, false)
  assert.equal(latest.open, true, 'autoOpen 不变时覆盖持续生效')
  assert.equal(latest.following, false)
})

test('U-5 toggle 在 autoOpen=false 时展开，再次 toggle 折叠', () => {
  mount(false)
  assert.equal(latest.open, false)
  press(() => latest.toggle())
  assert.equal(latest.open, true)
  press(() => latest.toggle())
  assert.equal(latest.open, false)
})

test('U-5b toggle 在 autoOpen=true 时折叠', () => {
  mount(true)
  assert.equal(latest.open, true)
  press(() => latest.toggle())
  assert.equal(latest.open, false)
  assert.equal(latest.following, false)
})

test('U-6 autoOpen 不变时手动覆盖持续生效（折叠只触发一次）', () => {
  const renderer = mount(false)
  // 模拟：group 已关闭（autoOpen=false），用户手动展开
  press(() => latest.setOpen(true))
  for (let i = 0; i < 5; i += 1) {
    update(renderer, false)
    assert.equal(latest.open, true, `第 ${i + 1} 次重渲染后仍应保持展开`)
  }
  assert.equal(latest.following, false)
})

test('连续自动转换：true→false→true 每次都清空覆盖', () => {
  const renderer = mount(true)
  press(() => latest.setOpen(false)) // 手动折叠
  update(renderer, true)
  assert.equal(latest.open, false)
  // 自动转为 false
  update(renderer, false)
  assert.equal(latest.open, false)
  assert.equal(latest.following, true, '自动转换后重新跟随')
  // 手动展开
  press(() => latest.setOpen(true))
  update(renderer, false)
  assert.equal(latest.open, true)
  assert.equal(latest.following, false)
  // 自动转回 true：覆盖应清空
  update(renderer, true)
  assert.equal(latest.open, true)
  assert.equal(latest.following, true)
})

test('autoOpen 不变时 setOpen 相同值也算用户接管', () => {
  const renderer = mount(true)
  press(() => latest.setOpen(true)) // 与 autoOpen 相同的值
  update(renderer, true)
  assert.equal(latest.open, true)
  assert.equal(latest.following, false, '显式 setOpen 即视为接管，哪怕值与自动状态相同')
})

// ── following：区分「自动展开」与「用户手动展开」 ──────────────────────
// 滚动定位只在 following 为真时接管；否则会抢掉官方 toggle 的选择。

test('following：初始跟随自动状态', () => {
  mount(true)
  assert.equal(latest.following, true)
  mount(false)
  assert.equal(latest.following, true)
})

test('following：任何手动操作都表示用户接管', () => {
  mount(true)
  press(() => latest.setOpen(false))
  assert.equal(latest.following, false, '手动折叠后不再跟随')

  mount(false)
  press(() => latest.toggle())
  assert.equal(latest.following, false, '手动展开后不再跟随')
})

test('following：autoOpen 变化后重新跟随', () => {
  const renderer = mount(true)
  press(() => latest.setOpen(false))
  assert.equal(latest.following, false)
  // autoOpen 翻转会丢弃覆盖 → 重新跟随自动策略
  update(renderer, false)
  assert.equal(latest.following, true)
})

// ── R 组：resetVersion 变化清空所有人工覆盖 ─────────────────────────────
// 官方 `ChatNodeSeat` 在整轮被隐藏时递增 `disclosureReset`；内层行必须
// 跟随它回到「当前自动状态」，且不区分覆盖来源（手动展开或手动收起）。

test('R-1 resetVersion 变化清空手动折叠，回到当前自动状态', () => {
  const renderer = mount(true, 0)
  assert.equal(latest.open, true)
  press(() => latest.setOpen(false))
  assert.equal(latest.open, false)
  assert.equal(latest.following, false)
  update(renderer, true, 1)
  assert.equal(latest.open, true, '重置后按当前 autoOpen（true）派生')
  assert.equal(latest.following, true, '重置后重新跟随自动策略')
})

test('R-2 resetVersion 变化清空手动展开，回到当前自动状态', () => {
  const renderer = mount(false, 0)
  assert.equal(latest.open, false)
  press(() => latest.setOpen(true))
  assert.equal(latest.open, true)
  assert.equal(latest.following, false)
  update(renderer, false, 1)
  assert.equal(latest.open, false, '重置后按当前 autoOpen（false）派生')
  assert.equal(latest.following, true, '手动展开同样被清除——不区分来源')
})

test('R-3 resetVersion 不变时人工覆盖持续生效', () => {
  const renderer = mount(true, 3)
  press(() => latest.setOpen(false))
  assert.equal(latest.open, false)
  update(renderer, true, 3)
  assert.equal(latest.open, false, '版本未变不得清空覆盖')
  assert.equal(latest.following, false)
})

test('R-4 autoOpen 与 resetVersion 同时变化时按新自动状态派生', () => {
  const renderer = mount(true, 0)
  press(() => latest.setOpen(false))
  update(renderer, false, 1)
  assert.equal(latest.open, false)
  assert.equal(latest.following, true)
})

test('R-5 重置前捕获的 setOpen 回调在重置后仍可用（引用稳定）', () => {
  const renderer = mount(true, 0)
  const staleSetOpen = latest.setOpen
  press(() => latest.setOpen(false))
  update(renderer, true, 1)
  assert.equal(latest.following, true)
  // 重置前捕获的旧回调必须仍能写入覆盖（useCallback 无依赖，引用稳定）。
  press(() => staleSetOpen(false))
  assert.equal(latest.open, false)
  assert.equal(latest.following, false)
})

test('R-6 无覆盖时 resetVersion 变化不产生可见差异', () => {
  const renderer = mount(false, 0)
  assert.equal(latest.open, false)
  update(renderer, false, 7)
  assert.equal(latest.open, false)
  assert.equal(latest.following, true)
})

test('R-7 resetVersion 从非零初值开始也能正确比较', () => {
  const renderer = mount(true, 5)
  press(() => latest.setOpen(false))
  update(renderer, true, 5)
  assert.equal(latest.open, false, '版本不变时保持覆盖')
  update(renderer, true, 6)
  assert.equal(latest.open, true, '版本变化时清除覆盖')
  assert.equal(latest.following, true)
})
