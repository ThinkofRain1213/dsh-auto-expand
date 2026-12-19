/**
 * 回退边界的**构造**降级。
 *
 * 背景（审查发现）：`withInnerFallback` 内部有 `class … extends Component`。
 * React 降级/不可用时（例如 `Component` 为 `undefined`），这行会在**构造**阶段
 * 抛 `TypeError`。`wrapEntry` 只把 `make(inner)` 放进了 try/catch，边界构造
 * 却写在 try 之外，于是一个包裹点的失败会打穿整个插件激活（而不是降级为该
 * 包裹点不生效）。
 *
 * 本文件钉住契约：边界构造失败时 `wrapEntry` 必须返回 `NOOP`、不抛错、
 * 不改动 `entry.component`，并记录一次错误日志——与其余包裹失败一致。
 *
 * 为什么需要独立文件：模块 mock 必须在 `wrap.ts` 被加载**之前**注册，而
 * `wrap-error-boundary.spec.mjs` 已经静态导入了真实模块。这里用
 * `module.registerHooks` 的同步 `load` 钩子把边界模块替换成「构造即抛
 * TypeError」的版本，复现 React 降级时的真实失败形态。
 */
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

/** 被 mock 的边界模块 URL（与 `wrap.ts` 内部的 import 解析到同一文件）。 */
const BOUNDARY_URL = new URL('../src/client/wrap-error-boundary.tsx', import.meta.url).href

// 注意：后注册的 load 钩子**先**执行（已实测），因此这里可以覆盖
// `scripts/ts-transform.mjs` 对 `.tsx` 的转换。
registerHooks({
  load(url, context, nextLoad) {
    if (url !== BOUNDARY_URL) return nextLoad(url, context)
    return {
      format: 'module',
      shortCircuit: true,
      source: 'export function withInnerFallback() {\n'
        + "  throw new TypeError('Class extends value undefined is not a constructor or null')\n"
        + '}\n',
    }
  },
})

// 必须在注册 mock 之后动态导入：静态 import 会被提升到钩子注册之前。
const { NOOP, wrapEntry } = await import('../src/client/wrap.ts')

test('边界构造抛错时降级为 NOOP：不抛出、不改动 entry、记录一次错误', () => {
  const inner = function OfficialInner() {}
  const target = { component: inner, options: {} }

  const errors = []
  const originalError = console.error
  console.error = (...args) => { errors.push(args) }
  let restore
  try {
    assert.doesNotThrow(() => {
      restore = wrapEntry(
        [target],
        { slot: 'conversation.chat.flow' },
        () => function PluginOuter() {},
        '[test]',
      )
    }, '边界构造失败不得打穿插件激活')
  } finally {
    console.error = originalError
  }

  assert.equal(restore, NOOP, '构造失败必须降级为 NOOP')
  assert.equal(target.component, inner, '未完成包裹时不得改动 entry.component')
  assert.equal(errors.length, 1, '构造失败必须记录一次错误日志')
  assert.match(String(errors[0][0]), /回退边界/, '日志应指明是回退边界构造失败')
})
