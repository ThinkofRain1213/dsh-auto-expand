/**
 * 设置卡片（`SettingsCard`）的交互行为测试。
 *
 * ## 覆盖四个真实缺口
 *
 * 1. **非法数字草稿被旧值覆盖**（`NumberRow`）
 *    键入 `abc` 后失焦，`focused` 从 true 变 false 会触发「跟随外部值」的
 *    `useEffect`，把 `abc` 换成快照里的旧值 —— 用户打的内容和红字一起消失，
 *    看起来像输入被吞掉。正确语义：非法草稿失焦后**原样保留**（含红字），
 *    修正成合法值后仍能提交。
 *
 * 2. **写入失败静默**（`applySetting`）
 *    所有写入口都 `void setAutoExpandSetting(...)`，Host 拒绝（resolve false）
 *    或传输异常（reject）时页面没有任何提示。正确语义：写入口集中到
 *    `applySetting`，**await** 结果，失败时渲染一个可访问的 `role="alert"`
 *    提示；成功时清除。
 *
 * 3. **两个同值下拉的可访问名称相同**（`SelectRow`）
 *    「思考收起时机」与「工具收起时机」都显示「下一批操作出现时」，按钮的
 *    accessible name 只有当前值，屏幕阅读器无法区分。正确语义：用
 *    `aria-labelledby` 同时关联**行标题**与**当前值**。
 *
 * 4. **X-03：菜单打开期间外部锁定**
 *    时机行的菜单已展开时，Host 快照把操作组关掉（外部锁定）。行已
 *    `disabled`，但菜单仍留在页面上、选项仍可点 —— 点到就会写入一个已被
 *    门控的值。正确语义：行一旦被锁，菜单必须关闭。
 *
 * X-02（恢复默认 / blur 的事件顺序）先写事件序列回归测试；若当前实现不会
 * 产生错误写入，就**只记录、不改行为**（brief 的「只有复现才改」）。
 *
 * ## 为什么要给官方原语打桩
 *
 * 官方 `@deepseek-ai/dsh-client-ui-primitives` 的 `lib/index.js` 会拉进
 * `clsx` / `react-dom` / `shiki` 等未安装的 devDependency。这里用
 * `module.registerHooks` 在**加载期**换成最小替身，替身严格照抄被测组件
 * 依赖的那部分官方契约（label ↔ input 的 `htmlFor`/`id`、`invalid` 的
 * 红字 `<p>`、`overridden` 的恢复按钮、`Menu` 的 anchor + items），
 * 生产组件本身是真实代码。
 *
 * 同理 `@deepseek-ai/dsh-client-store` 的引擎依赖 `zustand` 未安装，
 * 换成与官方 `createSnapshotStore` 语义一致的快照实现；CSS Modules 换成
 * 「任意键返回稳定类名」的 Proxy（样式契约由源码断言覆盖）。
 */
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import TestRenderer from 'react-test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * 官方 store 包的最小替身。
 *
 * `set` 与官方一致地**整份替换**并通知；`settingsSource` 只用这三个方法。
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
 * 只实现被测组件真正消费的契约：
 *  - `Switch`：`role="switch"` + `aria-checked` + `aria-label`（= 行标题），
 *    `disabled` 时拒绝回调；
 *  - `SettingsValueField`：`<label htmlFor>` ↔ `<input id>`，`invalid` 时渲染
 *    红字 `<p>`（`invalidLabel`），`hint` 缺席时那段 `<p>` 整体不渲染，
 *    `overridden` 时渲染「恢复默认」按钮（`onReset`）；
 *  - `Menu`：anchor 原样渲染，`open` 时把 `items` 渲染成 `menuitemradio`。
 */
const PRIMITIVES_DOUBLE = `import { createElement } from 'react'
export function Switch(props) {
  return createElement('button', {
    type: 'button',
    role: 'switch',
    'aria-checked': props.checked ? 'true' : 'false',
    'aria-label': props.label,
    ...props.title === undefined ? {} : { title: props.title },
    disabled: props.disabled === true,
    onClick: () => { if (props.disabled !== true) props.onChange(!props.checked) },
  })
}
export function IconChevronDownOutlineRegular() { return null }
export function IconInfoOutlineRegular() { return null }
export function SettingsValueField(props) {
  const messageId = props.id + '-message'
  const hasMessage = props.invalid || Boolean(props.hint)
  return createElement('div', { 'data-testid': 'value-field' },
    createElement('label', { htmlFor: props.id }, props.label),
    props.overridden
      ? createElement('button', {
        type: 'button',
        'data-testid': 'value-reset',
        disabled: props.disabled === true,
        onClick: () => { if (props.disabled !== true) props.onReset() },
      }, props.resetLabel)
      : null,
    createElement('input', {
      id: props.id,
      'data-testid': 'value-input',
      value: props.text,
      disabled: props.disabled === true,
      ...props.invalid ? { 'aria-invalid': 'true' } : {},
      onChange: (event) => { props.onEdit(event.target.value) },
    }),
    hasMessage
      ? createElement('p', {
        id: messageId,
        'data-testid': 'value-message',
      }, props.invalid ? props.invalidLabel : props.hint)
      : null,
  )
}
export function Menu(props) {
  return createElement('div', { 'data-testid': 'menu' },
    props.anchor,
    props.open
      ? createElement('div', { role: 'menu' },
        props.items.map(item => createElement('button', {
          key: item.id,
          type: 'button',
          role: 'menuitemradio',
          'aria-checked': item.id === props.selectedId ? 'true' : 'false',
          onClick: () => { props.onSelect(item.id) },
        }, item.label)))
      : null,
  )
}
`

/** CSS Modules 的最小替身：任意键都返回稳定类名。 */
const CSS_MODULE_DOUBLE = `export default new Proxy({}, {
  get: (_, key) => (typeof key === 'string' ? 'css-' + key : undefined),
})`

registerHooks({
  /**
   * 用内联源码顶替宿主专属模块的**加载**结果；其余 URL 原样交给 Node。
   * 保留真实的 `file:` URL 才能让替身里的 `import 'react'` 按包解析。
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
const { SettingsCard } = await import('../src/client/settings-card.tsx')
const {
  DEFAULT_SETTINGS, attachSettingsForm, settingsSource,
} = await import('../src/client/settings.ts')

/** 本地化替身：直接返回 key（断言里读到的就是 key 本身）。 */
function translate(key) {
  return key
}

/**
 * 构造有状态的假 `configForms` 表单。
 *
 * @param {object} [options] - `value` 是初始设置；`set` 覆盖写入行为。
 * @returns {object} 表单与写入记录。
 */
function fakeForm(options = {}) {
  let current = { status: 'ready', value: { ...DEFAULT_SETTINGS, ...options.value } }
  const listeners = new Set()
  const writes = []
  return {
    writes,
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: async (field, value) => {
      writes.push({ field, value })
      return options.set === undefined ? true : options.set(field, value)
    },
    /** 模拟 Host 文档的外部快照变化（另一端写入 / 重连后对账）。 */
    publish(value) {
      current = { ...current, value }
      for (const listener of [...listeners]) listener()
    },
  }
}

/**
 * 接管一个假表单，并把模块级快照复位到默认值。
 *
 * @param {object} t - Node test context（用于用例级清理）。
 * @param {object} [options] - 传给 {@link fakeForm}。
 * @returns {object} 假表单。
 */
function useFakeForm(t, options = {}) {
  const form = fakeForm(options)
  const dispose = attachSettingsForm(form)
  settingsSource.set({ ...DEFAULT_SETTINGS, ...options.value })
  t.after(() => {
    dispose()
    settingsSource.set({ ...DEFAULT_SETTINGS })
  })
  return form
}

/**
 * 挂载生产 `SettingsCard`。
 * @param {object} t - Node test context（用于卸载）。
 * @returns {object} `react-test-renderer` 实例。
 */
function mountCard(t) {
  let renderer
  TestRenderer.act(() => {
    renderer = TestRenderer.create(React.createElement(SettingsCard, { t: translate }))
  })
  t.after(() => { TestRenderer.act(() => { renderer.unmount() }) })
  return renderer
}

/**
 * 数字行的焦点代理容器（`onFocusCapture` / `onBlurCapture` 的挂载点）。
 * @param {object} renderer - `react-test-renderer` 实例。
 * @returns {object} 该容器实例。
 */
function fieldSlot(renderer) {
  return renderer.root.findAll(node => typeof node.props.onBlurCapture === 'function')[0]
}

/** @param {object} renderer - 实例。 @returns {object} 数字输入框。 */
function numberInput(renderer) {
  return renderer.root.findByProps({ 'data-testid': 'value-input' })
}

/** @param {object} renderer - 实例。 @returns {string|null} 红字/提示文本。 */
function messageText(renderer) {
  const nodes = renderer.root.findAllByProps({ 'data-testid': 'value-message' })
  return nodes.length === 0 ? null : nodes[0].children.join('')
}

/** @param {object} renderer - 实例。 @returns {object[]} 全部开关按钮。 */
function switches(renderer) {
  return renderer.root.findAll(node => node.type === 'button' && node.props.role === 'switch')
}

/** @param {object} renderer - 实例。 @returns {object[]} 全部下拉触发按钮。 */
function selectors(renderer) {
  return renderer.root.findAll(
    node => node.type === 'button' && node.props['aria-haspopup'] === 'menu',
  )
}

/** @param {object} renderer - 实例。 @returns {object[]} 全部可访问错误提示。 */
function alerts(renderer) {
  return renderer.root.findAll(node => node.props.role === 'alert')
}

/** @param {object} renderer - 实例。 @returns {object[]} 菜单里的选项。 */
function menuItems(renderer) {
  return renderer.root.findAll(
    node => node.type === 'button' && node.props.role === 'menuitemradio',
  )
}

/**
 * 按 `aria-labelledby` 解析 accessible name（空格分隔的 id 依次取文本）。
 * @param {object} renderer - 实例。
 * @param {string|undefined} labelledBy - 空格分隔的 id 列表。
 * @returns {string|undefined} 拼起来的可访问名称。
 */
function accessibleName(renderer, labelledBy) {
  if (labelledBy === undefined) return undefined
  return labelledBy
    .split(' ')
    .map(id => renderer.root.findAll(node => node.props.id === id)[0])
    .map(node => (node === undefined ? '' : node.children.join('')))
    .join(' ')
}

// ── 1. 非法数字草稿：失焦保留，修正后可提交 ──────────────────────────────

test('键入 abc 后失焦：草稿与红字都保留，不被旧值覆盖', (t) => {
  useFakeForm(t)
  const renderer = mountCard(t)

  TestRenderer.act(() => { fieldSlot(renderer).props.onFocusCapture() })
  TestRenderer.act(() => {
    numberInput(renderer).props.onChange({ target: { value: 'abc' } })
  })

  assert.equal(numberInput(renderer).props.value, 'abc', '草稿必须是用户键入的内容')
  assert.equal(messageText(renderer), 'heightPercentNotNumber', '非法时显示红字')

  TestRenderer.act(() => { fieldSlot(renderer).props.onBlurCapture() })

  assert.equal(numberInput(renderer).props.value, 'abc',
    '失焦后草稿必须保留：静默换回旧值会让用户以为输入被吞掉')
  assert.equal(messageText(renderer), 'heightPercentNotNumber',
    '红字必须与草稿一起保留，否则用户不知道哪里错了')
})

test('非法草稿失焦不提交；改成合法值后失焦提交', (t) => {
  const form = useFakeForm(t)
  const renderer = mountCard(t)

  TestRenderer.act(() => { fieldSlot(renderer).props.onFocusCapture() })
  TestRenderer.act(() => {
    numberInput(renderer).props.onChange({ target: { value: 'abc' } })
  })
  TestRenderer.act(() => { fieldSlot(renderer).props.onBlurCapture() })
  assert.deepEqual(form.writes, [], '非法草稿不得写入 Host')

  TestRenderer.act(() => {
    numberInput(renderer).props.onChange({ target: { value: '150' } })
  })
  TestRenderer.act(() => { fieldSlot(renderer).props.onBlurCapture() })

  assert.deepEqual(form.writes, [{ field: 'groupHeightPercent', value: 150 }],
    '修正为合法值后，失焦必须提交')
  assert.equal(numberInput(renderer).props.value, '150')
  assert.equal(messageText(renderer), null, '提交后不再显示红字')
})

test('空草稿等价于恢复默认 100', (t) => {
  const form = useFakeForm(t, { value: { groupHeightPercent: 50 } })
  const renderer = mountCard(t)

  TestRenderer.act(() => { fieldSlot(renderer).props.onFocusCapture() })
  TestRenderer.act(() => {
    numberInput(renderer).props.onChange({ target: { value: '' } })
  })
  TestRenderer.act(() => { fieldSlot(renderer).props.onBlurCapture() })

  assert.deepEqual(form.writes, [{ field: 'groupHeightPercent', value: 100 }])
  assert.equal(numberInput(renderer).props.value, '100')
})

// ── 1b. 存量 `1e308`：真实渲染必须报「过大」，且不写 Host ────────────────
//
// ## 为什么这条必须是**真实渲染**测试
//
// `1e308` 是**有限数**。若 `NumberRow` 只判 `Number.isFinite`，它会放行，
// 然后生成 `min(Infinitypx, …)` —— 浏览器静默丢掉整条声明，用户看到
// 「输入被接受、高度没变」。
//
// 只断言 `classify()`（`tests/group-height.spec.mjs`）不够：那只是复述判据，
// 删掉 `NumberRow` 的「过大」分支、或把它错接成 `notNumberLabel`，复述测试
// 依然全绿。这条测试锁住的是**三个可观察后果**：
//
//  1. 红字是 `heightPercentTooLarge`（不是 `heightPercentNotNumber`）；
//  2. 失焦后草稿原样保留（用户看得见自己存下来的值，能改）；
//  3. 一次 Host 写入都没有（非法值不得进入设置文档）。

test('存量 1e308 渲染为「过大」：显示 heightPercentTooLarge、失焦保留草稿且不写入', (t) => {
  const form = useFakeForm(t, { value: { groupHeightPercent: 1e308 } })
  const renderer = mountCard(t)

  assert.equal(numberInput(renderer).props.value, '1e+308',
    '初始草稿必须来自快照里的存量值')
  assert.equal(messageText(renderer), 'heightPercentTooLarge',
    '1e308 是有限数：必须报「过大」，不能诬告成「请填数字」')

  TestRenderer.act(() => { fieldSlot(renderer).props.onFocusCapture() })
  TestRenderer.act(() => {
    numberInput(renderer).props.onChange({ target: { value: '1e+308' } })
  })
  TestRenderer.act(() => { fieldSlot(renderer).props.onBlurCapture() })

  assert.equal(numberInput(renderer).props.value, '1e+308',
    '失焦后草稿必须原样保留：否则用户看不到自己存下来的值，也无从修正')
  assert.equal(messageText(renderer), 'heightPercentTooLarge', '红字必须与草稿一起保留')
  assert.deepEqual(form.writes, [], '非法草稿不得写入 Host')
  assert.equal(alerts(renderer).length, 0, '未发起写入 ⇒ 不得出现「保存失败」提示')
})

test('草稿改成 1e+308 后失焦：不写入、保留草稿并报「过大」', (t) => {
  // 上一条的草稿与快照同值，`next === value` 的相等短路会**掩盖**「非法就不
  // 提交」这条闸门。这里从合法值 50 改成 1e+308：没有闸门就会真的写进 Host。
  const form = useFakeForm(t, { value: { groupHeightPercent: 50 } })
  const renderer = mountCard(t)

  TestRenderer.act(() => { fieldSlot(renderer).props.onFocusCapture() })
  TestRenderer.act(() => {
    numberInput(renderer).props.onChange({ target: { value: '1e+308' } })
  })
  TestRenderer.act(() => { fieldSlot(renderer).props.onBlurCapture() })

  assert.deepEqual(form.writes, [], '有限但派生乘法溢出的草稿不得写入 Host')
  assert.equal(numberInput(renderer).props.value, '1e+308', '失焦后草稿必须保留')
  assert.equal(messageText(renderer), 'heightPercentTooLarge', '必须报「过大」而不是「不是数字」')
})

test('存量 1e308 可被修成合法值并提交（修复路径畅通）', (t) => {
  const form = useFakeForm(t, { value: { groupHeightPercent: 1e308 } })
  const renderer = mountCard(t)

  TestRenderer.act(() => { fieldSlot(renderer).props.onFocusCapture() })
  TestRenderer.act(() => {
    numberInput(renderer).props.onChange({ target: { value: '100' } })
  })
  TestRenderer.act(() => { fieldSlot(renderer).props.onBlurCapture() })

  assert.deepEqual(form.writes, [{ field: 'groupHeightPercent', value: 100 }],
    '用户把存量非法值改成 100 时必须能写回 Host —— 这正是 Host 激活必须成功的理由')
  assert.equal(numberInput(renderer).props.value, '100')
  assert.equal(messageText(renderer), null, '修正后红字消失')
})

// ── 2. 写入失败：await 结果并显示可访问错误 ───────────────────────────────

test('Host 拒绝：await 到结果后显示可访问错误，不静默', async (t) => {
  useFakeForm(t, { set: () => Promise.resolve(false) })
  const renderer = mountCard(t)

  assert.equal(alerts(renderer).length, 0, '初始没有错误')

  await TestRenderer.act(async () => { switches(renderer)[0].props.onClick() })

  assert.equal(alerts(renderer).length, 1, 'Host 明确拒绝时必须出现可访问错误')
  assert.equal(alerts(renderer)[0].children.join(''), 'saveFailed')
})

test('写入结果未回来之前不得报告失败（必须 await）', async (t) => {
  /** 由测试控制的挂起写入。 */
  let release
  useFakeForm(t, {
    set: () => new Promise((resolve) => { release = resolve }),
  })
  const renderer = mountCard(t)

  TestRenderer.act(() => { switches(renderer)[0].props.onClick() })
  assert.equal(alerts(renderer).length, 0, '结果未定之前不能猜测失败')

  await TestRenderer.act(async () => { release(false) })
  assert.equal(alerts(renderer).length, 1, '拒绝结果落地后才报告失败')
})

test('传输异常：显示可访问错误且不产生未处理拒绝', async (t) => {
  useFakeForm(t, { set: () => Promise.reject(new Error('boom')) })
  const renderer = mountCard(t)

  await TestRenderer.act(async () => { switches(renderer)[0].props.onClick() })

  assert.equal(alerts(renderer).length, 1, '传输异常同样必须给出可访问错误')
  assert.equal(alerts(renderer)[0].children.join(''), 'saveFailed')
})

test('写入成功不显示错误；后续成功写入会清除上一次的错误', async (t) => {
  /** 第一次拒绝、之后接受。 */
  let attempt = 0
  useFakeForm(t, {
    set: () => {
      attempt += 1
      return Promise.resolve(attempt > 1)
    },
  })
  const renderer = mountCard(t)

  await TestRenderer.act(async () => { switches(renderer)[0].props.onClick() })
  assert.equal(alerts(renderer).length, 1, '第一次被拒绝 → 报错')

  await TestRenderer.act(async () => { switches(renderer)[0].props.onClick() })
  assert.equal(alerts(renderer).length, 0, '重试成功后错误必须清除')
})

test('并发写入：较早的失败不得覆盖较新写入的成功', async (t) => {
  /** 两次写入的结算函数，由测试决定顺序。 */
  const releases = []
  useFakeForm(t, {
    set: () => new Promise((resolve) => { releases.push(resolve) }),
  })
  const renderer = mountCard(t)

  TestRenderer.act(() => { switches(renderer)[0].props.onClick() })
  TestRenderer.act(() => { switches(renderer)[0].props.onClick() })
  assert.equal(releases.length, 2, '两次点击各发起一次写入')

  await TestRenderer.act(async () => { releases[0](false) })
  await TestRenderer.act(async () => { releases[1](true) })

  assert.equal(alerts(renderer).length, 0,
    '最新一次写入已成功，较早的失败不得留下过期的错误提示')
})

// ── 3. 下拉的可访问名称：标题 + 当前值 ────────────────────────────────────

test('两个同值时机下拉的可访问名称包含各自标题与当前值', (t) => {
  useFakeForm(t)
  const renderer = mountCard(t)

  const selectorsInDom = selectors(renderer)
  assert.equal(selectorsInDom.length, 9,
    '九个下拉：组级时机/条件/手动行、思考时机、工具时机、隐藏查看按钮、命令结果时机、上下文与提示时机、高度范围')

  const names = selectorsInDom.map(button => accessibleName(
    renderer,
    button.props['aria-labelledby'],
  ))
  const reasoningName = names.find(name => name.includes('reasoningTimingTitle'))
  const toolName = names.find(name => name.includes('toolTimingTitle'))
  assert.ok(reasoningName !== undefined, '必须存在思考时机下拉，可访问名称包含行标题')
  assert.ok(toolName !== undefined, '必须存在工具时机下拉，可访问名称包含行标题')

  assert.ok(reasoningName.includes('timingNextCall'),
    `思考时机行的可访问名称必须含当前值，实际：${reasoningName}`)
  assert.ok(toolName.includes('timingNextCall'),
    `工具时机行同理，实际：${toolName}`)

  assert.notEqual(reasoningName, toolName,
    '两行当前值相同，名称必须靠行标题区分，否则屏幕阅读器无法分辨')
})

test('隐藏查看按钮下拉同样带标题与当前值', (t) => {
  useFakeForm(t)
  const renderer = mountCard(t)

  const buttons = selectors(renderer)
  const inspect = buttons.find((button) => {
    const name = accessibleName(renderer, button.props['aria-labelledby'])
    return name.includes('inspectScopeTitle')
  })
  assert.ok(inspect !== undefined, '必须存在隐藏查看按钮下拉')
  const name = accessibleName(renderer, inspect.props['aria-labelledby'])
  assert.ok(name.includes('inspectScopeTitle'), `实际：${name}`)
  assert.ok(name.includes('inspectScopeAll'), `实际：${name}`)
})

// ── 4. X-02：恢复默认 / blur 的事件序列 ──────────────────────────────────

test('X-02：blur 提交草稿后再点恢复默认，最终写入默认值', (t) => {
  const form = useFakeForm(t, { value: { groupHeightPercent: 50, groupHeightMode: 'auto-expand' } })
  const renderer = mountCard(t)

  TestRenderer.act(() => { fieldSlot(renderer).props.onFocusCapture() })
  TestRenderer.act(() => {
    numberInput(renderer).props.onChange({ target: { value: '150' } })
  })
  // 真实浏览器的顺序：mousedown → blur → mouseup → click。
  TestRenderer.act(() => { fieldSlot(renderer).props.onBlurCapture() })
  const reset = renderer.root.findByProps({ 'data-testid': 'value-reset' })
  TestRenderer.act(() => { reset.props.onClick() })

  assert.deepEqual(form.writes, [
    { field: 'groupHeightPercent', value: 150 },
    { field: 'groupHeightPercent', value: 100 },
  ], 'blur 先提交草稿，恢复默认再写 100')
  assert.equal(numberInput(renderer).props.value, '100', '最终草稿对齐默认值')
})

test('X-02：非法草稿下点恢复默认仍写回 100', (t) => {
  const form = useFakeForm(t, { value: { groupHeightPercent: 50, groupHeightMode: 'auto-expand' } })
  const renderer = mountCard(t)

  TestRenderer.act(() => { fieldSlot(renderer).props.onFocusCapture() })
  TestRenderer.act(() => {
    numberInput(renderer).props.onChange({ target: { value: 'abc' } })
  })
  TestRenderer.act(() => { fieldSlot(renderer).props.onBlurCapture() })
  const reset = renderer.root.findByProps({ 'data-testid': 'value-reset' })
  TestRenderer.act(() => { reset.props.onClick() })

  assert.deepEqual(form.writes, [{ field: 'groupHeightPercent', value: 100 }],
    '非法草稿不提交，恢复默认仍必须写回 100')
  assert.equal(numberInput(renderer).props.value, '100')
})

// ── 5. X-03：菜单打开期间外部锁定 ────────────────────────────────────────

test('X-03：菜单打开期间行被外部锁定 → 菜单关闭且控件禁用', (t) => {
  const form = useFakeForm(t)
  const renderer = mountCard(t)

  TestRenderer.act(() => { selectors(renderer)[0].props.onClick() })
  assert.equal(menuItems(renderer).length, 3, '点击组级收起时机后菜单展开（三档）')

  // Host 快照外部变化：操作组被关掉 → 思考时机行被门控。
  TestRenderer.act(() => {
    form.publish({ ...DEFAULT_SETTINGS, groupAutoExpand: false })
  })

  assert.equal(selectors(renderer)[0].props.disabled, true, '锁定后控件必须禁用')
  assert.equal(menuItems(renderer).length, 0,
    '锁定后菜单必须关闭：行已不可操作，留着可点的选项会写入被门控的值')
})

test('X-03：未被锁定的行打开菜单不受影响', (t) => {
  useFakeForm(t)
  const renderer = mountCard(t)

  const timing = selectors(renderer)[4]
  TestRenderer.act(() => { timing.props.onClick() })
  assert.equal(selectors(renderer)[3].props.disabled, false,
    '点击工具时机不得错误锁定另一条可用的思考时机行')
  assert.equal(menuItems(renderer).length, 4, '工具时机行仍可展开')
})

// ── 6. 样式契约：锁定 hint 变灰、invalid 保持红色 ────────────────────────

test('锁定数字行的 hint 用 dimmed 色，invalid 红字不被覆盖', () => {
  // 只断言**选择器**：注释里会引用旧写法，去掉注释才不会被文档文字误伤。
  const css = readFileSync(join(ROOT, 'src/client/settings-card.module.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//gu, '')

  assert.match(css, /\.fieldGated\s+label\b[^{]*\{[^}]*label-dimmed/su,
    '被锁行的官方 label 必须用 label-dimmed')
  assert.match(css, /\.fieldGated\s+\.hintText\b[^{]*\{[^}]*label-dimmed/su,
    '被锁行的 hint 文字必须用 label-dimmed（锁定说明要变灰）')
  assert.doesNotMatch(css, /\.fieldGated\s+p\b/u,
    '不得把 .fieldGated 下的 <p> 一律改灰：invalid 红字必须保持红色')
  assert.match(css, /\.saveError\b[^{]*\{[^}]*state-error-primary/su,
    '保存失败提示必须用错误色 token')
  assert.match(css, /\.hintText\b[^{]*\{[^}]*label-tertiary/su,
    '未锁定的 hint 仍是三级标签色')
})
