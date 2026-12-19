/**
 * 插件包裹层的一次性错误回退。
 *
 * 背景：三个包裹点都只替换渲染组件，插件自身的渲染代码一旦抛错，官方 Slot
 * 的错误边界会把整行/整组隐藏掉。这里钉住契约：
 *  - 插件 outer **首次**渲染失败时，用**原始 props**渲染官方 Inner；
 *  - 回退的官方 Inner 再次失败时，错误继续抛给父/官方边界——不重试、不伪装恢复；
 *  - 成功路径完全不经过回退，仍渲染插件 outer；
 *  - 回退是 latch 的：失败后即使 props 变化也不再重试 outer。
 *
 * 同时钉住 `wrapEntry` 的接入方式：注册到 entry 上的必须是**最终 outer 外的
 * 回退边界**，Task 1 的所有权记录（接管、任意顺序 dispose、还原）保持不变。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import TestRenderer from 'react-test-renderer'

import { withInnerFallback } from '../src/client/wrap-error-boundary.tsx'
import { NOOP, wrapEntry } from '../src/client/wrap.ts'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/**
 * React 19 的 test renderer 要求渲染通过 act 提交；错误边界回退同样需要
 * 在 act 内完成提交后才能读取 renderer.root。
 * @param {object} element - 要渲染的 React 元素。
 * @returns {object} test renderer。
 */
function render(element) {
  let renderer
  TestRenderer.act(() => { renderer = TestRenderer.create(element) })
  return renderer
}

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

/**
 * 临时静音 console.error。
 *
 * React 18 会为「被错误边界接住」的渲染错误打印错误日志，测试里不需要它。
 * @returns 恢复原函数的闭包。
 */
function silenceErrors() {
  const original = console.error
  console.error = () => {}
  return () => { console.error = original }
}

/** 官方 Inner：记录收到的 props。 */
function OfficialInner(props) {
  return React.createElement('span', {
    'data-testid': 'official',
    'data-value': String(props.value),
  })
}

/** 插件 outer：渲染即抛错。 */
function PluginOuter() {
  throw new Error('plugin outer boom')
}

/** 插件 outer：成功渲染，便于断言成功路径。 */
function WorkingOuter(props) {
  return React.createElement('b', {
    'data-testid': 'plugin',
    'data-value': String(props.value),
  })
}

test('插件 outer 抛错时用原始 props 渲染官方 Inner（不注入边界自有 props）', () => {
  const boundary = withInnerFallback(OfficialInner, PluginOuter)
  const originalProps = { value: 42, node: 'tool-node', 'data-original': true }
  const restoreConsole = silenceErrors()
  try {
    const renderer = render(React.createElement(boundary, originalProps))
    const official = renderer.root.findByType(OfficialInner)
    assert.equal(official.props.value, 42, '官方 Inner 应收到原始 props')
    // 边界若把 inner/outer 自己透传下去，这里会多出键；官方渲染必须只见原始 props。
    assert.deepEqual(official.props, originalProps, '回退分支只能收到原始 props')
  } finally {
    restoreConsole()
  }
})

test('回退的官方 Inner 再次抛错时向父边界传播（不重试、不吞掉）', () => {
  /** 父级 / 官方 Slot 边界：只负责证明错误确实向上冒泡。 */
  class ParentBoundary extends React.Component {
    constructor(props) {
      super(props)
      this.state = { caught: false }
    }

    static getDerivedStateFromError() {
      return { caught: true }
    }

    render() {
      return this.state.caught
        ? React.createElement('i', { 'data-testid': 'parent-fallback' })
        : this.props.children
    }
  }

  const BrokenInner = () => {
    throw new Error('official inner boom')
  }
  const boundary = withInnerFallback(BrokenInner, PluginOuter)
  const restoreConsole = silenceErrors()
  try {
    const renderer = render(React.createElement(
      ParentBoundary,
      null,
      React.createElement(boundary, { value: 1 }),
    ))
    assert.equal(
      renderer.root.findAllByProps({ 'data-testid': 'parent-fallback' }).length,
      1,
      '第二次失败必须交给父边界，而不是被本边界再次接住',
    )
  } finally {
    restoreConsole()
  }
})

test('成功路径完全渲染插件 outer，不渲染官方 Inner', () => {
  const boundary = withInnerFallback(OfficialInner, WorkingOuter)
  const renderer = render(React.createElement(boundary, { value: 7 }))
  assert.equal(renderer.root.findAllByProps({ 'data-testid': 'plugin' }).length, 1)
  assert.equal(renderer.root.findAllByProps({ 'data-testid': 'official' }).length, 0)
})

test('两个边界各自独立：一个回退不影响另一个，成功的外层收到 value=7', () => {
  const failingBoundary = withInnerFallback(OfficialInner, PluginOuter)
  const workingBoundary = withInnerFallback(OfficialInner, WorkingOuter)
  const restoreConsole = silenceErrors()
  try {
    const failing = render(React.createElement(failingBoundary, { value: 7 }))
    const working = render(React.createElement(workingBoundary, { value: 7 }))

    // 失败的那个已回退到官方 Inner。
    assert.equal(failing.root.findAllByProps({ 'data-testid': 'official' }).length, 1)
    assert.equal(failing.root.findAllByProps({ 'data-testid': 'plugin' }).length, 0)

    // 另一个边界的状态不受影响：仍渲染插件 outer，并把 value=7 原样传给它。
    assert.equal(working.root.findAllByProps({ 'data-testid': 'official' }).length, 0,
      '一个边界的回退不得影响另一个边界')
    const plugin = working.root.findByType(WorkingOuter)
    assert.equal(plugin.props.value, 7, '成功的外层必须收到原始 props（value=7）')
  } finally {
    restoreConsole()
  }
})

test('回退是 latch 的：失败后 props 变化不再重试插件 outer', () => {
  let attempts = 0
  // 只在 value=1 时抛错；若回退后仍重试 outer，value=2 会渲染出插件节点。
  function FlakyOuter(props) {
    if (props.value === 1) {
      attempts += 1
      throw new Error('plugin outer boom')
    }
    return React.createElement('b', { 'data-testid': 'plugin' })
  }

  const boundary = withInnerFallback(OfficialInner, FlakyOuter)
  const restoreConsole = silenceErrors()
  try {
    const renderer = render(React.createElement(boundary, { value: 1 }))
    // React 开发版可能为错误信息额外调用一次失败组件，这里只比较 update 前后。
    const attemptsBeforeUpdate = attempts
    TestRenderer.act(() => {
      renderer.update(React.createElement(boundary, { value: 2 }))
    })
    const official = renderer.root.findByType(OfficialInner)
    assert.equal(attempts, attemptsBeforeUpdate, '回退后不得再次尝试插件 outer（否则会形成重试循环）')
    assert.equal(official.props.value, 2, '回退分支仍应收到最新原始 props')
    assert.equal(renderer.root.findAllByProps({ 'data-testid': 'plugin' }).length, 0)
  } finally {
    restoreConsole()
  }
})

test('wrapEntry 注册的是回退边界，成功时渲染插件 outer，还原回到官方 Inner', () => {
  const target = entry('tool-call', OfficialInner)
  const restoreConsole = silenceErrors()
  let restore
  try {
    restore = wrapEntry(
      [target],
      { slot: 'conversation.chat.node', key: 'tool-call' },
      () => WorkingOuter,
      '[test]',
    )
  } finally {
    restoreConsole()
  }
  assert.notEqual(restore, NOOP, '应完成包裹')
  assert.notEqual(target.component, WorkingOuter, 'entry 上必须是回退边界，而不是裸 outer')

  const renderer = render(React.createElement(target.component, { value: 3 }))
  assert.equal(renderer.root.findAllByProps({ 'data-testid': 'plugin' }).length, 1)

  restore()
  assert.equal(target.component, OfficialInner, '还原后应恢复官方组件')
})

test('wrapEntry 的插件 outer 抛错时，entry 渲染官方 Inner', () => {
  const target = entry(undefined, OfficialInner)
  const restoreConsole = silenceErrors()
  let restore
  let renderer
  try {
    restore = wrapEntry(
      [target],
      { slot: 'conversation.chat.flow' },
      () => PluginOuter,
      '[test]',
    )
    renderer = render(React.createElement(target.component, { value: 5 }))
  } finally {
    restoreConsole()
  }
  const official = renderer.root.findByType(OfficialInner)
  assert.equal(official.props.value, 5)
  restore()
  assert.equal(target.component, OfficialInner)
})

test('接管既有回退边界：不二次包裹，最后一个 owner 离开才还原', () => {
  const target = entry(undefined, OfficialInner)
  const first = wrapEntry(
    [target],
    { slot: 'conversation.chat.flow' },
    () => PluginOuter,
    '[test]',
  )
  const boundary = target.component
  const second = wrapEntry(
    [target],
    { slot: 'conversation.chat.flow' },
    () => component('Outer2'),
    '[test]',
  )
  assert.notEqual(second, NOOP, '新实例应接管既有回退边界')
  assert.equal(target.component, boundary, '接管不应再叠加一层边界')

  first()
  assert.equal(target.component, boundary, '旧实例的异步销毁不得撤掉接管后的边界')

  second()
  assert.equal(target.component, OfficialInner, '最后一个 owner 离开后应恢复官方组件')
})
