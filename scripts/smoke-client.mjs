/**
 * 产物冒烟测试：模拟 DSH 的 `__ModuleLoader__` 与 cordis 的最小客户端外壳，
 * 验证 client bundle 能被加载、注册正确的 id、导出 apply/inject，并在**真实
 * entry 生命周期**上完成包裹、重建、接管与恢复。
 *
 * ## 这不是完整的行为验证
 *
 * 真机实测由用户负责。这里是**构建产物的结构校验**，但旧实现只校验了一半：
 *
 *  - `slots.entries()` 恒为空数组 —— 三个包裹目标**从未被真正包裹**，
 *    所有权、重建重试、恢复一条都没走到；
 *  - `form` 是无状态桩（`set` 恒 resolve、快照永不变化）—— 订阅与对账空转；
 *  - 平台模块用**万能 Proxy** 兜底 —— 产物从平台拿了什么导出无人校验，
 *    少一个导出、多一份内联实现都能「通过」。
 *
 * 现在：
 *  1. 平台模块用**显式导出表**（未知模块 / 未知导出直接失败，禁止万能兜底）；
 *  2. `slots` 先从空开始、再重建为真实 entry —— 验证晚到包裹、条目重建重试、
 *     第二个实例接管、旧实例销毁不撤销、最终恢复官方组件；
 *  3. `configForms` 用**有状态 form**（串行 queue + 传输失败）—— 验证
 *     subscribe/set 真正驱动设置快照、销毁后清理；
 *  4. 平台实现必须 external：store 实例、React hook、jsx runtime 与
 *     ui-primitives 的调用都是**身份证据**，被内联时这些断言会失败。
 *
 * 当前 `lib/` 仍是 Task 4 之前的基线产物（Task 5 重建）。因此回退边界
 * （`withInnerFallback`）在 stale lib 上**不存在**，本脚本会把它记为
 * `boundary: absent` 而不是伪造通过；重建后自动升级为 `verified`。
 *
 * 用法：`pnpm smoke`（读取 `lib/client.js`，不需要先 build）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'

/** 项目根目录（本文件在 `scripts/` 下）。 */
const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 客户端产物路径。 */
const CLIENT_BUNDLE = resolve(PROJECT_ROOT, 'lib/client.js')

/** 三个包裹目标的 slot 名。 */
const FLOW_SLOT = 'conversation.chat.flow'
const NODE_SLOT = 'conversation.chat.node'

/**
 * 产物必须 `require()` 的平台模块（源码里的 value 导入子集）。
 *
 * 与 `tsdown.config.ts` 的 `PLATFORM_MODULES` 保持一致的部分由
 * `tests/contract-consistency.spec.mjs` 守住；产物 require 了清单之外的模块
 * 时 `createRequireShim` 会显式失败，而不是静默兜底。
 */
export const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-store',
]

/**
 * 判断本文件是否作为入口被执行（`pnpm smoke` / `node scripts/smoke-client.mjs`）。
 *
 * `import.meta.main` 只在较新的 Node 上存在，而 `engines.node` 允许
 * `^22.19.0 || >=24.0.0`：在 22.19 与 24.0 上它恒为 `undefined`，脚本会
 * 「什么都不做然后 exit 0」——smoke 于是假绿。因此必须有 `process.argv[1]`
 * 回退。
 * @param {object} [meta] - 形如 `import.meta` 的对象（测试可注入）。
 * @param {string[]} [argv] - 形如 `process.argv` 的数组（测试可注入）。
 * @returns {boolean} 是否直接运行。
 */
export function isMain(meta = import.meta, argv = process.argv) {
  if (typeof meta.main === 'boolean') return meta.main
  const entry = argv[1]
  if (entry === undefined) return false
  return resolve(entry) === resolve(fileURLToPath(import.meta.url))
}

/**
 * 一个可包裹的假组件。
 * @param {string} name - 组件名（断言与错误信息用）。
 * @returns {Function} 组件函数。
 */
function component(name) {
  const fn = function fakeComponent() {}
  Object.defineProperty(fn, 'name', { value: name })
  return fn
}

/**
 * 用显式导出表包装平台模块：访问未声明的导出**立即失败**。
 *
 * 旧实现返回 `new Proxy({}, { get: () => Stub })`：任何拼错的导出都会拿到一个
 * 桩组件，产物少一个导出也「通过」。这里保留 Proxy 只是为了在 `get` 时报错
 * （**守卫**，不是兜底）：已知导出仍返回真实桩。
 * @param {string} moduleId - 平台模块标识（错误信息用）。
 * @param {Record<string, unknown>} exports - 显式导出表。
 * @returns {object} 受守卫的模块对象。
 */
function guardExports(moduleId, exports) {
  return new Proxy(exports, {
    get(target, property, receiver) {
      if (typeof property === 'symbol') return Reflect.get(target, property, receiver)
      if (!Object.hasOwn(target, property)) {
        throw new Error(`平台模块 "${moduleId}" 未声明导出 "${property}"：`
          + 'smoke shim 需要显式补齐（禁止万能 Proxy 兜底）')
      }
      return Reflect.get(target, property, receiver)
    },
  })
}

/**
 * 建立平台模块桩。
 *
 * 显式列出产物**实际使用**的每一个导出（React、jsx runtime、ui-primitives、
 * client-store）。同时记录调用次数，作为「平台实现没有被内联」的身份证据。
 * @returns {{ modules: Record<string, object>, state: object }} 模块表与观测状态。
 */
export function createPlatformStubs() {
  const state = {
    /** 产物实际 require 过的模块（发现未 external 的平台模块）。 */
    requested: new Set(),
    /** `createSnapshotStore` 创建的 store（插件设置源的身份证据）。 */
    stores: [],
    /** 关键 hook / runtime 的调用次数。 */
    counts: { useSyncExternalStore: 0, jsx: 0, jsxs: 0, primitives: new Map() },
  }

  /**
   * 记录一次平台原语渲染。
   * @param {string} name - 导出名。
   * @returns {Function} 惰性桩组件。
   */
  const primitive = (name) => {
    const Stub = function primitiveStub() {
      state.counts.primitives.set(name, (state.counts.primitives.get(name) ?? 0) + 1)
      return null
    }
    Object.defineProperty(Stub, 'name', { value: `Stub(${name})` })
    return Stub
  }

  /** 最小 React：只提供 bundle 顶层与设置卡用到的符号。 */
  class Component {
    /**
     * @param {Record<string, unknown>} props - 组件 props。
     */
    constructor(props) {
      this.props = props
    }

    /**
     * 回退边界只读取 `state`；这里提供最小实现以保证 `new` 语义。
     * @param {object | ((state: object) => object)} partial - 状态补丁。
     */
    setState(partial) {
      this.state = {
        ...this.state,
        ...(typeof partial === 'function' ? partial(this.state) : partial),
      }
    }
  }

  const react = {
    Component,
    Fragment: Symbol.for('react.fragment'),
    createElement: (type, props, ...children) => ({
      type,
      props: {
        ...(props ?? {}),
        ...(children.length === 0 ? {} : { children: children.length === 1 ? children[0] : children }),
      },
    }),
    memo: (wrapped) => wrapped,
    createContext: (value) => ({ _currentValue: value, Provider: component('Provider') }),
    useContext: () => undefined,
    useCallback: (callback) => callback,
    useEffect: () => {},
    useLayoutEffect: () => {},
    useId: () => 'smoke-id',
    useMemo: (factory) => factory(),
    useRef: (value) => ({ current: value }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useSyncExternalStore: (_subscribe, getSnapshot) => {
      state.counts.useSyncExternalStore += 1
      return getSnapshot()
    },
  }

  const jsxRuntime = {
    Fragment: Symbol.for('react.fragment'),
    jsx: (type, props) => {
      state.counts.jsx += 1
      return { type, props: props ?? {} }
    },
    jsxs: (type, props) => {
      state.counts.jsxs += 1
      return { type, props: props ?? {} }
    },
  }

  const primitiveNames = [
    'DisclosureRow',
    'JsonBlock',
    'MarkdownText',
    'Menu',
    'SettingsValueField',
    'Switch',
    'TextShimmer',
    'Tooltip',
    'IconAgentPresetOutlineRegular',
    'IconApiOutlineRegular',
    'IconBrowseOutlineRegular',
    'IconCheckOutlineRegular',
    'IconChevronDownOutlineRegular',
    'IconChevronUpOutlineRegular',
    'IconCodeOutlineRegular',
    'IconCopyOutlineRegular',
    'IconEditOutlineRegular',
    'IconGlobeOutlineRegular',
    'IconInfoOutlineRegular',
    'IconPlanOutlineRegular',
    'IconQuestionOutlineRegular',
    'IconSearchOutlineRegular',
    'IconSparkleOutlineRegular',
    'IconSparkleRegular',
    'IconThinkOutlineRegular',
  ]
  const primitives = {}
  for (const name of primitiveNames) primitives[name] = primitive(name)
  primitives.useClipboardCopy = () => ({ copied: false, onCopy: () => {} })
  primitives.writeClipboard = () => Promise.resolve(true)

  const store = {
    /**
     * 可观察快照 store（插件设置源的身份证据）。
     * @param {object} initial - 初始快照。
     * @returns {object} 与官方 `SnapshotStore` 同形。
     */
    createSnapshotStore: (initial) => {
      let value = initial
      const listeners = new Set()
      const snapshotStore = {
        getSnapshot: () => value,
        set: (next) => {
          value = next
          for (const listener of [...listeners]) listener()
        },
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
      }
      Object.defineProperty(snapshotStore, 'listenerCount', { get: () => listeners.size })
      state.stores.push(snapshotStore)
      return snapshotStore
    },
  }

  const modules = {
    'react': guardExports('react', react),
    'react/jsx-runtime': guardExports('react/jsx-runtime', jsxRuntime),
    '@deepseek-ai/dsh-client-ui-primitives': guardExports('@deepseek-ai/dsh-client-ui-primitives', primitives),
    '@deepseek-ai/dsh-client-store': guardExports('@deepseek-ai/dsh-client-store', store),
  }

  return { modules, state }
}

/**
 * 建立 bundle factory 的 `require` 垫片。
 * @param {{ modules: Record<string, object>, state: object }} platform - 平台桩。
 * @returns {(id: string) => object} require 函数。
 */
export function createRequireShim(platform) {
  return (id) => {
    platform.state.requested.add(id)
    if (!Object.hasOwn(platform.modules, id)) {
      throw new Error(`未预期的 require："${id}"（smoke shim 只声明了平台模块：${PLATFORM_MODULES.join(', ')}）`)
    }
    return platform.modules[id]
  }
}

/**
 * 一个有状态的官方 `configForms` 表单桩。
 *
 * 与旧实现的无状态桩不同：`set` 走**串行 queue**（官方 `ConfigFormController`
 * 的语义），被接受时更新快照并通知订阅者；`failNext` 注入一次传输失败
 * （reject 且**不改变**权威快照——官方对传输失败不做 recovery）。
 * @param {object} initialValue - 初始设置值。
 * @returns {object} 与官方 `ConfigForm` 同形的表单。
 */
export function createStatefulForm(initialValue) {
  let value = { ...initialValue }
  let revision = 0
  let status = 'idle'
  let failure
  const listeners = new Set()
  const writes = []
  let tail = Promise.resolve()

  const notify = () => {
    for (const listener of [...listeners]) listener()
  }

  return {
    getSnapshot: () => ({ value, status, revision }),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    /** 当前订阅者数量（smoke 断言 cleanup 用）。 */
    get listenerCount() { return listeners.size },
    /** 已发起的写入（按调用顺序）。 */
    get writes() { return writes },
    /**
     * 让**下一次**写入以传输失败结算。
     * @param {Error} [error] - 注入的错误。
     */
    failNext(error = new Error('transport failure')) { failure = error },
    /**
     * 写入一个字段（串行 queue）。
     * @param {string} field - 字段名。
     * @param {unknown} next - 新值。
     * @returns {Promise<boolean>} Host 是否接受。
     */
    set(field, next) {
      writes.push({ field, value: next })
      const task = tail.then(async () => {
        if (failure !== undefined) {
          const error = failure
          failure = undefined
          throw error
        }
        if (value[field] === next) return true
        value = { ...value, [field]: next }
        revision += 1
        status = 'ok'
        notify()
        return true
      })
      // 队列本身不因单次失败而中断（官方 queue 继续处理后续写入）。
      tail = task.then(() => undefined, () => undefined)
      return task
    },
  }
}

/**
 * 构造最小 fake ctx：真实 entry（官方组件）+ cordis 的 effect/inject/on 语义。
 *
 * `effect` 与真实 cordis 一样**立即执行**回调并登记 disposer；`inject` 只在
 * 全部依赖就绪时执行（与服务晚到语义一致）。
 * @param {{ services?: Record<string, unknown>, entries?: 'official' | 'empty' }} [options] - 选项。
 * @returns {object} 带可控 registry 与观测数组的 fake ctx。
 */
export function makeFakeCtx(options = {}) {
  const services = options.services ?? {}
  const official = {
    flow: component('OfficialFlow'),
    assistant: component('OfficialAssistant'),
    tool: component('OfficialTool'),
  }
  const registry = new Map()
  const effects = []
  const listeners = new Map()
  const registered = []

  /**
   * 构造一条 entry。
   * @param {string | undefined} key - keyed slot 的 key。
   * @param {unknown} inner - 官方组件。
   * @returns {{ component: unknown, options: { key?: string } }} entry。
   */
  const entry = (key, inner) => ({
    component: inner,
    options: key === undefined ? {} : { key },
  })

  /** 填充三个包裹目标的官方 entry。 */
  const populate = () => {
    registry.set(FLOW_SLOT, [entry(undefined, official.flow)])
    registry.set(NODE_SLOT, [
      entry('assistant-step', official.assistant),
      entry('tool-call', official.tool),
    ])
    return registry
  }
  if (options.entries !== 'empty') populate()

  /**
   * 触发一个 context 事件。
   * @param {string} event - 事件名。
   * @param {string} key - 变化的 slot。
   */
  const emit = (event, key) => {
    for (const listener of [...(listeners.get(event) ?? [])]) listener(key)
  }

  const ctx = {
    slots: {
      entries: (key) => registry.get(key) ?? [],
      inject: (_key, callback) => {
        const dispose = callback()
        return typeof dispose === 'function' ? dispose : () => {}
      },
      register: (slotOptions, slotComponent) => {
        registered.push({ options: slotOptions, component: slotComponent })
        return () => {}
      },
    },
    get: (name) => services[name],
    inject: (deps, callback) => {
      if (deps.every((name) => services[name] !== undefined)) callback(ctx)
      return {}
    },
    effect: (callback, label) => {
      const dispose = callback()
      const record = {
        callback,
        label,
        dispose: typeof dispose === 'function' ? dispose : () => {},
      }
      effects.push(record)
      return record.dispose
    },
    on: (event, listener) => {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {
        const index = list.indexOf(listener)
        if (index >= 0) list.splice(index, 1)
        if (list.length === 0) listeners.delete(event)
      }
    },
  }
  // 真实 cordis 里服务同时是 `ctx.<name>` 与 `ctx.get('<name>')` 两种读法。
  Object.assign(ctx, services)

  /**
   * 用一组新 entry 重建 slot（模拟插件图重组）。
   * @param {string} slot - slot 名。
   * @param {object[]} entries - 新 entry 数组。
   * @returns {Map<string, object[]>} registry 本身。
   */
  const rebuild = (slot, entries) => {
    registry.set(slot, entries)
    return registry
  }

  return { ctx, official, registry, effects, listeners, registered, populate, emit, rebuild, entry }
}

/**
 * 在受控 sandbox 里执行 client bundle，取出 `__ModuleLoader__` 定义。
 * @param {string} source - bundle 源码。
 * @returns {{ id: string, factory: Function } | undefined} loader 定义。
 */
export function loadClientBundle(source) {
  let loaded
  const sandbox = {
    window: { __ModuleLoader__: { load: (definition) => { loaded = definition } } },
    // 包裹成功会打印一次预期诊断；smoke 的断言不依赖 stdout。
    console: { ...console, info: () => {} },
    document: undefined,
  }
  runInNewContext(source, sandbox)
  return loaded
}

/**
 * 展开一棵 React 元素树（只调用函数组件，不执行真实渲染）。
 * @param {Function} root - 根组件。
 * @param {object} props - 根 props。
 * @returns {object[]} 展开后的元素列表（含宿主元素与组件元素）。
 */
function renderElements(root, props) {
  const elements = []
  /**
   * @param {unknown} element - 待展开的元素。
   * @param {number} depth - 递归深度（防病态树）。
   */
  const visit = (element, depth) => {
    if (element === null || element === undefined || depth > 200) return
    if (Array.isArray(element)) {
      for (const item of element) visit(item, depth + 1)
      return
    }
    if (typeof element !== 'object') return
    elements.push(element)
    if (typeof element.type === 'function') {
      visit(element.type(element.props ?? {}), depth + 1)
      return
    }
    // 宿主标签与 Fragment：继续展开 children。
    visit(element.props?.children, depth + 1)
  }
  visit({ type: root, props }, 0)
  return elements
}

/** 让已排队的微任务落地（form 的串行 queue 是 promise 链）。 */
function flushMicrotasks() {
  return new Promise((resolve) => { setImmediate(resolve) })
}

/**
 * 运行全部 smoke 场景。
 *
 * 失败项**聚合**返回（`failures`），而不是抛出第一个：一次运行应报告全部
 * 结构问题。bundle 格式错误、require 失败等也变成失败项。
 * @param {{ source?: string, log?: (message: string) => void }} [options] - 选项。
 * @returns {Promise<{ failures: string[], notes: string[], facts: object }>} 结果。
 */
export async function runSmoke(options = {}) {
  const log = options.log ?? (() => {})
  const failures = []
  const notes = []
  const facts = {}

  /**
   * 记录一个失败项。
   * @param {boolean} ok - 断言是否成立。
   * @param {string} message - 不成立时的诊断。
   * @returns {boolean} `ok` 原样返回。
   */
  const check = (ok, message) => {
    if (!ok) failures.push(message)
    return ok
  }

  let source = options.source
  if (source === undefined) {
    try {
      source = readFileSync(CLIENT_BUNDLE, 'utf8')
    } catch (error) {
      return {
        failures: [`无法读取客户端产物 lib/client.js：${error.message}`],
        notes,
        facts,
      }
    }
  }

  // ── 场景 A：slots 从空到 entry 重建（核心包裹） ───────────────────────
  try {
    const platform = createPlatformStubs()
    const require = createRequireShim(platform)
    const loaded = loadClientBundle(source)
    if (!check(loaded !== undefined, 'client bundle 未调用 __ModuleLoader__.load')) {
      return { failures, notes, facts }
    }
    facts.id = loaded.id
    check(loaded.id === 'dsh-auto-expand', `loader id 不符：${loaded.id}`)
    const exported = loaded.factory(require)
    check(typeof exported.apply === 'function', '缺少 apply 导出')
    facts.inject = Array.isArray(exported.inject) ? [...exported.inject] : exported.inject
    check(Array.isArray(exported.inject) && exported.inject[0] === 'slots',
      `inject 不符：${JSON.stringify(exported.inject)}`)

    // 服务缺失：只应注册包裹 effect，不注册设置卡片。
    const bare = makeFakeCtx({ entries: 'empty' })
    exported.apply(bare.ctx)
    check(bare.effects.length === 1,
      `缺少可选服务时应只注册包裹 effect，实际 ${bare.effects.length}`)
    check(typeof bare.effects[0]?.label === 'string' && bare.effects[0].label.length > 0,
      'effect 未提供 label（真机上无法定位是哪个包裹点失败）')
    check(bare.registered.length === 0, '缺少 locale/configForms 时不应注册设置卡片')
    check(bare.listeners.has('slots/changed'), '未订阅 slots/changed（entry 晚到就永远不包裹）')
    check((bare.registry.get(FLOW_SLOT) ?? []).length === 0, '夹具应从空 entries 开始')

    // entry 晚到：重建为真实官方 entry 后必须完成包裹。
    bare.populate()
    bare.emit('slots/changed', FLOW_SLOT)
    const flowEntry = bare.registry.get(FLOW_SLOT)[0]
    const nodeEntries = bare.registry.get(NODE_SLOT)
    const assistantEntry = nodeEntries.find((item) => item.options.key === 'assistant-step')
    const toolEntry = nodeEntries.find((item) => item.options.key === 'tool-call')
    facts.wrapped = {
      flow: flowEntry.component !== bare.official.flow,
      assistant: assistantEntry.component !== bare.official.assistant,
      tool: toolEntry.component !== bare.official.tool,
    }
    check(facts.wrapped.flow, 'flow 未被包裹：官方组件仍挂在 entry 上')
    check(facts.wrapped.assistant, 'assistant-step 未被包裹')
    check(facts.wrapped.tool, 'tool-call 未被包裹')

    // 回退边界：当前源码写入的是 class 边界；stale lib 是裸包装函数。
    const wrappedFlow = flowEntry.component
    if (typeof wrappedFlow === 'function'
      && wrappedFlow.prototype !== undefined
      && typeof wrappedFlow.prototype.render === 'function') {
      const instance = new wrappedFlow({ probe: 'props' })
      const normal = instance.render()
      check(normal !== undefined && normal.type !== bare.official.flow,
        '边界正常路径应渲染插件组件')
      instance.state = { failed: true }
      const fallback = instance.render()
      check(fallback !== undefined && fallback.type === bare.official.flow,
        '边界回退路径应渲染官方组件')
      check(fallback?.props?.probe === 'props', '边界回退必须用原始 props 渲染官方组件')
      facts.boundary = 'verified'
    } else {
      facts.boundary = 'absent'
      notes.push('stale lib：entry.component 不是回退边界（Task 5 重建后由本 smoke 验证）')
    }

    // 条目被重建：释放旧包裹并重新包裹新对象。
    const rebuilt = bare.rebuild(FLOW_SLOT, [bare.entry(undefined, bare.official.flow)]).get(FLOW_SLOT)
    bare.emit('slots/changed', FLOW_SLOT)
    facts.rebuilt = rebuilt[0].component !== bare.official.flow
    check(facts.rebuilt, '条目重建后 flow 未被重新包裹（自动展开会静默失效）')

    // 第二个实例接管：不得二次包裹；旧实例销毁不得撤掉包裹。
    const firstEffects = [...bare.effects]
    exported.apply(bare.ctx)
    const secondEffects = bare.effects.slice(firstEffects.length)
    check(secondEffects.length === 1,
      `第二个实例应只注册包裹 effect，实际 ${secondEffects.length}`)
    check(bare.registry.get(FLOW_SLOT)[0].component !== bare.official.flow, '接管后 flow 包裹丢失')
    for (const { dispose } of firstEffects) dispose()
    check(bare.registry.get(FLOW_SLOT)[0].component !== bare.official.flow,
      '旧实例销毁时撤掉了 flow 包裹（自动展开会静默失效）')
    for (const { dispose } of secondEffects) dispose()

    // 逐个目标恢复官方组件。
    const restored = {
      flow: bare.registry.get(FLOW_SLOT)[0].component === bare.official.flow,
      assistant: assistantEntry.component === bare.official.assistant,
      tool: toolEntry.component === bare.official.tool,
    }
    facts.restored = restored.flow && restored.assistant && restored.tool
    check(restored.flow, 'flow 销毁后未恢复官方组件')
    check(restored.assistant, 'assistant-step 销毁后未恢复官方组件')
    check(restored.tool, 'tool-call 销毁后未恢复官方组件')
    check(!bare.listeners.has('slots/changed'), '销毁后仍残留 slots/changed 订阅')

    for (const id of PLATFORM_MODULES) {
      check(platform.state.requested.has(id), `平台模块未 external：${id}`)
    }
    facts.effects = { bare: firstEffects.length }
  } catch (error) {
    failures.push(`场景 A 崩溃：${error.message}`)
  }

  // ── 场景 B：服务齐备（stateful form + 设置卡 + locale） ────────────────
  try {
    const platform = createPlatformStubs()
    const require = createRequireShim(platform)
    const loaded = loadClientBundle(source)
    if (!check(loaded !== undefined, 'client bundle 未调用 __ModuleLoader__.load')) {
      return { failures, notes, facts }
    }
    const exported = loaded.factory(require)

    const localeRegistrations = []
    let localeDisposed = 0
    const locale = {
      register: (ns, dictionaries) => {
        localeRegistrations.push({ ns, dictionaries })
        return () => { localeDisposed += 1 }
      },
    }
    const form = createStatefulForm({ groupAutoExpand: true })
    const services = {
      locale,
      configForms: { get: (namespace) => (namespace === 'auto-expand' ? form : undefined) },
    }
    const hydrated = makeFakeCtx({ services })
    exported.apply(hydrated.ctx)

    facts.effects = { ...facts.effects, hydrated: hydrated.effects.length }
    check(hydrated.effects.length === 3,
      `服务齐备时应注册 3 个 effect（包裹 + 表单 + 字典），实际 ${hydrated.effects.length}`)

    // 设置卡片：key 必须是包名。
    check(hydrated.registered.length === 1,
      `应注册 1 张设置卡片，实际 ${hydrated.registered.length}`)
    const card = hydrated.registered[0]?.options
    check(card?.key === 'dsh-auto-expand', `设置卡片 key 必须是包名，实际 ${String(card?.key)}`)
    check(card?.name === 'plugins.bundle.config', `设置卡片 slot 不符：${String(card?.name)}`)
    check(card?.locale === 'autoExpand', `设置卡片 locale 命名空间不符：${String(card?.locale)}`)
    check(typeof hydrated.registered[0]?.component === 'function', '设置卡片不是组件')

    // locale 注册一次（slots/changed 不得重复注册）。
    check(localeRegistrations.length === 1,
      `locale 字典应注册一次，实际 ${localeRegistrations.length}`)
    check(localeRegistrations[0]?.ns === 'autoExpand',
      `字典命名空间不符：${String(localeRegistrations[0]?.ns)}`)
    check(localeRegistrations[0]?.dictionaries?.zh !== undefined
      && localeRegistrations[0]?.dictionaries?.en !== undefined, '字典必须双语')
    facts.localeRegistrations = localeRegistrations.length
    hydrated.emit('slots/changed', FLOW_SLOT)
    check(localeRegistrations.length === 1, 'slots/changed 不得重复注册 locale 字典')

    // 设置源必须来自 shim 的 store（平台实现未内联的身份证据）。
    check(platform.state.stores.length === 1,
      `createSnapshotStore 应被调用一次，实际 ${platform.state.stores.length}（平台实现可能被内联）`)
    const settingsStore = platform.state.stores[0]
    facts.formSubscribers = form.listenerCount
    check(form.listenerCount === 1,
      `configForms 表单应被订阅一次，实际 ${form.listenerCount}`)

    // 外部（Host 侧）写入必须驱动本地快照。
    await form.set('groupAutoExpand', false)
    check(settingsStore?.getSnapshot().groupAutoExpand === false,
      'form.set 未驱动设置快照（subscribe / 对账空转）')

    // 通过设置卡触发真实写入：乐观投影 + form 串行 queue。
    const elements = renderElements(hydrated.registered[0].component, { t: (key) => key })
    const switchElement = elements.find((element) =>
      element.type === platform.modules['@deepseek-ai/dsh-client-ui-primitives'].Switch
      && element.props?.label === 'workGroupTitle')
    if (check(switchElement !== undefined, '设置卡未渲染「自动展开操作组」开关')) {
      await switchElement.props.onChange(true)
      await flushMicrotasks()
      check(form.writes.some((write) => write.field === 'groupAutoExpand' && write.value === true),
        '设置卡开关未调用 form.set（写入通道空转）')
      check(settingsStore?.getSnapshot().groupAutoExpand === true, '写入未被乐观投影')

      // 传输失败：reject 不得改变 Host 权威快照，也不得留下未处理拒绝。
      form.failNext(new Error('smoke transport failure'))
      await switchElement.props.onChange(false)
      await flushMicrotasks()
      check(form.getSnapshot().value.groupAutoExpand === true,
        '传输失败不得改变 Host 权威快照')
      facts.transportFailure = settingsStore?.getSnapshot().groupAutoExpand
        === form.getSnapshot().value.groupAutoExpand ? 'reconciled' : 'optimistic-left'

      // 失败后仍能继续写入并收敛到 Host 真值。
      await switchElement.props.onChange(false)
      await flushMicrotasks()
      await switchElement.props.onChange(true)
      await flushMicrotasks()
      check(form.getSnapshot().value.groupAutoExpand === true,
        '传输失败后写入未落到 Host')
      check(settingsStore?.getSnapshot().groupAutoExpand === true,
        '传输失败后设置快照未收敛到 Host 真值')
    }

    // 清理：表单订阅与 locale 注册必须随 effect 释放。
    for (const { dispose } of hydrated.effects) dispose()
    check(form.listenerCount === 0, '销毁后 configForms 订阅未清理')
    check(localeDisposed === 1, `销毁后 locale 未注销（实际 ${localeDisposed} 次）`)
    const afterCleanup = settingsStore?.getSnapshot().groupAutoExpand
    await form.set('groupAutoExpand', false)
    check(settingsStore?.getSnapshot().groupAutoExpand === afterCleanup,
      '销毁后 form.set 仍在驱动设置快照（cleanup 未生效）')

    // 平台实现必须 external（身份证据，而不是只看 require 清单）。
    for (const id of PLATFORM_MODULES) {
      check(platform.state.requested.has(id), `平台模块未 external：${id}`)
    }
    check(platform.state.counts.useSyncExternalStore >= 1,
      'React 实现可能被内联：useSyncExternalStore 未被调用')
    check(platform.state.counts.jsx + platform.state.counts.jsxs >= 1,
      'react/jsx-runtime 实现可能被内联：jsx 未被调用')
    check(platform.state.counts.primitives.has('Switch'),
      'ui-primitives 实现可能被内联：Switch 未被渲染')

    log('OK: client bundle 真实路径校验通过')
    log(`  loader id            = ${String(facts.id)}`)
    log(`  导出                 = ${Object.keys(exported).join(', ')}`)
    log(`  inject               = ${JSON.stringify(facts.inject)}`)
    log(`  包裹                 = flow:${facts.wrapped?.flow} assistant:${facts.wrapped?.assistant} tool:${facts.wrapped?.tool}`)
    log(`  条目重建后重新包裹   = ${facts.rebuilt}`)
    log(`  销毁后恢复官方组件   = ${facts.restored}`)
    log(`  回退边界             = ${facts.boundary}`)
    log(`  effect 数            = 无服务 ${facts.effects?.bare} / 有服务 ${facts.effects?.hydrated}`)
    log(`  form 订阅者          = ${facts.formSubscribers}`)
    log(`  传输失败结算         = ${facts.transportFailure}`)
    log(`  locale 注册          = ${facts.localeRegistrations} 次`)
    log(`  设置卡片 key         = ${String(card?.key)}`)
  } catch (error) {
    failures.push(`场景 B 崩溃：${error.message}`)
  }

  return { failures, notes, facts }
}

if (isMain()) {
  const { failures, notes } = await runSmoke({ log: (message) => console.log(message) })
  for (const note of notes) console.log(`  ${note}`)
  if (failures.length > 0) {
    console.error('\n❌ 客户端 smoke 失败：')
    for (const failure of failures) console.error(`   ${failure}`)
    process.exit(1)
  }
  process.exit(0)
}
