import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installWrappers } from '../src/client/install-wrappers.ts'

/** 构造只含 entries 与 slots/changed 的最小 client context。 */
function fakeContext(records) {
  const listeners = new Map()
  return {
    slots: { entries: slot => records.get(slot) ?? [] },
    on(event, callback) {
      const list = listeners.get(event) ?? []
      list.push(callback)
      listeners.set(event, list)
      return () => list.splice(list.indexOf(callback), 1)
    },
    emit(event, slot) {
      for (const callback of listeners.get(event) ?? []) callback(slot)
    },
  }
}

function entry(key, component) {
  return { component, options: key === undefined ? {} : { key } }
}

function component(name) {
  const C = () => null
  Object.defineProperty(C, 'name', { value: name })
  return C
}

function setup() {
  const official = {
    flow: component('Flow'), assistant: component('Assistant'), tool: component('ToolCall'),
    context: component('Context'), skill: component('Skill'), team: component('Team'),
  }
  const records = new Map([
    ['conversation.chat.flow', [entry(undefined, official.flow)]],
    ['conversation.chat.node', [
      entry('assistant-step', official.assistant),
      entry('tool-call', official.tool),
      entry('context', official.context),
    ]],
    ['tool.call.toolview', [entry('skill', official.skill)]],
    ['conversation.chat.commandview', [entry('team', official.team)]],
  ])
  const wrapped = {
    flow: component('WrappedFlow'), assistant: component('WrappedAssistant'), tool: () => component('WrappedTool'),
    context: component('WrappedContext'), skill: component('WrappedSkill'),
    team: component('WrappedTeam'), compaction: component('WrappedCompaction'),
    factory: () => component('WrappedCompaction'),
  }
  const extras = [
    { id: 'extra-context', slot: 'conversation.chat.node', key: 'context', make: () => wrapped.context },
    { id: 'extra-skill', slot: 'tool.call.toolview', key: 'skill', make: () => wrapped.skill },
    { id: 'extra-team', slot: 'conversation.chat.commandview', key: 'team', make: () => wrapped.team },
    { id: 'extra-factory', slot: 'conversation.chat.node', key: 'compaction', make: wrapped.factory },
  ]
  return { official, records, wrapped, extras }
}

test('额外目标：按 key 包裹 toolflow/node/commandview，并在子槽变化后重试/销毁恢复', (t) => {
  t.mock.method(console, 'info', () => {})
  const { official, records, wrapped, extras } = setup()
  const ctx = fakeContext(records)
  const components = {
    flow: wrapped.flow,
    assistant: wrapped.assistant,
    tool: wrapped.tool,
    extra: extras,
  }
  const dispose = installWrappers(ctx, components, '[extra]')
  const [, contextEntry, skillEntry, teamEntry] = [
    records.get('conversation.chat.node')[0],
    records.get('conversation.chat.node')[2],
    records.get('tool.call.toolview')[0],
    records.get('conversation.chat.commandview')[0],
  ]
  assert.equal(typeof contextEntry.component, 'function')
  assert.notEqual(contextEntry.component, official.context)
  assert.notEqual(skillEntry.component, official.skill)
  assert.notEqual(teamEntry.component, official.team)

  // 子槽晚到 / 重建：只有 slot 变化事件能触发 retry；不监听就会永远漏包。
  const rebuiltSkill = entry('skill', official.skill)
  records.set('tool.call.toolview', [rebuiltSkill])
  ctx.emit('slots/changed', 'tool.call.toolview')
  assert.notEqual(rebuiltSkill.component, official.skill)

  const rebuiltTeam = entry('team', official.team)
  records.set('conversation.chat.commandview', [rebuiltTeam])
  ctx.emit('slots/changed', 'conversation.chat.commandview')
  assert.notEqual(rebuiltTeam.component, official.team)

  dispose()
  assert.equal(rebuiltSkill.component, official.skill, '销毁后恢复官方 skill 组件')
  assert.equal(rebuiltTeam.component, official.team, '销毁后恢复官方 team 组件')
  assert.equal(records.get('conversation.chat.node')[2].component, official.context,
    '销毁后恢复官方 context 组件')
})

test('额外工厂目标：对包装目标传入 inner，释放时恢复', (t) => {
  t.mock.method(console, 'info', () => {})
  const { official, records, wrapped, extras } = setup()
  records.get('conversation.chat.node').push(entry('compaction', component('Compaction')))
  const originalCompaction = records.get('conversation.chat.node').find(item => item.options.key === 'compaction').component
  const innerSeen = []
  const wrappedCompaction = component('WrappedFactoryCompaction')
  const factory = (inner) => {
    innerSeen.push(inner)
    return wrappedCompaction
  }
  const ctx = fakeContext(records)
  const dispose = installWrappers(ctx, {
    flow: wrapped.flow,
    assistant: wrapped.assistant,
    tool: wrapped.tool,
    extra: extras.map(item => item.id === 'extra-factory' ? { ...item, make: factory } : item),
  }, '[factory]')
  const compaction = records.get('conversation.chat.node').find(item => item.options.key === 'compaction')
  assert.equal(innerSeen.length, 1)
  assert.equal(innerSeen[0], originalCompaction, '工厂收到原 inner')
  assert.equal(typeof compaction.component, 'function')
  assert.notEqual(compaction.component, originalCompaction)
  dispose()
  assert.equal(compaction.component, originalCompaction, '工厂释放后恢复原 inner')
})
