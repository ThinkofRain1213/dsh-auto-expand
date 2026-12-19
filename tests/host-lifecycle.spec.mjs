/**
 * Host 生命周期与客户端设置源生命周期的契约。
 *
 * ## 为什么需要这一层
 *
 * 这两条路径的缺陷都**不报错、只在特定时序下发生**：
 *
 *  - **Host apply**：`ctx.get('settings')` 在 apply 时刻读取，服务晚到就永久
 *    错过 —— 插件详情页会同时出现官方自动设置页和本插件卡片；清理时若策略
 *    没有归属 fiber，注销函数永远不会被调用。缺服务若走 `ready=false` 式禁用，
 *    核心展开也会一起消失。这些都是「代码能跑、只是行为错」。
 *  - **设置源**：`syncFrom` 的等值链漏一个字段，该字段就能改、能写、但渲染层
 *    不跟随；`writeSeq` 若在「同值 no-op」上也递增，no-op 会取代更早一次
 *    尚未结算的失败，让那次失败失去对账资格，快照永远停在乐观值上。
 *  - **存量非法高度值**：Task 10 一度让 Host schema 的 `z.transform` 在解析
 *    设置文档时抛 `ValidationError`。schema 由 Loader 在**激活期**解析，因此
 *    一个旧版本写下的 `NaN` / `1e308` 就足以让整个 Host 半边加载失败：
 *    `apply` 不运行 → `configForms` 接管不上 → 用户失去「把值改回 100」的
 *    修复入口。这是本节后半段的契约。
 *
 * 因此本文件用**假 cordis context + 假 configForms 表单**驱动真实 `apply` /
 * `settings.ts`，只替换与本契约无关的宿主实现（`@deepseek-ai/dsh-client-store`
 * 的引擎依赖 `zustand` 未安装，按官方 `createSnapshotStore` 语义打桩）。
 */
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

/** `@deepseek-ai/dsh-client-store` 的最小快照实现（与官方 set/update 语义一致）。 */
const storeStub = `
export function createSnapshotStore(initial) {
  let value = initial
  const listeners = new Set()
  const notify = () => {
    for (const listener of [...listeners]) listener()
  }
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next) {
      value = next
      notify()
    },
    update(mutator) {
      const draft = { ...value }
      mutator(draft)
      value = draft
      notify()
    },
  }
}
export function defineStore() {
  return {}
}
`

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-client-store') {
      return { url: `data:text/javascript,${encodeURIComponent(storeStub)}`, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

// 必须在 `registerHooks` 之后动态导入：静态导入的整个图在求值前就完成链接。
const {
  apply, Config: HostConfig, GROUP_HEIGHT_PERCENT_FIELD,
} = await import('../src/index.ts')
const {
  DEFAULT_SETTINGS, attachSettingsForm, setAutoExpandSetting, settingsSource,
} = await import('../src/client/settings.ts')
const { groupHeight } = await import('../src/client/group-height.ts')
const { MAX_GROUP_HEIGHT_PERCENT } = await import('../src/shared/group-height-validation.ts')

// ── Host apply 生命周期 ────────────────────────────────────────────────

/**
 * 构造 fake cordis context。
 *
 * `inject` 按 cordis 的可选注入语义：依赖就绪时执行回调；这里把「就绪」
 * 交给测试显式触发，从而能观察**晚到**与**重复进入**两个窗口。
 * @returns fake ctx 与内部记录。
 */
function makeHostHarness() {
  const injectCalls = []
  const callbacks = []
  const configureCalls = []
  const disposedOwners = []
  const effects = []

  const settings = {
    configure(presentation, owner) {
      configureCalls.push({ presentation, owner })
      return () => { disposedOwners.push(owner) }
    },
  }

  /** 注入回调收到的子作用域（只带 `effect` 与 `settings`）。 */
  const scope = {
    effect(callback, label) {
      const dispose = callback()
      effects.push({ label, dispose })
      return dispose
    },
    settings,
  }

  const ctx = {
    /** 插件自己的 fiber：策略归属与清理身份。 */
    fiber: { plugin: 'dsh-auto-expand' },
    inject(deps, callback) {
      injectCalls.push([...deps])
      callbacks.push(() => callback(scope))
      return () => {}
    },
  }

  return { ctx, injectCalls, callbacks, configureCalls, disposedOwners, effects }
}

test('Host apply 晚到：settings 就绪前不注册，就绪后恰好注册一次', () => {
  const harness = makeHostHarness()

  apply(harness.ctx)

  assert.deepEqual(harness.injectCalls, [['settings']],
    'Host 只依赖 settings 一个可选服务')
  assert.equal(harness.configureCalls.length, 0,
    'settings 尚未就绪时不得 configure（否则拿到的是 undefined）')

  harness.callbacks[0]()

  assert.equal(harness.configureCalls.length, 1, 'settings 就绪后必须注册一次')
  assert.deepEqual(harness.configureCalls[0].presentation, { auto: false },
    '策略内容：关闭自动生成的设置页（本插件有自己的卡片）')
  assert.equal(harness.configureCalls[0].owner, harness.ctx.fiber,
    '策略必须归属本插件 fiber，否则无法随插件卸载注销')
  assert.deepEqual(harness.effects.map(effect => effect.label),
    ['dsh-auto-expand: 设置页策略'])
})

test('Host 清理：effect 的 disposer 必须注销 configure 返回的策略', () => {
  const harness = makeHostHarness()
  apply(harness.ctx)
  harness.callbacks[0]()

  assert.equal(harness.disposedOwners.length, 0, '注册阶段不得立刻注销')
  harness.effects[0].dispose()

  assert.deepEqual(harness.disposedOwners, [harness.ctx.fiber],
    'effect disposer 必须调用官方 configure 的注销函数')
})

test('Host 重复进入：每次激活独立注册、独立清理，不串所有权', () => {
  const harness = makeHostHarness()
  apply(harness.ctx)

  // 同一个注入回调被再次执行（依赖短暂不可用后恢复）。
  harness.callbacks[0]()
  harness.callbacks[0]()

  assert.equal(harness.configureCalls.length, 2, '每次进入各注册一次策略')
  assert.equal(harness.effects.length, 2, '每次进入各有一个 effect')

  harness.effects[0].dispose()
  assert.equal(harness.disposedOwners.length, 1, '只清理自己那一次')
  harness.effects[1].dispose()
  assert.equal(harness.disposedOwners.length, 2, '两次都清理完')

  // 两次都归属同一插件 fiber：重复进入不得把策略挂到别的 fiber 上。
  assert.ok(harness.configureCalls.every(call => call.owner === harness.ctx.fiber))
})

test('settings 永久缺失：apply 不抛错、不禁用，也不注册策略', () => {
  const harness = makeHostHarness()

  assert.equal(apply(harness.ctx), undefined, 'apply 是同步函数，不返回 Promise')

  assert.equal(harness.configureCalls.length, 0, '缺少 settings 时不注册策略')
  assert.equal(harness.effects.length, 0, '缺少 settings 时不登记 effect')
  // 用户裁决：缺设置服务只降低可配置性，不关闭插件、不引入 ready=false。
})

// ── 客户端设置源生命周期 ───────────────────────────────────────────────

/**
 * 构造一个有状态的假 `configForms` 表单。
 *
 * 快照形状与官方 `ConfigForm.getSnapshot()` 一致（本插件只读 `value`）；
 * `publish` 模拟 Host 文档被另一端写入 / 官方 recovery 读到新值。
 * @param value - 初始设置文档。
 * @returns 表单与外部发布入口。
 */
function makeForm(value) {
  let current = { value: { ...value } }
  const listeners = new Set()
  return {
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: async () => true,
    /** 模拟 Host 文档的外部变化。 */
    publish(next) {
      current = { value: next }
      for (const listener of [...listeners]) listener()
    },
  }
}

/**
 * 记录 `settingsSource` 的每一次快照替换，并在用例结束时退订。
 * @param t - Node test context（用于注册 cleanup）。
 * @returns 快照序列（调用方负责在每轮后清空）。
 */
function recordSnapshots(t) {
  const snapshots = []
  const unsubscribe = settingsSource.subscribe(() => {
    snapshots.push(settingsSource.getSnapshot())
  })
  t.after(unsubscribe)
  return snapshots
}

test('逐字段 sync：十二个字段任一变化都只通知一次', (t) => {
  const form = makeForm(DEFAULT_SETTINGS)
  t.after(attachSettingsForm(form))
  const snapshots = recordSnapshots(t)

  /** 每个字段换成一个与默认值不同的值。 */
  const changes = {
    groupAutoExpand: false,
    groupCollapseTiming: 'turn',
    groupCollapseCondition: 'no-manual-rows',
    groupManualRowPolicy: 'preserve',
    reasoningAutoExpand: false,
    toolAutoExpand: false,
    reasoningCollapseTiming: 'self',
    toolCollapseTiming: 'group',
    inspectButtonHideScope: 'off',
    groupHeightMode: 'all',
    groupHeightUnlimited: true,
    groupHeightPercent: 150,
  }
  const expected = { ...DEFAULT_SETTINGS }
  for (const [field, value] of Object.entries(changes)) {
    expected[field] = value
    form.publish({ ...expected })
    assert.equal(snapshots.length, 1,
      `${field} 变化必须恰好通知一次；漏掉它会让 UI 停在旧值上`)
    assert.equal(settingsSource.getSnapshot()[field], value, `${field} 必须跟随 Host 真值`)
    snapshots.length = 0
  }

  // 等值发布不得制造新快照：表单 status/revision 抖动不应引起下游重渲染。
  form.publish({ ...expected })
  assert.equal(snapshots.length, 0, '等值发布必须是 no-op')
})

test('同值 no-op 写入不得取代更早失败的结算权', async (t) => {
  const form = makeForm(DEFAULT_SETTINGS)
  let rejectWrite
  let writes = 0
  form.set = () => {
    writes += 1
    return new Promise((_resolve, reject) => { rejectWrite = reject })
  }
  t.after(attachSettingsForm(form))

  // A：真正发起写入，悬而未决。
  const first = setAutoExpandSetting('groupAutoExpand', false)
  // B：与当前乐观值相同 —— 不写 Host。
  assert.equal(await setAutoExpandSetting('groupAutoExpand', false), true,
    '同值写入是 no-op，立即成功')
  assert.equal(writes, 1, 'no-op 不得发起第二次 Host 写入')

  // A 的传输失败晚于 B 结算：B 若占用写入序号，A 就会失去对账资格，
  // 快照永远停在乐观值 false 上（Host 真值是 true）。
  rejectWrite(new Error('rpc failed'))
  assert.equal(await first, false)
  assert.equal(settingsSource.getSnapshot().groupAutoExpand, true,
    '过期失败仍必须从 Host 权威快照对账：no-op 不得取代它的结算权')
})

// ── 存量非法高度值：激活必须成功，新非法写入必须被拒 ────────────────────
//
// ## 为什么 Host schema 必须「宽容」
//
// Task 10 一度让高度字段用 `z.transform` + `z.ValidationError` 拒绝
// NaN / ±Infinity / 1e308 / 负数。**这看起来更严格，实际是一次回归**：
//
//  - schema 由 Loader 在**激活期**解析用户**已经存着**的设置文档；
//  - 旧版本（`z.number().min(0)`）本来就把 NaN / +Infinity / 1e308 /
//    MAX_VALUE 存了进去——它们正是「需要修复」的那批值；
//  - 解析抛错 → Host 半边激活失败 → `apply` 不运行 → `configForms` 接管
//    不上 → 设置页空着，用户**连改成 100 的入口都没有**。
//
// 正确的分工是「宽容解析 + 写入边界拒绝 + 渲染层兜底」：
//
//  1. Host schema 只做类型/默认值，绝不阻断激活；
//  2. `setAutoExpandSetting`（UI 的唯一写入口）在**乐观投影之前**拒绝新的
//     非法高度值；
//  3. `groupHeight()` 用同一份共享判据兜底：存量非法值不生成任何内联样式，
//     官方 CSS 原样生效。
//
// 代价（已知并接受）：绕过客户端直接写 Host 文档（另一个插件、手改 JSON）
// 仍能存进非法值。后果只是「该字段不生效」，不会生成无效 CSS，也不会让插件
// 无法加载——激活可用性优先于「Host 必须拒绝一切」的洁癖。

/**
 * 旧版本可能已经写进设置文档的高度值。
 *
 * - `NaN` / `+Infinity` / `1e308` / `MAX_VALUE` / `MAX_VALUE / 2`：
 *   旧 schema（`z.number().min(0)`）全部接受；
 * - `-1` / `-Infinity`：旧 schema 的 `.min(0)` 就拒绝，但设置文档仍可能
 *   被其它写入方（手改 JSON、别的插件）留下，同样不得阻断激活。
 */
const LEGACY_PERCENT_VALUES = [
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
  1e308,
  Number.MAX_VALUE,
  Number.MAX_VALUE / 2,
  -1,
]

test('存量非有限高度值不阻断 Host 激活：schema 解析、apply 与 configForms 接管都成立', (t) => {
  t.after(() => { settingsSource.set({ ...DEFAULT_SETTINGS }) })

  for (const legacy of LEGACY_PERCENT_VALUES) {
    // 1. Host schema 必须能解析存量文档。抛错 = 激活前失败 = 修复入口消失。
    let parsed
    assert.doesNotThrow(() => {
      parsed = HostConfig({ [GROUP_HEIGHT_PERCENT_FIELD]: legacy })
    }, `存量值 ${String(legacy)} 不得让 Host schema 抛错（否则 apply 不会运行）`)

    // 2. 值必须原样保留。静默改写成 100 虽然「安全」，但会让用户失去
    //    「文档里到底存了什么」的对账依据；修复应当由用户显式完成。
    const roundTripped = parsed[GROUP_HEIGHT_PERCENT_FIELD].get()
    assert.ok(Object.is(roundTripped, legacy),
      `存量值必须原样解析回来，实际 ${String(roundTripped)}`)

    // 3. Host 半边仍能完成激活：注册 settings 依赖并关闭自动设置页。
    const harness = makeHostHarness()
    apply(harness.ctx)
    assert.equal(harness.injectCalls.length, 1,
      '激活路径必须执行到 inject：schema 抛错时这里一次都不会被调用')
    harness.callbacks[0]()
    assert.equal(harness.configureCalls.length, 1, 'settings 就绪后仍必须注册策略')
    assert.deepEqual(harness.configureCalls[0].presentation, { auto: false })

    // 4. 客户端 configForms 接管不抛错，快照保留存量值（用户因此能修复它）。
    const form = makeForm({ ...DEFAULT_SETTINGS, groupHeightPercent: legacy })
    const dispose = attachSettingsForm(form)
    try {
      assert.ok(Object.is(settingsSource.getSnapshot().groupHeightPercent, legacy),
        'configForms 接管后必须读到存量值，而不是回落默认值')
    } finally {
      dispose()
    }

    // 5. 存量值必须「渲染安全」：不生成无效 CSS，官方 CSS 原样生效。
    assert.equal(groupHeight({
      groupAutoExpand: true,
      capped: true,
      isCurrent: true,
      unlimited: false,
      history: false,
      percent: legacy,
    }), null, `存量值 ${String(legacy)} 不得生成内联样式（min(NaNpx, …) 是无效声明）`)
  }
})

test('新非法高度写入在乐观投影之前被拒绝：本地快照不变、Host 从未收到写入', async (t) => {
  const form = makeForm(DEFAULT_SETTINGS)
  /** 记录真正到达 Host 的写入。 */
  const writes = []
  form.set = async (field, value) => {
    writes.push({ field, value })
    return true
  }
  t.after(attachSettingsForm(form))

  for (const invalid of [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    1e308,
    Number.MAX_VALUE,
    -1,
  ]) {
    const before = settingsSource.getSnapshot()
    assert.equal(await setAutoExpandSetting('groupHeightPercent', invalid), false,
      `${String(invalid)} 是新的非法写入，必须被拒`)
    assert.deepEqual(writes, [],
      `${String(invalid)} 不得发起 Host 写入（拒绝必须早于 form.set）`)
    assert.equal(settingsSource.getSnapshot(), before,
      `${String(invalid)} 不得乐观投影：本地快照必须逐字不变（拒绝早于投影）`)
  }
})

test('合法高度写入保持既有行为：乐观投影 + 恰好一次 Host 写入', async (t) => {
  const form = makeForm(DEFAULT_SETTINGS)
  const writes = []
  form.set = async (field, value) => {
    writes.push({ field, value })
    return true
  }
  t.after(attachSettingsForm(form))

  for (const valid of [150, 0, 2.5, MAX_GROUP_HEIGHT_PERCENT]) {
    assert.equal(await setAutoExpandSetting('groupHeightPercent', valid), true,
      `${valid} 是合法高度，必须被接受`)
    assert.deepEqual(writes.at(-1), { field: 'groupHeightPercent', value: valid })
    assert.equal(settingsSource.getSnapshot().groupHeightPercent, valid,
      '合法写入必须乐观投影到本地快照')
  }
  assert.equal(writes.length, 4, '四次合法写入各发起一次 Host 写入')
})
