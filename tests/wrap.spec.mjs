/**
 * 包裹逻辑单元测试。
 *
 * 直接测试 `wrap.ts` 的所有权逻辑（不做任何渲染断言）。注意 `wrap.ts` 会经
 * 回退边界（`wrap-error-boundary.tsx`）间接 import React（devDependency），
 * 因此「不依赖 React」只描述本文件自身的断言方式，不代表模块图里没有 React。
 * 覆盖 P1 的关键分支：
 *  - 正常包裹：component 被替换，且返回的 disposer 能还原
 *  - 幂等：同一 inner 不会被包裹两次；接管登记独立 owner
 *  - 任意顺序 dispose：只有最后一个 owner 离开才恢复官方组件
 *  - entry 不存在：返回 NOOP，不抛错
 *  - 组件不可包裹：返回 NOOP，不抛错
 *  - 赋值被拒/被静默丢弃（entry 冻结）：降级为 NOOP，不抛错
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NOOP, isWrappable, wrapEntry } from '../src/client/wrap.ts'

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

test('正常包裹：替换 component 并支持还原', () => {
  const inner = component('Inner')
  const target = entry('assistant-step', inner)
  const outer = component('Outer')
  let received
  const restore = wrapEntry([target], { slot: 'conversation.chat.node', key: 'assistant-step' },
    (value) => { received = value; return outer }, '[test]')
  assert.equal(received, inner, '包装器工厂应收到原组件')
  // 最终写入的是「官方 Inner 的一次性回退边界」，不是裸 outer（见
  // wrap-error-boundary.spec.mjs）；这里只断言官方组件确实被替换。
  assert.notEqual(target.component, inner, 'entry.component 应被替换')
  assert.notEqual(target.component, outer, 'entry.component 应是回退边界，而不是裸 outer')
  restore()
  assert.equal(target.component, inner, '还原后应恢复原组件')
})

test('幂等：不会叠加包裹，第二次调用接管所有权', () => {
  const inner = component('Inner')
  const target = entry(undefined, inner)
  const first = wrapEntry([target], { slot: 'conversation.chat.flow' },
    () => component('Outer1'), '[test]')
  const wrappedOnce = target.component
  // 第二次：target.component 已是 Outer1。不应再包一层，但必须接管所有权，
  // 否则旧实例稍后的异步销毁会把包裹撤掉（自动展开失效）。
  const second = wrapEntry([target], { slot: 'conversation.chat.flow' },
    () => component('Outer2'), '[test]')
  assert.notEqual(second, NOOP, '第二次应接管而非放弃')
  assert.equal(target.component, wrappedOnce, 'component 不应被二次包裹')

  // 旧实例的还原被所有权记录挡住。
  first()
  assert.equal(target.component, wrappedOnce, '旧实例不得撤掉已接管的包裹')

  // 接管者销毁时才恢复官方组件。
  second()
  assert.equal(target.component, inner, '最后一个所有者销毁后应恢复原组件')
})

test('逆序销毁：B 接管后先销毁，A 的包裹必须仍在（D099）', () => {
  const official = component('Official')
  const target = entry(undefined, official)

  const restoreA = wrapEntry([target], { slot: 'conversation.chat.flow' },
    () => component('OuterA'), '[test]')
  const wrapped = target.component
  assert.notEqual(wrapped, official)

  const restoreB = wrapEntry([target], { slot: 'conversation.chat.flow' },
    () => component('OuterB'), '[test]')
  assert.notEqual(restoreB, NOOP, 'B 应接管既有包裹')
  assert.equal(target.component, wrapped, '接管不应二次包裹')

  // B 先销毁：A 仍是活跃 owner，包裹不能被撤掉。
  restoreB()
  assert.equal(target.component, wrapped, 'B 销毁后 A 的包裹必须仍在（否则自动展开静默失效）')

  // A 最后销毁：这时才恢复官方组件。
  restoreA()
  assert.equal(target.component, official, '最后一个 owner 销毁后应恢复官方组件')
})

test('任意顺序销毁：只在最后一个 owner 离开时恢复官方组件', () => {
  const official = component('Official')
  const target = entry(undefined, official)
  const restores = ['OuterA', 'OuterB', 'OuterC'].map(name => wrapEntry(
    [target], { slot: 'conversation.chat.flow' }, () => component(name), '[test]'))
  const wrapped = target.component

  // 先销毁中间的 owner：component 不应变化。
  restores[1]()
  assert.equal(target.component, wrapped, '销毁中间 owner 不应改动 component')

  // 再销毁当前（最后登记的）owner：仍有一个活跃 owner，包裹必须保留。
  restores[2]()
  assert.equal(target.component, wrapped, '当前 owner 销毁后应回退到前一个活跃 owner')

  // 最后一个 owner 离开：恢复官方组件。
  restores[0]()
  assert.equal(target.component, official, '最后一个 owner 销毁后应恢复官方组件')
})

test('entry 不存在：返回 NOOP 且不抛错', () => {
  const restore = wrapEntry([], { slot: 'conversation.chat.node', key: 'assistant-step' },
    () => component('Outer'), '[test]')
  assert.equal(restore, NOOP)
})

test('key 不匹配：返回 NOOP', () => {
  const target = entry('user', component('User'))
  const restore = wrapEntry([target], { slot: 'conversation.chat.node', key: 'assistant-step' },
    () => component('Outer'), '[test]')
  assert.equal(restore, NOOP)
})

test('组件不可包裹：返回 NOOP 且不抛错', () => {
  const target = entry(undefined, 42)
  const restore = wrapEntry([target], { slot: 'conversation.chat.flow' },
    () => component('Outer'), '[test]')
  assert.equal(restore, NOOP)
  assert.equal(target.component, 42, 'component 不应被改动')
})

test('包装器抛错：降级为 NOOP，不抛出', () => {
  const inner = component('Inner')
  const target = entry(undefined, inner)
  const restore = wrapEntry([target], { slot: 'conversation.chat.flow' },
    () => { throw new Error('boom') }, '[test]')
  assert.equal(restore, NOOP)
  assert.equal(target.component, inner, 'component 不应被改动')
})

test('包装器返回非组件：降级为 NOOP', () => {
  const inner = component('Inner')
  const target = entry(undefined, inner)
  const restore = wrapEntry([target], { slot: 'conversation.chat.flow' },
    () => 123, '[test]')
  assert.equal(restore, NOOP)
  assert.equal(target.component, inner)
})

test('entry 冻结（严格赋值抛错）：降级为 NOOP，不抛出', () => {
  const inner = component('Inner')
  const target = Object.freeze({ component: inner, options: {} })
  const restore = wrapEntry([target], { slot: 'conversation.chat.flow' },
    () => component('Outer'), '[test]')
  assert.equal(restore, NOOP, '冻结 entry 应降级')
})

test('entry 冻结（classic 非严格赋值被静默丢弃）：读回失败即 NOOP', () => {
  const inner = component('Inner')
  // 模拟非严格模式：赋值既不抛错也不生效，只有读回才能发现。
  const target = new Proxy({ component: inner, options: {} }, {
    set: () => true,
  })
  const errors = []
  const originalError = console.error
  console.error = (...args) => { errors.push(args) }
  try {
    const restore = wrapEntry([target], { slot: 'conversation.chat.flow' },
      () => component('Outer'), '[test]')
    assert.equal(restore, NOOP, '写入未生效时必须返回 NOOP，不能登记为成功')
  } finally {
    console.error = originalError
  }
  assert.equal(target.component, inner, 'component 不应被改动')
  assert.equal(errors.length, 1, '静默失败也必须记录一次错误日志')
})

test('还原后 component 已变化时不覆盖他人修改', () => {
  const inner = component('Inner')
  const target = entry(undefined, inner)
  const restore = wrapEntry([target], { slot: 'conversation.chat.flow' },
    () => component('Outer'), '[test]')
  const thirdParty = component('ThirdParty')
  target.component = thirdParty
  restore()
  assert.equal(target.component, thirdParty, '不应覆盖第三方写入')
})

test('isWrappable：函数与 exotic component 为真，其余为假', () => {
  assert.equal(isWrappable(component('A')), true)
  assert.equal(isWrappable({ $$typeof: Symbol.for('react.memo') }), true, 'exotic component 应可包裹')
  assert.equal(isWrappable(42), false)
  assert.equal(isWrappable(null), false)
  assert.equal(isWrappable({}), false)
  assert.equal(isWrappable('str'), false)
})
