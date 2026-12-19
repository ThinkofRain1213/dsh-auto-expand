import assert from 'node:assert/strict'
import { test } from 'node:test'
import { groupRowAutoOpen, nodeRowCoordinates } from '../src/client/row-auto-open.ts'
import { deriveSettingsCardState } from '../src/client/settings-card-state.ts'

/** 组内新增行的基础输入：开关开、组展开且处于自动窗口。 */
function groupInput(overrides = {}) {
  return {
    enabled: true,
    timing: 'next-call',
    done: false,
    step: 2,
    anchorSeq: 10,
    latestStep: 2,
    latestStartedAnchorSeq: 10,
    groupOpen: true,
    groupAuto: true,
    ...overrides,
  }
}

test('新增组内行：enabled && groupOpen && groupAuto 三合取缺一不可', () => {
  assert.equal(groupRowAutoOpen(groupInput()), true)
  assert.equal(groupRowAutoOpen(groupInput({ enabled: false })), false)
  assert.equal(groupRowAutoOpen(groupInput({ groupOpen: false })), false)
  assert.equal(groupRowAutoOpen(groupInput({ groupAuto: false })), false)
})

test('新增组内行四时机与工具/思考语义一致', () => {
  assert.equal(groupRowAutoOpen(groupInput({ timing: 'self', done: false })), true)
  assert.equal(groupRowAutoOpen(groupInput({ timing: 'self', done: true })), false)
  assert.equal(groupRowAutoOpen(groupInput({ timing: 'next-call', anchorSeq: 10, latestStartedAnchorSeq: 10 })), true)
  assert.equal(groupRowAutoOpen(groupInput({ timing: 'next-call', anchorSeq: 9, latestStartedAnchorSeq: 10 })), false)
  assert.equal(groupRowAutoOpen(groupInput({ timing: 'next-node', step: 2, latestStep: 2 })), true)
  assert.equal(groupRowAutoOpen(groupInput({ timing: 'next-node', step: 1, latestStep: 2 })), false)
  assert.equal(groupRowAutoOpen(groupInput({ timing: 'group', done: true, anchorSeq: 0, latestStartedAnchorSeq: 99 })), true)
})

test('新增组内行坐标缺失时 fail-open，不误收新出现的行', () => {
  assert.equal(groupRowAutoOpen(groupInput({ timing: 'next-call', anchorSeq: undefined, latestStartedAnchorSeq: 99 })), true)
  assert.equal(groupRowAutoOpen(groupInput({ timing: 'next-node', step: undefined, latestStep: 99 })), true)
})

test('nodeRowCoordinates 从 ChatNode 的 location/anchorSeq 取坐标', () => {
  assert.deepEqual(nodeRowCoordinates({ anchorSeq: 7, location: { kind: 'step', step: { step: 3 } } }),
    { step: 3, anchorSeq: 7 })
  assert.deepEqual(nodeRowCoordinates(undefined), { step: undefined, anchorSeq: undefined })
  assert.deepEqual(nodeRowCoordinates({ anchorSeq: 7, location: { kind: 'turn' } }), { step: undefined, anchorSeq: 7 })
})

test('新设置门控：命令/上下文受组总开关与自身开关锁，当前轮提示独立', () => {
  const base = {
    groupAutoExpand: true,
    reasoningAutoExpand: true,
    toolAutoExpand: true,
    commandAutoExpand: true,
    contextAutoExpand: false,
    turnNoticeAutoExpand: true,
    groupCollapseTiming: 'group',
    groupCollapseCondition: 'always',
    groupHeightMode: 'off',
    groupHeightUnlimited: false,
  }
  let state = deriveSettingsCardState(base)
  assert.deepEqual(state.command, { checked: true, locked: false, gatedText: false })
  assert.deepEqual(state.commandTiming, { locked: false, gate: 'none' })
  assert.deepEqual(state.context, { checked: false, locked: false, gatedText: false })
  assert.deepEqual(state.contextTiming, { locked: true, gate: 'own' })
  assert.deepEqual(state.turnNotice, { checked: true, locked: false, gatedText: false })

  state = deriveSettingsCardState({ ...base, groupAutoExpand: false })
  assert.deepEqual(state.command, { checked: true, locked: true, gatedText: true })
  assert.deepEqual(state.commandTiming, { locked: true, gate: 'workGroup' })
  assert.deepEqual(state.context, { checked: false, locked: true, gatedText: true })
  assert.deepEqual(state.contextTiming, { locked: true, gate: 'workGroup' })
  assert.equal(state.turnNotice.locked, false, '当前轮提示不在操作组内，不受总开关影响')

  state = deriveSettingsCardState({ ...base, commandAutoExpand: false, contextAutoExpand: true })
  assert.deepEqual(state.commandTiming, { locked: true, gate: 'own' })
  assert.deepEqual(state.contextTiming, { locked: false, gate: 'none' })
})
