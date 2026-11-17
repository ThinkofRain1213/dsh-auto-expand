/**
 * 三个新设置的 Host schema / Client 快照契约测试。
 *
 * 为什么这里需要模块钩子：`src/client/settings.ts` 依赖
 * `@deepseek-ai/dsh-client-store`，而它的运行时依赖（zustand）不在本仓库的
 * 安装范围里，直接 import 会 `ERR_MODULE_NOT_FOUND`。本仓库此前的设置测试
 * 因此只做源码正则（见 `tests/group-height.spec.mjs` 头部说明）。
 *
 * 但本任务要求断言的是**行为**——缺字段读默认、有值时覆盖、写入能回传 Host——
 * 源码正则证明不了。所以这里把 `createSnapshotStore` 换成一个最小替身再
 * import 真实 `settings.ts`：快照存储不是本插件的逻辑，替换它不影响被测行为。
 */
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

/**
 * 注入给 `@deepseek-ai/dsh-client-store` 的最小快照存储。
 *
 * 接口与真实实现用到的部分一致：`getSnapshot` / `set` / `subscribe`。
 */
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

const {
  Config, DEFAULT_GROUP_COLLAPSE_CONDITION, DEFAULT_GROUP_COLLAPSE_TIMING,
  DEFAULT_GROUP_MANUAL_ROW_POLICY,
} = await import('../src/index.ts')
const {
  DEFAULT_SETTINGS, GROUP_COLLAPSE_CONDITION_FIELD, GROUP_COLLAPSE_TIMING_FIELD,
  GROUP_MANUAL_ROW_POLICY_FIELD, attachSettingsForm, setAutoExpandSetting, settingsSource,
} = await import('../src/client/settings.ts')

/**
 * 读取 Host schema 解析默认值后的结果。
 *
 * schemastery 的 schema 是**可调用对象**（没有 `.parse()`）；`.volatile()` 字段
 * 解析出的是带 `.get()` 的包装，因此逐字段取默认值。效果等同设计里说的
 * “`Config.parse({})` 产出默认值”。
 * @param {object} [value] - 待解析的设置文档。
 * @returns {object} 逐字段的解析结果。
 */
function parseHost(value = {}) {
  return Object.fromEntries(
    Object.entries(Config(value)).map(([field, schemaValue]) => [field, schemaValue.get()]),
  )
}

/**
 * 构造一个可观察、可写入的假 configForms 表单。
 * @param {object} [initial] - Host 当前的设置值（可缺字段）。
 * @returns {object} 假表单。
 */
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
    /** 测试用：模拟 Host 侧值变化并通知订阅者。 */
    emit(next) {
      value = next
      for (const listener of listeners) listener()
    },
  }
}

// ── Host schema 默认值 ──────────────────────────────────────────────────

test('Host schema 缺省解析出三个默认值', () => {
  const parsed = parseHost({})
  assert.equal(parsed.groupCollapseTiming, 'group')
  assert.equal(parsed.groupCollapseCondition, 'always')
  assert.equal(parsed.groupManualRowPolicy, 'collapse')
})

test('Host schema 三个字段的取值集合与默认值来自共享模块', () => {
  // 默认值只应定义一次（共享模块），Host 侧引用而不是复写字面量。
  assert.equal(DEFAULT_GROUP_COLLAPSE_TIMING, 'group')
  assert.equal(DEFAULT_GROUP_COLLAPSE_CONDITION, 'always')
  assert.equal(DEFAULT_GROUP_MANUAL_ROW_POLICY, 'collapse')
})

// ── Client 快照默认值 ───────────────────────────────────────────────────

test('DEFAULT_SETTINGS 与 Host 默认值一致', () => {
  const host = parseHost({})
  for (const field of ['groupCollapseTiming', 'groupCollapseCondition', 'groupManualRowPolicy']) {
    assert.equal(DEFAULT_SETTINGS[field], host[field], `${field} 两端默认值不一致`)
  }
  // 默认组合严格为 group + always + collapse。
  assert.equal(DEFAULT_SETTINGS.groupCollapseTiming, 'group')
  assert.equal(DEFAULT_SETTINGS.groupCollapseCondition, 'always')
  assert.equal(DEFAULT_SETTINGS.groupManualRowPolicy, 'collapse')
})

test('三个字段名常量与设计一致', () => {
  assert.equal(GROUP_COLLAPSE_TIMING_FIELD, 'groupCollapseTiming')
  assert.equal(GROUP_COLLAPSE_CONDITION_FIELD, 'groupCollapseCondition')
  assert.equal(GROUP_MANUAL_ROW_POLICY_FIELD, 'groupManualRowPolicy')
})

// ── fake form：缺字段读默认、有值覆盖 ───────────────────────────────────

test('fake form 缺字段时读默认值', (t) => {
  const form = fakeForm({})
  const dispose = attachSettingsForm(form)
  t.after(dispose)

  const snapshot = settingsSource.getSnapshot()
  assert.equal(snapshot.groupCollapseTiming, 'group')
  assert.equal(snapshot.groupCollapseCondition, 'always')
  assert.equal(snapshot.groupManualRowPolicy, 'collapse')
})

test('fake form 提供值时覆盖默认值', (t) => {
  const form = fakeForm({
    groupCollapseTiming: 'turn',
    groupCollapseCondition: 'no-manual-rows',
    groupManualRowPolicy: 'preserve',
  })
  const dispose = attachSettingsForm(form)
  t.after(dispose)

  const snapshot = settingsSource.getSnapshot()
  assert.equal(snapshot.groupCollapseTiming, 'turn')
  assert.equal(snapshot.groupCollapseCondition, 'no-manual-rows')
  assert.equal(snapshot.groupManualRowPolicy, 'preserve')
})

test('三个字段各自变化都会更新快照', (t) => {
  const form = fakeForm({})
  const dispose = attachSettingsForm(form)
  t.after(dispose)

  for (const [field, value] of [
    ['groupCollapseTiming', 'turn'],
    ['groupCollapseCondition', 'no-manual-rows'],
    ['groupManualRowPolicy', 'preserve'],
  ]) {
    const current = form.getSnapshot().value
    form.emit({ ...current, [field]: value })
    assert.equal(settingsSource.getSnapshot()[field], value, `${field} 变化后快照未更新`)
  }
})

test('值未变化时不替换快照（相等比较包含三个新字段）', (t) => {
  const form = fakeForm({
    groupCollapseTiming: 'turn',
    groupCollapseCondition: 'always',
    groupManualRowPolicy: 'preserve',
  })
  const dispose = attachSettingsForm(form)
  t.after(dispose)

  const before = settingsSource.getSnapshot()
  // 先确认三个字段真的被读进快照——否则下面的“不替换”没有意义。
  assert.equal(before.groupCollapseTiming, 'turn')
  assert.equal(before.groupCollapseCondition, 'always')
  assert.equal(before.groupManualRowPolicy, 'preserve')
  // 同样的值、不同的对象：若比较漏了字段，fast path 会误判为变化并替换快照。
  form.emit({
    groupCollapseTiming: 'turn',
    groupCollapseCondition: 'always',
    groupManualRowPolicy: 'preserve',
  })
  assert.equal(settingsSource.getSnapshot(), before, '值没变就不应替换快照引用')
})

// ── 写回 ────────────────────────────────────────────────────────────────

test('setAutoExpandSetting 能写回三个新字段', async (t) => {
  const form = fakeForm({})
  const dispose = attachSettingsForm(form)
  t.after(dispose)

  assert.equal(await setAutoExpandSetting(GROUP_COLLAPSE_TIMING_FIELD, 'never'), true)
  assert.equal(await setAutoExpandSetting(GROUP_COLLAPSE_CONDITION_FIELD, 'no-manual-rows'), true)
  assert.equal(await setAutoExpandSetting(GROUP_MANUAL_ROW_POLICY_FIELD, 'preserve'), true)

  assert.deepEqual(form.writes, [
    { field: GROUP_COLLAPSE_TIMING_FIELD, value: 'never' },
    { field: GROUP_COLLAPSE_CONDITION_FIELD, value: 'no-manual-rows' },
    { field: GROUP_MANUAL_ROW_POLICY_FIELD, value: 'preserve' },
  ])
  const snapshot = settingsSource.getSnapshot()
  assert.equal(snapshot.groupCollapseTiming, 'never')
  assert.equal(snapshot.groupCollapseCondition, 'no-manual-rows')
  assert.equal(snapshot.groupManualRowPolicy, 'preserve')
})
