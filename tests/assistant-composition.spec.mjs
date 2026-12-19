/**
 * 插件组合层（`AutoAssistantMarkdown` / `AutoAssistantNodeView`）的行为测试。
 *
 * 这里是本插件**唯二**的「组合层」职责，两者都必须遵守 `wrap.ts` 的约定：
 * 任何宿主侧差异都降级为「插件不生效」，绝不让 DSH 崩溃。
 *
 * ## 覆盖两处真实缺口
 *
 * 1. **思考包装的判据**（`AutoAssistantMarkdown`）
 *    模型输出的 `<signature>` 协议块由克隆的 `reasoningText` 剥离。此前包装
 *    判据用的是**原始** `block.text.trim()`，于是「整段只有协议内容」的思考
 *    仍会创建 `ProcessReasoning` 包装：`AutoReasoningRow` 自己返回 `null`，
 *    页面上留下一个空的 `[data-turn-process-inline]` 外壳（整轮折叠时还会
 *    带上 hidden 属性）。判据必须改为**显示文本**非空白。
 *
 * 2. **可选宿主注入的降级**（`AutoAssistantNodeView`）
 *    `useContextMenu`、`fileMentions`、`resolveFilePath` 是宿主 scope 标准面
 *    注入的设施。版本不匹配、被别的插件覆盖或上游拆包时它们可能缺失或形状
 *    不对。此前是「存在就无条件调用 + 直接解构」，三种情况都会抛 TypeError；
 *    更糟的是 `typeof useContextMenu === 'function' ? useContextMenu() : …`
 *    让组件自身的 Hook 数量随注入存在性变化——运行中增删注入会抛
 *    「Rendered more/fewer hooks than …」。
 *
 * ## 为什么是真实组件而不是判据副本
 *
 * 复刻判据的探针与源码脱节后仍会通过。这里在 `module.registerHooks` 的加载期
 * shim 之下**渲染生产组件本身**：
 *
 * - `@deepseek-ai/dsh-client-ui-primitives` 的 `lib/index.js` 会拉进 `clsx`、
 *   `react-dom`、shiki 等未安装的 devDependency，因此用最小替身导出本插件
 *   真正用到的符号（`JsonBlock` / `MarkdownText` / `DisclosureRow` /
 *   `TextShimmer` / `IconThinkOutlineRegular`）；
 * - CSS Modules 由 Node 测试运行器直接加载会报未知扩展名，替身导出
 *   「任意键都返回稳定类名」的 Proxy；
 * - `@deepseek-ai/dsh-client-store` 的引擎依赖 `zustand` 未安装，替身提供
 *   `createSnapshotStore`（`settings.ts` 在模块加载期就要建一个）。
 *
 * 包装是否创建由**生产组件真实调用** `useGroupAction` 这个 prop 来观察：
 * `ProcessReasoning` 是唯一调用它的地方，因此「调用次数」就是「包装数量」，
 * 比按属性查找更直接，也不受 `data-turn-process-inline` 在 hidden=false 时
 * 不渲染（`hidden || undefined`）的影响。
 */
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import React from 'react'
import TestRenderer from 'react-test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/**
 * 官方 store 包的最小替身。
 *
 * 只实现 `settings.ts` 在模块加载期消费的 `createSnapshotStore`；接口与
 * `disclosure-reset.spec.mjs` 中的替身保持一致。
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

/**
 * 官方 UI primitives 的最小替身。
 *
 * 只导出两个克隆组件真正用到的符号。`DisclosureRow` 把生产组件传入的
 * `open` / `onToggle` / `collapsedContent` / `children` 原样落到宿主节点上，
 * 测试因此可以从真实渲染结果读取披露状态；`MarkdownText` 把文本落到
 * `data-testid` 上，用来断言「正文块仍然渲染」。
 */
const PRIMITIVES_DOUBLE = `import { createElement } from 'react'
export function DisclosureRow(props) {
  return createElement(
    'div',
    {
      'data-testid': 'disclosure-row',
      'data-open': props.open ? 'true' : 'false',
      onClick: props.onToggle,
    },
    props.collapsedContent,
    props.children,
  )
}
export function TextShimmer({ children }) {
  return createElement('span', null, children)
}
export function IconThinkOutlineRegular() {
  return null
}
export function MarkdownText(props) {
  return createElement('span', { 'data-testid': 'markdown-text' }, props.text)
}
export function JsonBlock(props) {
  return createElement('pre', { 'data-testid': 'json-block' }, props.label)
}`

/** CSS Modules 的最小替身：任意键都返回稳定类名。 */
const CSS_MODULE_DOUBLE = `export default new Proxy({}, {
  get: (_, key) => (typeof key === 'string' ? 'css-' + key : undefined),
})`

registerHooks({
  /**
   * 用内联源码顶替宿主专属模块的**加载**结果；其余 URL 原样交给 Node。
   *
   * 这里拦截 `load` 而不是改写 `resolve`：替身源码需要 `import 'react'`，
   * 而 `data:` URL 不是层级式 base，裸 specifier 无法从它解析；保留真实的
   * `file:` URL 才能沿用 Node 的包解析。同一个 URL 只求值一次，生产组件与
   * 测试因此拿到**同一个**模块实例。
   * @param {string} url - 已完成解析的模块 URL。
   * @param {object} context - 加载上下文。
   * @param {Function} nextLoad - Node 的默认加载器。
   * @returns {object} 加载结果。
   */
  load(url, context, nextLoad) {
    if (url.endsWith('/dsh-client-ui-primitives/lib/client.js')
      || url.endsWith('/dsh-client-ui-primitives/lib/index.js')) {
      return { format: 'module', source: PRIMITIVES_DOUBLE, shortCircuit: true }
    }
    if (url.endsWith('/dsh-client-store/lib/index.js')) {
      return { format: 'module', source: STORE_DOUBLE, shortCircuit: true }
    }
    if (url.startsWith('file:') && url.endsWith('.module.css')) {
      return { format: 'module', source: CSS_MODULE_DOUBLE, shortCircuit: true }
    }
    return nextLoad(url, context)
  },
})

// 必须在 `registerHooks` 之后动态导入：静态导入的整个图在求值前就完成链接。
const { AutoAssistantMarkdown } = await import('../src/client/assistant/AutoAssistantMarkdown.tsx')
const { AutoAssistantNodeView } = await import('../src/client/assistant/AutoAssistantNodeView.tsx')

/** 本地化替身：直接返回 key。 */
function t(key) {
  return key
}

/** 展示策略替身：折叠态预览可用、保留全部回复（只影响本文件未断言的派生值）。 */
function usePresentation(selector) {
  return selector({ foldedReplies: 'all', settledReasoningPreview: true })
}

/** 正文 Slot 替身：展开时渲染一个可定位的占位。 */
function renderSlot() {
  return React.createElement('div', { 'data-testid': 'reasoning-body' })
}

/**
 * 挂载生产 `AutoAssistantMarkdown`。
 * @param {readonly object[]} blocks - 该 `assistant-step` 节点的块。
 * @param {object} [overrides] - 覆盖默认 props。
 * @returns {{ renderer: object, groupCalls: object[] }} 渲染器与 `useGroupAction` 调用记录。
 */
function mountMarkdown(blocks, overrides = {}) {
  /** `ProcessReasoning` 每次创建都会调用一次 `useGroupAction`。 */
  const groupCalls = []
  const props = {
    step: 1,
    anchorSeq: 10,
    blocks,
    streaming: false,
    textInteractionSource: false,
    interrupted: false,
    loadImage: () => {},
    reasoningHidden: false,
    useGroupAction: (hidden, reveal) => {
      groupCalls.push({ hidden, reveal })
      return { current: null }
    },
    usePresentation,
    renderSlot,
    mentions: undefined,
    t,
    ...overrides,
  }
  let renderer
  TestRenderer.act(() => {
    renderer = TestRenderer.create(React.createElement(AutoAssistantMarkdown, props))
  })
  return { renderer, groupCalls }
}

/**
 * 统计渲染树里带 `data-turn-process-inline` 的包装数量。
 *
 * `ProcessReasoning` 把该属性写成 `hidden || undefined`：hidden=false 时
 * 属性整体不渲染，因此只能按 true 查；hidden=true 时必然出现。
 * @param {object} renderer - `react-test-renderer` 实例。
 * @returns {number} 包装数量。
 */
function processWrappers(renderer) {
  return renderer.root.findAllByProps({ 'data-turn-process-inline': true }).length
}

// ── 1. 思考包装只认「显示文本」 ─────────────────────────────────────────

test('signature-only：剥离后为空 → 不创建 ProcessReasoning 包装', () => {
  // 整段都是协议内容。AutoReasoningRow 自己会返回 null，若包装仍被创建，
  // 页面上就留下一个空的 [data-turn-process-inline] 外壳。
  const { renderer, groupCalls } = mountMarkdown([
    { kind: 'reasoning', text: '<signature>abc</signature>' },
  ], { reasoningHidden: true })
  assert.equal(groupCalls.length, 0, '显示文本为空时不得创建包装（useGroupAction 不应被调用）')
  assert.equal(processWrappers(renderer), 0, '不得出现空的 data-turn-process-inline 包装')
})

test('signature 未闭合（流式初期）→ 不创建包装', () => {
  const { groupCalls } = mountMarkdown([{ kind: 'reasoning', text: '<signature>abc' }])
  assert.equal(groupCalls.length, 0, '未闭合的协议块没有任何可显示内容')
})

test('只有开标签前缀（流式初期）→ 不创建包装', () => {
  for (const text of ['<', '<sig']) {
    const { groupCalls } = mountMarkdown([{ kind: 'reasoning', text }])
    assert.equal(groupCalls.length, 0, `text=${JSON.stringify(text)} 没有可显示内容`)
  }
})

test('纯空白思考 → 不创建包装（既有行为不得回退）', () => {
  const { groupCalls } = mountMarkdown([{ kind: 'reasoning', text: ' \n\t ' }])
  assert.equal(groupCalls.length, 0, '空白思考行不产生包装')
})

test('普通思考 → 恰好一个包装且渲染真实思考行', () => {
  const { renderer, groupCalls } = mountMarkdown([
    { kind: 'reasoning', text: '正常思考内容' },
  ], { reasoningHidden: true })
  assert.equal(groupCalls.length, 1, '有显示文本时必须创建包装')
  assert.equal(groupCalls[0].hidden, true, '折叠态把 hidden 原样传给 useGroupAction')
  assert.equal(processWrappers(renderer), 1, '包装带 data-turn-process-inline')
  assert.equal(renderer.root.findAllByProps({ 'data-testid': 'disclosure-row' }).length, 1,
    '包装内是真实渲染的思考行')
})

test('signature 块与正文块混排 → 只有正文产生块，包装数正确', () => {
  // 协议块被整段吃掉，不得留下空包装；正文照常渲染。
  const { renderer, groupCalls } = mountMarkdown([
    { kind: 'reasoning', text: '<signature>abc</signature>' },
    { kind: 'text', text: '回复正文' },
  ])
  assert.equal(groupCalls.length, 0, '协议块不产生包装')
  assert.equal(renderer.root.findAllByProps({ 'data-testid': 'markdown-text' }).length, 1,
    '正文块仍然渲染')
})

test('多段思考：只有显示文本非空的那段创建包装', () => {
  const { renderer, groupCalls } = mountMarkdown([
    { kind: 'reasoning', text: '<signature>abc</signature>' },
    { kind: 'reasoning', text: '真正的思考' },
  ], { streaming: true, reasoningHidden: true })
  assert.equal(groupCalls.length, 1, '只有一段可显示思考')
  assert.equal(processWrappers(renderer), 1)
  assert.equal(renderer.root.findAllByProps({ 'data-testid': 'disclosure-row' }).length, 1)
})

// ── 2. 可选宿主注入的降级 ───────────────────────────────────────────────

/** 模拟真实宿主 hook 的 Context 订阅：它必须占用一个 Hook 槽。 */
const FakeMenuContext = React.createContext(undefined)

/** 返回 undefined 的注入（宿主版本不匹配时的真实形状）。 */
function useContextMenuUndefined() {
  React.useContext(FakeMenuContext)
  return undefined
}

/** 返回值缺成员的注入。 */
function useContextMenuIncomplete() {
  React.useContext(FakeMenuContext)
  return {}
}

/**
 * 构造生产 `AutoAssistantNodeView` 的完整 props。
 *
 * 只有 `useTurnData` 的 `turn-tail` 里带 closing（`owner` 才会成立），
 * `fileMentions` 因此一定被调用——这正是「提及链路是否可用」的观察点。
 * @param {object} [overrides] - 覆盖默认注入。
 * @returns {{ props: object, calls: object }} props 与调用记录。
 */
function nodeViewProps(overrides = {}) {
  const calls = { fileMentions: [], gestures: [], resolve: [], triggerProps: [] }
  const menu = useMenuSpy(calls)
  const props = {
    node: {
      anchorSeq: 10,
      data: {
        step: 5,
        blocks: [{ kind: 'reasoning', text: '思考' }],
        status: 'settled',
        finalNode: { seq: 42 },
      },
      location: { kind: 'step', turn: { status: 'closed' } },
    },
    groupPart: undefined,
    useGroupAction: () => ({ current: null }),
    useTurnData: () => ({ closing: { finalNode: { seq: 42 } } }),
    turnProcess: undefined,
    openFile: () => {},
    loadImage: () => {},
    fileMentions: (owner, getFileTriggerProps) => {
      calls.fileMentions.push({ owner, getFileTriggerProps })
      return { resolve: () => undefined }
    },
    usePresentation,
    renderSlot: () => null,
    t,
    sessionId: 'session-1',
    useContextMenu: menu,
    resolveFilePath: (path) => {
      calls.resolve.push(path)
      return `/resolved/${path}`
    },
    ...overrides,
  }
  return { props, calls }
}

/**
 * 齐全注入的 `useContextMenu` 实现，并把每次 `getTriggerProps` 的入参记下来。
 * @param {object} calls - 调用记录。
 * @returns {Function} 模拟宿主 hook。
 */
function useMenuSpy(calls) {
  return function useContextMenu() {
    React.useContext(FakeMenuContext)
    return {
      getTriggerProps: (build) => {
        calls.gestures.push(build)
        return { 'data-gesture': 'file' }
      },
    }
  }
}

/**
 * 挂载生产 `AutoAssistantNodeView`。
 * @param {object} props - 完整 props。
 * @returns {object} 渲染器。
 */
function mountNodeView(props) {
  let renderer
  TestRenderer.act(() => {
    renderer = TestRenderer.create(React.createElement(AutoAssistantNodeView, props))
  })
  return renderer
}

/**
 * 定位生产 `AutoAssistantMarkdown` 实例并读取其 props。
 *
 * `AutoAssistantMarkdown` 是 `memo` 组件：React 18 为它建两层 fiber（memo 包装
 * 与内层函数），`findByType` 只能命中其中一种。这里按「组件类型或其内层函数
 * 名」都算。
 * @param {object} renderer - `react-test-renderer` 实例。
 * @returns {object} Markdown 层收到的 props。
 */
function markdownOf(renderer) {
  const markdown = renderer.root.findAll(node => node.type === AutoAssistantMarkdown
    || (typeof node.type === 'function' && node.type.name === 'AutoAssistantMarkdown'))
  assert.equal(markdown.length, 1, '渲染树里应恰有一个 AutoAssistantMarkdown')
  return markdown[0].props
}

/**
 * 读取交给 Markdown 层的 `mentions`。
 * @param {object} renderer - `react-test-renderer` 实例。
 * @returns {object|undefined} 文件提及。
 */
function mentionsOf(renderer) {
  return markdownOf(renderer).mentions
}

test('注入齐全：普通 props 原样下传，提及手势完整', () => {
  const { props, calls } = nodeViewProps()
  const renderer = mountNodeView(props)
  const markdown = markdownOf(renderer)
  assert.equal(markdown.step, 5, 'step 原样下传')
  assert.equal(markdown.anchorSeq, 10, 'anchorSeq 原样下传')
  assert.equal(markdown.streaming, false, 'settled 不是流式')
  assert.equal(calls.fileMentions.length, 1, 'owner 成立时解析一次提及')
  const { owner, getFileTriggerProps } = calls.fileMentions[0]
  assert.deepEqual(owner.turn, { status: 'closed' }, 'owner 带 Turn 身份')
  assert.equal(owner.seq, 42, 'owner 带 finalNode 序号')
  assert.equal(typeof getFileTriggerProps, 'function', '提及拿到普通手势绑定')
  assert.notEqual(mentionsOf(renderer), undefined, 'mentions 下传给 Markdown 层')
  // 手势：路径先经 resolveFilePath 解析，再包成文件的右键菜单构造器。
  const trigger = getFileTriggerProps('a.ts')
  assert.deepEqual(trigger, { 'data-gesture': 'file' }, '返回宿主给的触发属性')
  // 宿主只在我们真正触发手势（右键/键盘）时才展开构造器，因此这里手动调用。
  const build = calls.gestures.at(-1)
  assert.equal(typeof build, 'function', '把构造器交给宿主的 getTriggerProps')
  assert.deepEqual(build(), {
    kind: 'file', value: { sessionId: 'session-1', path: '/resolved/a.ts' },
  }, '构造器内容是文件的 Session 内绝对路径')
  assert.deepEqual(calls.resolve, ['a.ts'], '路径经 resolveFilePath 解析')
})

test('useContextMenu 返回 undefined → 降级为无手势且不抛错', () => {
  const { props, calls } = nodeViewProps({
    useContextMenu: useContextMenuUndefined,
  })
  const renderer = mountNodeView(props)
  assert.notEqual(mentionsOf(renderer), undefined, '提及仍然解析（普通点击照常工作）')
  const { getFileTriggerProps } = calls.fileMentions[0]
  assert.deepEqual(getFileTriggerProps('a.ts'), {}, '没有右键手势')
  assert.equal(calls.gestures.length, 0, '不调用宿主的 getTriggerProps')
})

test('useContextMenu 返回值缺 getTriggerProps → 降级为无手势', () => {
  const { props, calls } = nodeViewProps({
    useContextMenu: useContextMenuIncomplete,
  })
  const renderer = mountNodeView(props)
  assert.notEqual(mentionsOf(renderer), undefined, '提及仍然解析')
  const { getFileTriggerProps } = calls.fileMentions[0]
  assert.deepEqual(getFileTriggerProps('a.ts'), {}, '没有右键手势')
  assert.equal(calls.resolve.length, 0, '手势缺失时不必解析路径')
})

test('fileMentions 缺失 → 提及降级为 undefined 且不抛错', () => {
  const { props } = nodeViewProps({ fileMentions: undefined })
  const renderer = mountNodeView(props)
  assert.equal(mentionsOf(renderer), undefined, '没有提供者就不渲染提及链接')
})

test('resolveFilePath 缺失 → 提及仍解析、手势退化为空', () => {
  const { props, calls } = nodeViewProps({ resolveFilePath: undefined })
  const renderer = mountNodeView(props)
  assert.notEqual(mentionsOf(renderer), undefined, '提及本身不依赖路径解析')
  const { getFileTriggerProps } = calls.fileMentions[0]
  assert.deepEqual(getFileTriggerProps('a.ts'), {}, '无法解析路径就没有手势')
  assert.equal(calls.gestures.length, 0, '不调用宿主的 getTriggerProps')
})

test('注入在运行中删除再恢复 → 不抛 Hook 顺序错误', () => {
  const { props } = nodeViewProps()
  const renderer = mountNodeView(props)
  // 存在 → 缺失：此前少调用一个 Hook，React 会抛
  // "Rendered more/fewer hooks than during the previous render"。
  TestRenderer.act(() => {
    renderer.update(React.createElement(AutoAssistantNodeView, { ...props, useContextMenu: undefined }))
  })
  // 缺失 → 恢复：反向切换同样必须安全。
  TestRenderer.act(() => {
    renderer.update(React.createElement(AutoAssistantNodeView, props))
  })
  assert.equal(mentionsOf(renderer) === undefined, false, '恢复后提及继续工作')
})

test('注入在运行中新增 → 不抛 Hook 顺序错误', () => {
  const { props } = nodeViewProps({ useContextMenu: undefined })
  const renderer = mountNodeView(props)
  TestRenderer.act(() => {
    renderer.update(React.createElement(AutoAssistantNodeView, props))
  })
  assert.notEqual(mentionsOf(renderer), undefined, '注入到来后提及继续工作')
})
