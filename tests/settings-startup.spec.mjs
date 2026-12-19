/**
 * 客户端启动注入的降级契约。
 *
 * 插件有两类功能，依赖不同、失败面也不同：
 *
 *  - **核心**（渲染包裹）：只依赖 `slots`，永远挂载；
 *  - **可选**（设置）：`configForms` 决定写入权威是否存在，`locale` 决定设置
 *    卡片是否显示。
 *
 * 旧实现把两者绑在**同一个** `inject(['locale','configForms'], …)` 里，于是任何
 * 一个服务晚到/缺失都会连带禁掉另一个：
 *
 *  - 只有 `locale` 晚到 → 写入接管被无谓推迟，用户这段时间的修改没有持久化；
 *  - 只有 `configForms` 缺失 → 卡片也不渲染，用户看不到「默认开启」的选项。
 *
 * 用户已明确裁决：**缺设置服务不关闭插件**。不得引入 `ready=false`、缺服务
 * 禁用或超时后禁用；缺 `configForms` 时保留默认开启行为。
 *
 * ## 为什么要 stub 组件与 store
 *
 * 本文件驱动真实 `apply`，但 `index.ts` 会 import 三个渲染组件与设置卡片
 * （CSS Modules），并经由 `@deepseek-ai/dsh-client-store` 间接 import 未安装的
 * `zustand` / `clsx`。这些都是**与本契约无关的值**（本测试不渲染任何组件），
 * 因此用 `module.registerHooks` 把它们换成惰性桩；`settings.ts` / `index.ts` /
 * `install-wrappers.ts` / `wrap.ts` 全部是真实代码。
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

/** CSS Modules 桩：任何类名都返回一个稳定字符串。 */
const cssStub = 'export default new Proxy({}, { get: (_target, key) => String(key) })'

/** 四个 React 组件模块的桩（本测试只关心接线，不渲染）。 */
const componentStub = `
export const AutoFlow = () => null
export const AutoAssistantNodeView = () => null
export const makeAutoToolCallTree = () => () => null
export const SettingsCard = () => null
export const AUTO_TOOLVIEW_COMPONENTS = []
export const AutoContextNodeView = () => null
export const AutoSystemPromptNodeView = () => null
export const AutoTurnTriggerNodeView = () => null
export const AutoRetryNodeView = () => null
export const AutoCommandNodeView = () => null
export const AutoTeamCommandRow = () => null
export const makeAutoCompactionNodeView = () => () => null
export const makeAutoManualCompactionNodeView = () => () => null
`

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-client-store') {
      return { url: `data:text/javascript,${encodeURIComponent(storeStub)}`, shortCircuit: true }
    }
    if (specifier.endsWith('.css')) {
      return { url: `data:text/javascript,${encodeURIComponent(cssStub)}`, shortCircuit: true }
    }
    if (/(?:AutoFlow|AutoAssistantNodeView|AutoToolCallTree|settings-card|AutoContextNodeView|AutoSystemPromptNodeView|AutoTurnTriggerNodeView|AutoRetryNodeView)\.tsx$/.test(specifier)
      || /(?:toolviews|command)[/\\]index\.ts$/.test(specifier)) {
      return { url: `data:text/javascript,${encodeURIComponent(componentStub)}`, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

const { apply, inject } = await import('../src/client/index.ts')
const {
  DEFAULT_SETTINGS, attachSettingsForm, setAutoExpandSetting, settingsSource,
} = await import('../src/client/settings.ts')

const FLOW_SLOT = 'conversation.chat.flow'
const NODE_SLOT = 'conversation.chat.node'
const CARD_SLOT = 'plugins.bundle.config'

/**
 * 驱动真实 `apply`，只静音 `installWrappers` 的成功日志。
 *
 * 用 `t.mock.method` 做**用例级** mock：Node 在每个用例结束后自动恢复，
 * 不会污染其他测试文件的 `console.info`。
 * @param t - Node test context。
 * @param ctx - fake cordis context。
 */
function applyQuietly(t, ctx) {
  t.mock.method(console, 'info', () => {})
  apply(ctx)
}

/** 构造一个有状态假 `configForms` 表单。 */
function fakeConfigForm(value) {
  const listeners = new Set()
  let current = {
    status: 'ready',
    value,
    base: undefined,
    user: undefined,
    revision: 1,
    writable: true,
  }
  const writes = []
  return {
    writes,
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: async (field, next) => {
      writes.push({ field, value: next })
      return true
    },
    /** 模拟 Host 文档的外部变化。 */
    publish(next) {
      current = { ...current, value: next, revision: current.revision + 1 }
      for (const listener of [...listeners]) listener()
    },
  }
}

/**
 * 构造 fake cordis context。
 *
 * `inject` 按 cordis 的可选注入语义：`deps` 全部就绪时**同步**执行回调，
 * 否则永不执行；回调收到的作用域只携带本次声明的服务（误用缺失服务会
 * 立刻 TypeError，而不是静默读到 `undefined`）。
 *
 * @param options - `services` 是已就绪的服务名；`form` 是 configForms 返回的表单。
 * @returns fake ctx 与内部记录。
 */
function makeHarness(options = {}) {
  const available = new Set(['slots', ...(options.services ?? [])])
  const official = {
    flow: function OfficialFlow() {},
    assistant: function OfficialAssistantStep() {},
    tool: function OfficialToolCall() {},
  }
  const entries = [
    { slot: FLOW_SLOT, options: {}, component: official.flow },
    { slot: NODE_SLOT, options: { key: 'assistant-step' }, component: official.assistant },
    { slot: NODE_SLOT, options: { key: 'tool-call' }, component: official.tool },
  ]

  const injectCalls = []
  const configFormGets = []
  const localeRegistrations = []
  const cardRegistrations = []
  const effects = []
  const form = options.form ?? fakeConfigForm({ ...DEFAULT_SETTINGS })

  const services = {
    configForms: {
      get(entryId) {
        configFormGets.push(entryId)
        return form
      },
    },
    locale: {
      register(namespace, dictionaries) {
        localeRegistrations.push({ namespace, dictionaries })
        return () => {}
      },
    },
  }

  /**
   * 构造一个只带指定服务的作用域。
   * @param deps - 本作用域注入的服务名。
   * @returns 作用域 context。
   */
  const scopeFor = (deps) => {
    const scope = {
      slots: {
        entries: (key) => entries.filter(entry => entry.slot === key),
        inject(_key, callback) {
          return callback()
        },
        register(options, component) {
          cardRegistrations.push({ options, component })
          return () => {}
        },
      },
      on: () => () => {},
      effect(callback, label) {
        const dispose = callback()
        effects.push({ label, dispose })
        return dispose
      },
      inject(childDeps, callback) {
        injectCalls.push([...childDeps])
        if (childDeps.every(dep => available.has(dep))) callback(scopeFor(childDeps))
        return () => {}
      },
    }
    for (const dep of deps) {
      if (dep === 'configForms') scope.configForms = services.configForms
      if (dep === 'locale') scope.locale = services.locale
    }
    return scope
  }

  return {
    ctx: scopeFor([]),
    entries,
    official,
    form,
    injectCalls,
    configFormGets,
    localeRegistrations,
    cardRegistrations,
    effects,
  }
}

/** 把模块级 `settingsSource` 复位到默认值，并断开上一次接管。 */
function resetSettings() {
  attachSettingsForm(fakeConfigForm({ ...DEFAULT_SETTINGS }))()
}

/**
 * 断言三个包裹目标都被插件接管。
 * @param harness - `makeHarness` 的返回值。
 */
function assertWrappersInstalled(harness) {
  const officials = [harness.official.flow, harness.official.assistant, harness.official.tool]
  const wrapped = harness.entries.filter((entry, index) => entry.component !== officials[index])
  assert.equal(wrapped.length, 3, 'installWrappers 必须包裹全部三个目标')
}

test('inject 硬依赖只有 slots（设置服务全部可选）', () => {
  assert.deepEqual(inject, ['slots'])
})

test('configForms 接管与 locale 注册是两个独立的 inject', (t) => {
  resetSettings()
  const harness = makeHarness({ services: ['configForms', 'locale'] })

  applyQuietly(t, harness.ctx)

  assert.deepEqual(harness.injectCalls, [['configForms'], ['locale']],
    '两个 inject 的依赖集合必须拆开：configForms 不依赖 locale，反之亦然')
})

test('仅缺 locale：设置接管仍然生效', (t) => {
  resetSettings()
  const form = fakeConfigForm({
    groupAutoExpand: false,
    reasoningAutoExpand: true,
    toolAutoExpand: true,
    reasoningCollapseTiming: 'next-node',
    toolCollapseTiming: 'next-node',
    inspectButtonHideScope: 'never',
    groupHeightUnlimited: false,
    groupHeightPercent: 100,
    groupHeightHistory: false,
  })
  const harness = makeHarness({ services: ['configForms'], form })

  applyQuietly(t, harness.ctx)

  assert.deepEqual(harness.configFormGets, ['auto-expand'],
    '只要 configForms 就绪，就必须接管设置表单（不能等 locale）')
  assert.equal(settingsSource.getSnapshot().groupAutoExpand, false, '接管后立刻对齐 Host 值')
  assert.equal(settingsSource.getSnapshot().reasoningAutoExpand, true)
  assert.equal(harness.localeRegistrations.length, 0, 'locale 缺失时不注册字典')
  assert.equal(harness.cardRegistrations.length, 0, 'locale 缺失时不注册卡片')
  assertWrappersInstalled(harness)
})

test('configForms 永久缺失：不接管表单，但卡片仍注册且默认开启', async (t) => {
  resetSettings()
  const harness = makeHarness({ services: ['locale'] })

  applyQuietly(t, harness.ctx)

  assert.deepEqual(harness.configFormGets, [], 'configForms 缺失时不得接管表单')
  assert.equal(harness.localeRegistrations.length, 1, 'locale 就绪时字典必须注册')
  assert.equal(harness.localeRegistrations[0].namespace, 'autoExpand')
  assert.equal(harness.cardRegistrations.length, 1, '缺 configForms 不得连带禁掉设置卡片')
  assert.deepEqual(harness.cardRegistrations[0].options, {
    name: CARD_SLOT,
    key: 'dsh-auto-expand',
    locale: 'autoExpand',
  })
  assert.deepEqual(settingsSource.getSnapshot(), DEFAULT_SETTINGS,
    '缺 configForms 时必须保持默认（全开）行为，禁止 ready=false 式禁用')

  // 没有写入通道：返回 false，且不得改动本地快照（否则开关视觉上切了、Host 没收到）。
  const before = settingsSource.getSnapshot()
  assert.equal(await setAutoExpandSetting('groupAutoExpand', false), false)
  assert.equal(settingsSource.getSnapshot(), before)
  assertWrappersInstalled(harness)
})

test('两个设置服务都缺失：installWrappers 仍运行，默认开启', (t) => {
  resetSettings()
  const harness = makeHarness({ services: [] })

  applyQuietly(t, harness.ctx)

  assertWrappersInstalled(harness)
  assert.deepEqual(harness.configFormGets, [])
  assert.equal(harness.localeRegistrations.length, 0)
  assert.equal(harness.cardRegistrations.length, 0)
  assert.deepEqual(settingsSource.getSnapshot(), DEFAULT_SETTINGS)
})

test('两个服务都就绪：接管与卡片同时生效，写入走官方表单', async (t) => {
  resetSettings()
  const form = fakeConfigForm({ ...DEFAULT_SETTINGS, groupAutoExpand: false })
  const harness = makeHarness({ services: ['configForms', 'locale'], form })

  applyQuietly(t, harness.ctx)

  assert.deepEqual(harness.configFormGets, ['auto-expand'])
  assert.equal(harness.cardRegistrations.length, 1)
  assert.equal(settingsSource.getSnapshot().groupAutoExpand, false)

  assert.equal(await setAutoExpandSetting('groupAutoExpand', true), true)
  assert.deepEqual(form.writes, [{ field: 'groupAutoExpand', value: true }])
  assert.equal(settingsSource.getSnapshot().groupAutoExpand, true, '乐观投影先落地')
})
