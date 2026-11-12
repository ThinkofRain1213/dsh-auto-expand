/**
 * 客户端 smoke 的「真实路径」回归测试。
 *
 * 背景：旧 `scripts/smoke-client.mjs` 有三处假绿：
 *  1. `slots.entries()` 恒为空数组 —— 三个包裹目标**从未被真正包裹**，
 *     生命周期（重建、接管、恢复）一条都没走到；
 *  2. `form` 是无状态桩（`set` 恒 resolve，快照永不变化）—— 订阅与对账
 *     全部空转；
 *  3. 平台模块用**万能 Proxy** 兜底 —— 产物从平台拿了什么导出无人校验，
 *     少一个导出、多一份内联实现都能「通过」。
 *
 * 本文件钉住修复后的契约：shim 显式声明平台导出（未知导出失败），fake ctx
 * 构造真实 entry，form 有状态并真正驱动快照，smoke 能识别「没包裹」「没恢复」
 * 「平台被内联」这类假实现。
 *
 * 真实产物的 smoke 结果（`pnpm smoke`）在脚本主入口单独运行；本文件用
 * 受控 bundle 做变异测试，证明 smoke **不是**空转。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  PLATFORM_MODULES,
  createPlatformStubs,
  createRequireShim,
  createStatefulForm,
  isMain,
  loadClientBundle,
  makeFakeCtx,
  runSmoke,
} from '../scripts/smoke-client.mjs'

/** 三个包裹目标（与生产一致）。 */
const FLOW_SLOT = 'conversation.chat.flow'
const NODE_SLOT = 'conversation.chat.node'

/**
 * 造一份「格式正确」的受控 bundle 源码。
 *
 * 默认 require 全部四个平台模块，确保平台外部化断言不会掩盖行为断言。
 * @param {string} body - factory 体内的实现。
 * @param {{ requireLine?: string, injectLine?: string }} [options] - 覆盖 require/inject。
 * @returns {string} 可交给 `loadClientBundle` 的源码。
 */
function bundleSource(body, options = {}) {
  const requireLine = options.requireLine ?? PLATFORM_MODULES
    .map(id => `    require(${JSON.stringify(id)});`)
    .join('\n')
  const injectLine = options.injectLine ?? "    exports.inject = ['slots'];"
  return `window.__ModuleLoader__.load({
  id: 'dsh-auto-expand',
  factory: (require) => {
    var module = { exports: {} }; var exports = module.exports;
${requireLine}
${body}
${injectLine}
    return module.exports;
  },
});`
}

/**
 * 一份「结构正确」的包裹实现（只依赖公开的 slots 形状）。
 * @param {string} extra - 额外语句（用于注入故意缺陷）。
 * @returns {string} factory 体。
 */
function wrappingApply(extra = '') {
  return `    exports.apply = (ctx) => {
      ctx.effect(() => {
        const restores = [];
        for (const [slot, key] of [[${JSON.stringify(FLOW_SLOT)}, undefined], [${JSON.stringify(NODE_SLOT)}, 'assistant-step'], [${JSON.stringify(NODE_SLOT)}, 'tool-call']]) {
          for (const entry of ctx.slots.entries(slot)) {
            if (key !== undefined && entry.options.key !== key) continue;
            const inner = entry.component;
            entry.component = function wrapped() { return inner(); };
            restores.push(() => { entry.component = inner; });
          }
        }
        return () => { for (const restore of restores) restore(); };
      }, 'wrap');
      ctx.on('slots/changed', () => {});
${extra}
    };`
}

test('isMain 在 import.meta.main 缺失时回退 argv（Node 22.19 / 24.0）', () => {
  const self = fileURLToPath(new URL('../scripts/smoke-client.mjs', import.meta.url))
  assert.equal(isMain({}, ['node', self]), true)
  assert.equal(isMain({}, ['node', '/other/script.mjs']), false)
  assert.equal(isMain({}, []), false)
  assert.equal(isMain({ main: true }, ['node', '/other/script.mjs']), true)
  assert.equal(isMain({ main: false }, ['node', self]), false)
})

test('未声明的平台模块 require 必须失败', () => {
  const platform = createPlatformStubs()
  const require = createRequireShim(platform)
  assert.throws(() => require('react-dom'), /未预期的 require/)
  assert.throws(() => require('@deepseek-ai/dsh-client-ui-slots'), /未预期的 require/)
})

test('未知平台导出必须失败，不得用万能 Proxy 静默兜底', () => {
  const platform = createPlatformStubs()
  const require = createRequireShim(platform)

  const react = require('react')
  assert.equal(typeof react.useState, 'function', '已声明导出应可访问')
  assert.throws(() => react.createPortal, /未声明导出/,
    '未知 React 导出必须显式失败（旧实现的万能 Proxy 会返回桩组件）')

  const primitives = require('@deepseek-ai/dsh-client-ui-primitives')
  assert.equal(typeof primitives.Switch, 'function')
  assert.throws(() => primitives.NotARealPrimitive, /未声明导出/)

  const store = require('@deepseek-ai/dsh-client-store')
  assert.equal(typeof store.createSnapshotStore, 'function')
  assert.throws(() => store.defineStore, /未声明导出/)
})

test('fake ctx 构造真实 entry（不再是空数组）', () => {
  const fake = makeFakeCtx()
  const flow = fake.ctx.slots.entries(FLOW_SLOT)
  const node = fake.ctx.slots.entries(NODE_SLOT)
  assert.equal(flow.length, 1, 'flow 必须有一条真实 entry')
  assert.equal(node.length, 2, 'node 必须同时有 assistant-step 与 tool-call')
  assert.equal(node[0].options.key, 'assistant-step')
  assert.equal(node[1].options.key, 'tool-call')
  for (const entry of [flow[0], ...node]) {
    assert.equal(typeof entry.component, 'function', '官方组件必须可包裹')
  }
})

test('stateful form：subscribe/set 驱动快照，cleanup 后不再通知', async () => {
  const form = createStatefulForm({ groupAutoExpand: true, toolAutoExpand: true })
  const snapshots = []
  const unsubscribe = form.subscribe(() => snapshots.push(form.getSnapshot().value))
  assert.equal(form.listenerCount, 1)

  // 串行 queue：两次写入按调用顺序落地。
  const first = form.set('groupAutoExpand', false)
  const second = form.set('toolAutoExpand', false)
  assert.deepEqual(await Promise.all([first, second]), [true, true])
  assert.deepEqual(snapshots, [
    { groupAutoExpand: false, toolAutoExpand: true },
    { groupAutoExpand: false, toolAutoExpand: false },
  ], '每次被接受的写入都必须通知一次')
  assert.deepEqual(form.writes.map(write => [write.field, write.value]), [
    ['groupAutoExpand', false],
    ['toolAutoExpand', false],
  ])

  unsubscribe()
  assert.equal(form.listenerCount, 0)
  await form.set('groupAutoExpand', true)
  assert.equal(snapshots.length, 2, '取消订阅后不得再通知')
})

test('stateful form：传输失败 reject 且不改变权威快照', async () => {
  const form = createStatefulForm({ groupAutoExpand: true })
  form.failNext(new Error('transport down'))
  await assert.rejects(form.set('groupAutoExpand', false), /transport down/)
  assert.deepEqual(form.getSnapshot().value, { groupAutoExpand: true },
    '传输失败时 Host 快照不变（官方 ConfigForm 不做 recovery）')
  assert.equal(form.listenerCount, 0)
})

test('smoke 能识别「slots 从未包裹」的假实现（空 entries 假绿）', async () => {
  const result = await runSmoke({
    source: bundleSource('    exports.apply = () => {};'),
    log: () => {},
  })
  assert.ok(result.failures.some(failure => failure.includes('未被包裹')),
    `应报告从未包裹，实际失败项：${result.failures.join(' | ')}`)
})

test('smoke 能识别「销毁时不恢复」的假实现', async () => {
  const body = `    exports.apply = (ctx) => {
      const wrap = () => {
        for (const entry of ctx.slots.entries(${JSON.stringify(FLOW_SLOT)})) {
          if (entry.__smokeWrapped === true) continue;
          entry.__smokeWrapped = true;
          entry.component = function wrapped() {};
        }
      };
      ctx.effect(() => { wrap(); return () => {}; }, 'wrap');
      ctx.on('slots/changed', () => { wrap(); });
    };`
  const result = await runSmoke({ source: bundleSource(body), log: () => {} })
  assert.ok(result.failures.some(failure => failure.includes('恢复')),
    `应报告销毁后未恢复，实际失败项：${result.failures.join(' | ')}`)
})

test('smoke 能识别无状态 form / 未注册设置（服务接线空转）', async () => {
  const result = await runSmoke({ source: bundleSource(wrappingApply()), log: () => {} })
  assert.ok(result.failures.some(failure => failure.includes('form')),
    `应报告表单订阅缺失，实际失败项：${result.failures.join(' | ')}`)
})

test('smoke 能识别被内联的平台实现（第二份运行时）', async () => {
  const requireLine = PLATFORM_MODULES
    .filter(id => id !== 'react')
    .map(id => `    require(${JSON.stringify(id)});`)
    .join('\n')
  const body = `    const react = { useState: (value) => [value, () => {}] };
${wrappingApply()}`
  const result = await runSmoke({
    source: bundleSource(body, { requireLine }),
    log: () => {},
  })
  assert.ok(result.failures.some(failure => failure.includes('平台模块未 external')),
    `应报告平台模块被内联，实际失败项：${result.failures.join(' | ')}`)
})

test('smoke 遇到未知平台导出时显式失败（不崩溃、不静默）', async () => {
  const body = `    exports.apply = () => { require('react').createPortal; };`
  const result = await runSmoke({ source: bundleSource(body), log: () => {} })
  assert.ok(result.failures.some(failure => failure.includes('未声明导出')),
    `应报告未声明导出，实际失败项：${result.failures.join(' | ')}`)
})

test('真实提交产物通过 smoke（stale lib 也必须在结构上通过）', async () => {
  const result = await runSmoke({ log: () => {} })
  assert.deepEqual(result.failures, [], `真实产物不应有失败项：${result.failures.join(' | ')}`)
  assert.equal(result.facts.id, 'dsh-auto-expand')
  assert.deepEqual(result.facts.inject, ['slots'])
  assert.equal(result.facts.wrapped.flow, true)
  assert.equal(result.facts.wrapped.assistant, true)
  assert.equal(result.facts.wrapped.tool, true)
  assert.equal(result.facts.rebuilt, true)
  assert.equal(result.facts.restored, true)
  assert.equal(result.facts.formSubscribers, 1)
  assert.equal(result.facts.localeRegistrations, 1)
  // 边界是当前源码才有的实现；stale lib 上应为 absent 而不是伪造通过。
  assert.ok(['verified', 'absent'].includes(result.facts.boundary),
    `boundary 事实取值不合法：${result.facts.boundary}`)
})

test('loadClientBundle 拒绝非 loader 格式的产物', () => {
  assert.equal(loadClientBundle('const x = 1;'), undefined)
  const loaded = loadClientBundle(bundleSource('    exports.apply = () => {};'))
  assert.equal(loaded.id, 'dsh-auto-expand')
  assert.equal(typeof loaded.factory, 'function')
})
