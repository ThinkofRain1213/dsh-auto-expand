/**
 * 高度应用范围的 Host schema / Client 旧配置迁移契约。
 *
 * 快照存储替换与 group-collapse-settings.spec.mjs 相同：只替换缺失的
 * 外部 store，被测的 settings.ts、schema 与迁移逻辑都运行真实实现。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const SNAPSHOT_STORE_STUB = `
export function createSnapshotStore(initial) {
  let value = initial
  const listeners = new Set()
  return {
    getSnapshot: () => value,
    set(next) {
      value = next
      for (const listener of listeners) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
`

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-client-store') {
      return {
        url: `data:text/javascript,${encodeURIComponent(SNAPSHOT_STORE_STUB)}`,
        shortCircuit: true,
      }
    }
    return nextResolve(specifier, context)
  },
})

const { Config } = await import('../src/index.ts')
const {
  DEFAULT_GROUP_HEIGHT_MODE, GROUP_HEIGHT_MODE_FIELD, GROUP_HEIGHT_MODES,
} = await import('../src/client/group-height.ts')
const {
  DEFAULT_SETTINGS, attachSettingsForm, setAutoExpandSetting, settingsSource,
} = await import('../src/client/settings.ts')

/** 构造可观察、可写回的最小 configForms 表单。 */
function fakeForm(initial = {}) {
  let value = initial
  const listeners = new Set()
  const writes = []
  return {
    writes,
    getSnapshot: () => ({ value }),
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set: async (field, next) => {
      writes.push({ field, value: next })
      value = { ...value, [field]: next }
      for (const listener of listeners) listener()
      return true
    },
    emit(next) {
      value = next
      for (const listener of listeners) listener()
    },
  }
}

test('Host 新配置缺省时保留 undefined，由 Client 应用新默认 off', () => {
  const parsed = Config({})
  assert.equal(parsed.groupHeightMode.get(), undefined)
  assert.equal(parsed.groupHeightHistory.get(), undefined)
})

test('Host 保留旧 history=true，且不会同时生成新字段值', () => {
  const parsed = Config({ groupHeightHistory: true })
  assert.equal(parsed.groupHeightHistory.get(), true)
  assert.equal(parsed.groupHeightMode.get(), undefined)
})

test('Host 从纯模块取得三档列表与默认值，并接受全部三档', () => {
  assert.deepEqual([...GROUP_HEIGHT_MODES], ['off', 'auto-expand', 'all'])
  assert.equal(DEFAULT_GROUP_HEIGHT_MODE, 'off')
  for (const mode of GROUP_HEIGHT_MODES) {
    assert.equal(Config({ groupHeightMode: mode }).groupHeightMode.get(), mode)
  }
})

test('DEFAULT_SETTINGS 显式以 off 为高度范围默认值', () => {
  assert.equal(DEFAULT_SETTINGS.groupHeightMode, 'off')
  assert.equal(DEFAULT_SETTINGS.groupHeightMode, DEFAULT_GROUP_HEIGHT_MODE)
  assert.equal(Object.hasOwn(DEFAULT_SETTINGS, 'groupHeightHistory'), false)
})

test('Client 缺新字段时把旧 history=true 迁移为 all', (t) => {
  const dispose = attachSettingsForm(fakeForm({ groupHeightHistory: true }))
  t.after(dispose)
  assert.equal(settingsSource.getSnapshot().groupHeightMode, 'all')
})

test('Client 显式旧 history=false 保留 auto-expand，完全缺失才用新默认 off', (t) => {
  const form = fakeForm({ groupHeightHistory: false })
  const dispose = attachSettingsForm(form)
  t.after(dispose)
  assert.equal(settingsSource.getSnapshot().groupHeightMode, 'auto-expand')

  form.emit({})
  assert.equal(settingsSource.getSnapshot().groupHeightMode, 'off')
})

test('Client 新字段 off 优先于旧 history=true', (t) => {
  const dispose = attachSettingsForm(fakeForm({
    groupHeightMode: 'off',
    groupHeightHistory: true,
  }))
  t.after(dispose)
  assert.equal(settingsSource.getSnapshot().groupHeightMode, 'off')
})

test('setAutoExpandSetting 把高度范围写回 Host', async (t) => {
  const form = fakeForm({})
  const dispose = attachSettingsForm(form)
  t.after(dispose)

  assert.equal(await setAutoExpandSetting(GROUP_HEIGHT_MODE_FIELD, 'all'), true)
  assert.deepEqual(form.writes, [{ field: 'groupHeightMode', value: 'all' }])
  assert.equal(settingsSource.getSnapshot().groupHeightMode, 'all')
})

test('快照相等比较覆盖 groupHeightMode，快照不再暴露旧布尔字段', (t) => {
  const form = fakeForm({ groupHeightMode: 'all', groupHeightHistory: false })
  const dispose = attachSettingsForm(form)
  t.after(dispose)

  const before = settingsSource.getSnapshot()
  assert.equal(Object.hasOwn(before, 'groupHeightHistory'), false)
  form.emit({ groupHeightMode: 'all', groupHeightHistory: true })
  assert.equal(settingsSource.getSnapshot(), before, '新字段不变时旧布尔不得影响快照引用')

  form.emit({ groupHeightMode: 'off', groupHeightHistory: true })
  const next = settingsSource.getSnapshot()
  assert.notEqual(next, before, 'mode 变化必须替换快照')
  assert.equal(next.groupHeightMode, 'off')
})

test('AutoGroupSeat 只把 groupHeightMode 传给 groupHeight 的 mode', () => {
  const source = readFileSync(new URL('../src/client/flow/AutoGroupSeat.tsx', import.meta.url), 'utf8')
  const call = /const height = groupHeight\(\{([\s\S]*?)\n  \}\)/.exec(source)
  assert.ok(call, '找不到 AutoGroupSeat 的 groupHeight 调用')
  assert.match(call[1], /mode:\s*settings\.groupHeightMode/)
  assert.doesNotMatch(call[1], /\bhistory\s*:/)
})
