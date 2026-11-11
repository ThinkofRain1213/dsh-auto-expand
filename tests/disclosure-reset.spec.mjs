/**
 * 外层 Turn 的 disclosure reset 在两条内层链路上的行为测试。
 *
 * 官方 `ChatNodeSeat` 在整轮被隐藏并正在收起时递增 `disclosureReset`；官方
 * `useDisclosure` 检测版本变化即重置。本插件把内层行的 disclosure 换成了
 * `useAutoDisclosure`，若不订阅这个版本，手动展开的思考/工具行在整轮折叠再
 * 展开后不会回到官方的折叠态——这次审查把它确认为真实语义缺口。
 *
 * 本文件验证两条消费链路都通过 `DisclosureResetContext` 订阅同一个
 * `SnapshotStore<number>`，并在版本变化后回到**当前** `autoOpen`：
 *   1. 思考路径 —— `AutoReasoningRow` 的 `autoOpenFor(...)` 判据；
 *   2. 工具路径 —— 生产的 `useAutoToolDisclosure`。
 *
 * ## 为什么需要两个加载期 shim
 *
 * 生产模块的**值**依赖在测试进程里不可解析（pnpm 严格安装布局不会安装
 * 依赖包的 devDependency）：
 *
 * - `@deepseek-ai/dsh-client-store` 的引擎依赖 `zustand` 缺失
 *   （`use-tool-disclosure.ts` → `settings.ts` → 该包）；
 * - `@deepseek-ai/dsh-client-ui-primitives` 的 `clsx` 等缺失，且
 *   `AutoReasoningRow` 还 import CSS Module（Node 测试运行器没有对应加载器）。
 *
 * 因此：
 * - 用一个最小 `SnapshotStore` 替身顶替官方 store 包（只实现本插件用到的
 *   `getSnapshot` / `subscribe` / `set` / `update`），从而能**真实渲染**
 *   `useAutoToolDisclosure`；
 * - 思考路径退化为「探针 + 源码契约」：探针复刻 `AutoReasoningRow` 的接线，
 *   另有一条源码断言钉住真实组件确实订阅版本并传入 hook——组件本身无法导入，
 *   这条断言是防脱节的替代品。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import React, { useContext } from 'react'
import TestRenderer from 'react-test-renderer'

import { useAutoDisclosure } from '../src/client/auto-disclosure.ts'
import { autoOpenFor, isLatestAnchor, isLatestStep } from '../src/client/collapse-timing.ts'
import { DisclosureResetContext, useDisclosureResetVersion } from '../src/client/disclosure-reset-context.ts'
import { GroupOpenContext } from '../src/client/group-open-context.ts'
import { ToolRowContext } from '../src/client/tool/tool-row-context.ts'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/**
 * 官方 store 包的最小替身。
 *
 * 只实现本插件消费的四个成员；`update` 用结构化克隆模拟 immer 草稿语义
 * （测试不写它，仅保证接口完整）。
 */
const STORE_DOUBLE = `export function createSnapshotStore(init) {
  let value = init
  const listeners = new Set()
  const notify = () => { for (const listener of [...listeners]) listener() }
  return {
    getSnapshot: () => value,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    set: (next) => { value = next; notify() },
    update: (mutator) => { const draft = structuredClone(value); mutator(draft); value = draft; notify() },
  }
}`

registerHooks({
  /**
   * 把官方 store 包解析到内联替身；其余 specifier 原样交给 Node。
   * @param {string} specifier - 被导入的模块名。
   * @param {object} context - 解析上下文。
   * @param {Function} nextResolve - Node 的默认解析器。
   * @returns {object} 解析结果。
   */
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-client-store') {
      return {
        url: `data:text/javascript,${encodeURIComponent(STORE_DOUBLE)}`,
        shortCircuit: true,
      }
    }
    return nextResolve(specifier, context)
  },
})

// 必须在 `registerHooks` 之后动态导入：静态导入的整个图在求值前就完成链接。
const { createSnapshotStore } = await import('@deepseek-ai/dsh-client-store')
const { useAutoExpandSettings } = await import('../src/client/settings.ts')
const { useAutoToolDisclosure } = await import('../src/client/tool/use-tool-disclosure.ts')

/** 最近一次渲染得到的思考行 disclosure。 */
let reasoning

/** 最近一次渲染得到的工具行 disclosure。 */
let tool

/** 最近一次渲染读到的重置版本。 */
let version

/**
 * 思考路径探针：与 `AutoReasoningRow` 的接线逐字一致。
 *
 * 差别只在渲染结果——探针不渲染 UI，只把生产 hook 的返回值记下来。
 * @param {object} props - 两个坐标与流式状态。
 * @returns {null} 不渲染任何内容。
 */
function ReasoningProbe({ running, step, anchorSeq }) {
  const group = useContext(GroupOpenContext)
  const settings = useAutoExpandSettings()
  const resetVersion = useDisclosureResetVersion()
  version = resetVersion
  reasoning = useAutoDisclosure(autoOpenFor({
    timing: settings.reasoningCollapseTiming,
    done: !running,
    isLatestBatch: isLatestStep(step, group.latestStep),
    isLatestNode: isLatestAnchor(anchorSeq, group.latestStartedAnchorSeq),
    enabled: settings.reasoningAutoExpand && group.open && group.auto,
  }), resetVersion)
  return null
}

/**
 * 工具路径探针：直接调用生产的 `useAutoToolDisclosure`。
 * @returns {null} 不渲染任何内容。
 */
function ToolProbe() {
  tool = useAutoToolDisclosure()
  return null
}

/**
 * 只读版本探针（无 Provider 场景）。
 * @returns {null} 不渲染任何内容。
 */
function VersionProbe() {
  version = useDisclosureResetVersion()
  return null
}

/**
 * 把两条链路放进同一个外层 Turn 座位里。
 * @param {object} props - store、组状态、工具行状态与思考坐标。
 * @returns {object} React 元素。
 */
function Tree({ store, group, row, running, step, anchorSeq }) {
  return React.createElement(
    DisclosureResetContext.Provider,
    { value: store },
    React.createElement(
      GroupOpenContext.Provider,
      { value: group },
      React.createElement(
        ToolRowContext.Provider,
        { value: row },
        React.createElement(ReasoningProbe, { running, step, anchorSeq }),
        React.createElement(ToolProbe),
      ),
    ),
  )
}

/** 「当前轮」组状态：展开、处于自动窗口、两个坐标都指向本行。 */
const CURRENT_GROUP = {
  open: true, auto: true, latestStep: 5, latestStartedAnchorSeq: 10,
}

/** 「历史轮」组状态：被手动展开，但不在自动窗口内。 */
const HISTORY_GROUP = {
  open: true, auto: false, latestStep: 5, latestStartedAnchorSeq: 10,
}

/** 工具行的节点信号：已开始、未完成、最新。 */
const ROW = { step: 5, anchorSeq: 10, started: true, done: false }

/**
 * 挂载整棵树。
 * @param {object} store - 重置版本存储。
 * @param {object} [group] - 组状态，默认当前轮。
 * @returns {object} 渲染器。
 */
function mount(store, group = CURRENT_GROUP) {
  let renderer
  TestRenderer.act(() => {
    renderer = TestRenderer.create(React.createElement(Tree, {
      store, group, row: ROW, running: true, step: 5, anchorSeq: 10,
    }))
  })
  return renderer
}

/**
 * 用新的组状态重渲染（用于翻转 autoOpen）。
 * @param {object} renderer - `react-test-renderer` 实例。
 * @param {object} store - 重置版本存储。
 * @param {object} group - 新的组状态。
 */
function rerender(renderer, store, group) {
  TestRenderer.act(() => {
    renderer.update(React.createElement(Tree, {
      store, group, row: ROW, running: true, step: 5, anchorSeq: 10,
    }))
  })
}

/**
 * 递增外层 Turn 的重置版本（模拟官方 `disclosureReset.set(...)`）。
 * @param {object} store - 重置版本存储。
 */
function bump(store) {
  TestRenderer.act(() => {
    store.set(store.getSnapshot() + 1)
  })
}

// ── 当前轮：reset 回到展开 ─────────────────────────────────────────────

test('思考路径：手动折叠后外层 reset 回到当前自动状态（展开）', () => {
  const store = createSnapshotStore(0)
  mount(store)
  assert.equal(reasoning.open, true)
  assert.equal(reasoning.following, true)
  TestRenderer.act(() => { reasoning.setOpen(false) })
  assert.equal(reasoning.open, false)
  assert.equal(reasoning.following, false)
  bump(store)
  assert.equal(reasoning.open, true, 'reset 后按当前 autoOpen（true）派生')
  assert.equal(reasoning.following, true, 'reset 后重新跟随自动策略')
})

test('工具路径：手动折叠后外层 reset 回到当前自动状态（展开）', () => {
  const store = createSnapshotStore(0)
  mount(store)
  assert.equal(tool.expanded, true)
  TestRenderer.act(() => { tool.setExpanded(false) })
  assert.equal(tool.expanded, false)
  bump(store)
  assert.equal(tool.expanded, true, 'reset 后按当前 autoOpen（true）派生')
})

test('两条路径共用同一个版本：一次递增同时重置', () => {
  const store = createSnapshotStore(0)
  mount(store)
  TestRenderer.act(() => {
    reasoning.setOpen(false)
    tool.setExpanded(false)
  })
  assert.equal(reasoning.open, false)
  assert.equal(tool.expanded, false)
  bump(store)
  assert.equal(reasoning.open, true)
  assert.equal(tool.expanded, true)
})

test('隐藏不卸载：版本递增发生在同一棵挂载树上', () => {
  const store = createSnapshotStore(0)
  const renderer = mount(store)
  TestRenderer.act(() => { reasoning.setOpen(false) })
  bump(store)
  assert.equal(reasoning.open, true, '没有重挂载也会响应版本变化')
  // 再折叠一次、再重置一次，证明订阅不是一次性的。
  TestRenderer.act(() => { reasoning.setOpen(false) })
  bump(store)
  assert.equal(reasoning.open, true)
  renderer.unmount()
})

// ── 历史轮：reset 回到折叠 ─────────────────────────────────────────────

test('思考路径：历史自动状态（折叠）下 reset 清除手动展开', () => {
  const store = createSnapshotStore(0)
  mount(store, HISTORY_GROUP)
  assert.equal(reasoning.open, false)
  TestRenderer.act(() => { reasoning.setOpen(true) })
  assert.equal(reasoning.open, true)
  assert.equal(reasoning.following, false)
  bump(store)
  assert.equal(reasoning.open, false, 'reset 后按当前 autoOpen（false）派生')
  assert.equal(reasoning.following, true, '手动展开同样被清除——不区分来源')
})

test('工具路径：历史自动状态（折叠）下 reset 清除手动展开', () => {
  const store = createSnapshotStore(0)
  mount(store, HISTORY_GROUP)
  assert.equal(tool.expanded, false)
  TestRenderer.act(() => { tool.setExpanded(true) })
  assert.equal(tool.expanded, true)
  bump(store)
  assert.equal(tool.expanded, false, 'reset 后按当前 autoOpen（false）派生')
})

test('autoOpen 翻转与 reset 同时发生：按翻转后的自动状态派生', () => {
  const store = createSnapshotStore(0)
  const renderer = mount(store)
  TestRenderer.act(() => { reasoning.setOpen(false) })
  // 组收起（autoOpen→false）与 reset 在同一轮发生。
  TestRenderer.act(() => {
    renderer.update(React.createElement(Tree, {
      store, group: HISTORY_GROUP, row: ROW, running: true, step: 5, anchorSeq: 10,
    }))
    store.set(store.getSnapshot() + 1)
  })
  assert.equal(reasoning.open, false)
  assert.equal(reasoning.following, true)
})

// ── 版本未变：人工覆盖持续生效 ─────────────────────────────────────────

test('版本未变时人工覆盖持续生效（不误清）', () => {
  const store = createSnapshotStore(3)
  const renderer = mount(store)
  TestRenderer.act(() => { reasoning.setOpen(false) })
  rerender(renderer, store, CURRENT_GROUP)
  assert.equal(reasoning.open, false, '版本未变不得清空覆盖')
  assert.equal(reasoning.following, false)
})

test('版本初值非零时按「变化」而非「非零」判定', () => {
  const store = createSnapshotStore(5)
  mount(store)
  assert.equal(version, 5)
  TestRenderer.act(() => { reasoning.setOpen(false) })
  assert.equal(reasoning.open, false)
  bump(store)
  assert.equal(version, 6)
  assert.equal(reasoning.open, true)
})

// ── 无 Provider：默认版本 0 ────────────────────────────────────────────

test('无 Provider 时重置版本为 0 且不抛错', () => {
  TestRenderer.act(() => {
    TestRenderer.create(React.createElement(VersionProbe))
  })
  assert.equal(version, 0, '没有外层座位时不应伪造版本变化')
})

// ── 真实组件的接线（不可导入，用源码契约替代） ─────────────────────────

test('两条生产消费链路都订阅版本并传给生产 hook', () => {
  const reasoningSource = readFileSync(
    new URL('../src/client/assistant/AutoReasoningRow.tsx', import.meta.url), 'utf8',
  )
  assert.match(reasoningSource, /useDisclosureResetVersion\(\)/,
    'AutoReasoningRow 必须订阅外层 Turn 的 reset 版本')
  assert.match(reasoningSource, /useAutoDisclosure\(autoOpenFor\(\{[\s\S]*?\}\), resetVersion\)/,
    'AutoReasoningRow 必须把 resetVersion 作为第二个参数传给生产 hook')

  const toolSource = readFileSync(
    new URL('../src/client/tool/use-tool-disclosure.ts', import.meta.url), 'utf8',
  )
  assert.match(toolSource, /useDisclosureResetVersion\(\)/,
    'use-tool-disclosure 必须订阅外层 Turn 的 reset 版本')
  assert.match(toolSource, /useAutoDisclosure\(toolRowAutoOpen\(\{[\s\S]*?\}\), resetVersion\)/,
    'use-tool-disclosure 必须把 resetVersion 作为第二个参数传给生产 hook')
})
