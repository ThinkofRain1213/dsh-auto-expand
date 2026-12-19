/**
 * 包裹的生命周期韧性。
 *
 * 背景（真实故障）：`dsh-project-groups` 启停会改变 profile patch 列表，
 * 触发插件图重新组合。此时本插件可能被**先重新应用、后销毁旧实例**（销毁
 * 是异步的），或槽位条目被**重建**成新对象。
 *
 * 旧实现有三处会让包裹永久丢失：
 *  1. `wrapEntry` 用单个所有权令牌 —— 新实例接管后，旧实例先销毁会把包裹
 *     撤掉（D099 逆序销毁）；
 *  2. `installWrappers` 用 `done` 集合一次性锁定 —— 条目被重建后，
 *     `slots/changed` 再来也不会重新包裹；
 *  3. `tool` 重试被「只打印一次日志」的标志短路 —— tool 条目单独重建后
 *     永远不再尝试。
 *
 * 这三条都会表现为「自动展开突然失效，直到重启」。本文件钉住修复后的契约。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { NOOP, wrapEntry } from '../src/client/wrap.ts'
import { installWrappers } from '../src/client/install-wrappers.ts'

/** 一个可包裹的假组件。 */
function component(name) {
  const fn = function fakeComponent() {}
  Object.defineProperty(fn, 'name', { value: name })
  return fn
}

/** 构造一条假 entry。 */
function entry(key, inner) {
  return { component: inner, options: key === undefined ? {} : { key } }
}

const FLOW = 'conversation.chat.flow'
const NODE = 'conversation.chat.node'

/** 构造一个只提供 `entries` + `on` 的可控 slots context。 */
function createContext(records) {
  const listeners = new Map()
  return {
    slots: {
      entries: key => records.get(key) ?? [],
    },
    on: (event, callback) => {
      const list = listeners.get(event) ?? []
      list.push(callback)
      listeners.set(event, list)
      return () => {
        const index = list.indexOf(callback)
        if (index >= 0) list.splice(index, 1)
      }
    },
    emit: (event, key) => {
      for (const callback of listeners.get(event) ?? []) callback(key)
    },
  }
}

/** 三个官方组件。 */
const OFFICIAL = {
  flow: component('OfficialFlow'),
  assistant: component('OfficialAssistant'),
  tool: component('OfficialTool'),
}

/** 三个插件组件（tool 的工厂返回稳定组件，便于精确断言）。 */
const AUTO_TOOL = component('AutoTool')
const COMPONENTS = {
  flow: component('AutoFlow'),
  assistant: component('AutoAssistant'),
  tool: () => AUTO_TOOL,
}

/** 新建一套官方 entry。 */
function officialRecords() {
  return new Map([
    [FLOW, [entry(undefined, OFFICIAL.flow)]],
    [NODE, [
      entry('assistant-step', OFFICIAL.assistant),
      entry('tool-call', OFFICIAL.tool),
    ]],
  ])
}

test('新实例接管既有包裹：旧实例的还原不得撤掉它', () => {
  const official = component('Official')
  const target = entry(undefined, official)

  // 实例 A 先包裹。
  const restoreA = wrapEntry([target], { slot: 'conversation.chat.flow' },
    () => component('OuterA'), '[test]')
  assert.notEqual(restoreA, NOOP)
  const wrapped = target.component

  // 实例 B 在 A 尚未销毁时应用：应接管而非放弃。
  const restoreB = wrapEntry([target], { slot: 'conversation.chat.flow' },
    () => component('OuterB'), '[test]')
  assert.notEqual(restoreB, NOOP, '新实例应接管既有包裹')

  // A 的异步销毁晚到：不得把 B 接管后的组件撤掉。
  restoreA()
  assert.notEqual(target.component, official, '旧实例的还原把包裹撤掉了（自动展开会失效）')

  // B 正常销毁时才恢复官方组件。
  restoreB()
  assert.equal(target.component, official, 'B 销毁后应恢复官方组件')
})

test('条目被重建后，slots/changed 能重新包裹', (t) => {
  // 包裹成功会打印一次预期诊断；按用例静默，避免污染测试输出。
  t.mock.method(console, 'info', () => {})
  const records = officialRecords()
  const ctx = createContext(records)

  const dispose = installWrappers(ctx, COMPONENTS)
  const firstFlow = records.get(FLOW)[0]
  assert.notEqual(firstFlow.component, OFFICIAL.flow, '首次应完成包裹')

  // 模拟插件图重组：槽位条目被重建成全新对象，组件回到官方实现。
  const rebuilt = entry(undefined, OFFICIAL.flow)
  records.set(FLOW, [rebuilt])
  ctx.emit('slots/changed', FLOW)

  assert.notEqual(rebuilt.component, OFFICIAL.flow,
    '条目重建后未重新包裹（自动展开会失效）')

  dispose()
  assert.equal(rebuilt.component, OFFICIAL.flow, '销毁后应恢复官方组件')
})

test('仅 tool 条目重建后，也要重新包裹（日志标志不得压掉重试）', (t) => {
  // 包裹成功会打印一次预期诊断；按用例静默，避免污染测试输出。
  t.mock.method(console, 'info', () => {})
  const records = officialRecords()
  const ctx = createContext(records)

  const dispose = installWrappers(ctx, COMPONENTS)
  const [assistantEntry, firstTool] = records.get(NODE)
  assert.notEqual(firstTool.component, OFFICIAL.tool, '首次应完成 tool 包裹')

  // 只重建 tool-call：assistant-step 保持原对象。
  const rebuiltTool = entry('tool-call', OFFICIAL.tool)
  records.set(NODE, [assistantEntry, rebuiltTool])
  ctx.emit('slots/changed', NODE)

  assert.notEqual(rebuiltTool.component, OFFICIAL.tool,
    'tool 条目重建后未重新包裹（tool 报告只打印一次，不能连重试一起短路）')

  dispose()
  assert.equal(rebuiltTool.component, OFFICIAL.tool, '销毁后应恢复官方组件')
  assert.equal(assistantEntry.component, OFFICIAL.assistant, '其余目标也应恢复')
})

test('包裹后 entry 被冻结：dispose 不抛错且其余目标仍恢复', (t) => {
  // 包裹成功会打印一次预期诊断；按用例静默，避免污染测试输出。
  t.mock.method(console, 'info', () => {})
  const records = officialRecords()
  const ctx = createContext(records)

  const dispose = installWrappers(ctx, COMPONENTS)
  const [flowEntry] = records.get(FLOW)
  const [assistantEntry, toolEntry] = records.get(NODE)
  const wrappedFlow = flowEntry.component
  assert.notEqual(wrappedFlow, OFFICIAL.flow, '首次应完成包裹')

  // 包裹完成后 entry 才被冻结：还原写入会失败。
  Object.freeze(flowEntry)

  const errors = []
  const originalError = console.error
  console.error = (...args) => { errors.push(args) }
  try {
    assert.doesNotThrow(() => dispose(), '冻结 entry 的还原不得抛出')
  } finally {
    console.error = originalError
  }

  // 单个目标还原失败不能阻断其余目标。
  assert.equal(assistantEntry.component, OFFICIAL.assistant, '其余目标必须恢复')
  assert.equal(toolEntry.component, OFFICIAL.tool, '其余目标必须恢复')
  assert.equal(flowEntry.component, wrappedFlow, '冻结目标保持原状，不伪造还原成功')
  assert.equal(errors.length, 1, '还原失败应记录一次错误日志')
})
