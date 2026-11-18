/**
 * 操作组自定义高度的判据测试。
 *
 * `group-height.ts` 是纯模块（零依赖），因此**直接 import 测试**；而
 * `settings.ts` 依赖 `@deepseek-ai/dsh-client-store`（其传递依赖在 Node 里
 * 加载不了），全项目对它的验证一律走**源码断言**（见
 * `tests/contract-consistency.spec.mjs`）。
 *
 * ## 语义：应用范围三档 × 高度值两态
 *
 * 「自定义高度应用范围」是三档：`off` / `auto-expand`（默认）/ `all`。
 * 高度值只有「有上限 / 无上限」两态；「官方默认」不是第三态 —— 它是
 * `percent === 100` 的特例（`min(400px, 50vh)`，逐像素相同）。
 *
 * 这里用**命名空间导入**而不是具名导入：新增常量在实现前并不存在，具名导入
 * 会让整个测试文件在链接期就报错，RED 阶段看不出是哪条判据缺失；命名空间
 * 导入让每个用例各自失败。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as height from '../src/client/group-height.ts'

const {
  DEFAULT_GROUP_HEIGHT_MODE, DEFAULT_GROUP_HEIGHT_PERCENT,
  GROUP_HEIGHT_MODE_FIELD, GROUP_HEIGHT_MODES,
  GROUP_HEIGHT_PERCENT_FIELD, GROUP_HEIGHT_UNLIMITED_FIELD,
  groupHeight,
} = height

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = path => readFileSync(join(ROOT, path), 'utf8')

test('三档枚举、字段名与默认值固定', () => {
  assert.ok(Array.isArray(GROUP_HEIGHT_MODES), 'GROUP_HEIGHT_MODES 必须是数组')
  assert.deepEqual([...GROUP_HEIGHT_MODES], ['off', 'auto-expand', 'all'], '三档顺序固定')
  assert.equal(DEFAULT_GROUP_HEIGHT_MODE, 'auto-expand')
  assert.ok(GROUP_HEIGHT_MODES.includes(DEFAULT_GROUP_HEIGHT_MODE),
    '默认值必须是三档之一（auto-expand 等价旧的 history=false）')
  assert.equal(GROUP_HEIGHT_MODE_FIELD, 'groupHeightMode')
  assert.equal(GROUP_HEIGHT_UNLIMITED_FIELD, 'groupHeightUnlimited')
  assert.equal(GROUP_HEIGHT_PERCENT_FIELD, 'groupHeightPercent')
  assert.equal(DEFAULT_GROUP_HEIGHT_PERCENT, 100)
})

// ── groupHeight 纯函数 ──────────────────────────────────────────────────

/** 一份「除被测字段外都满足」的基线，每个用例只改自己关心的字段。 */
const base = {
  groupAutoExpand: true,
  capped: true,
  isCurrent: true,
  unlimited: false,
  mode: 'auto-expand',
  percent: 100,
}

test("'off'：总开关与组类型任意组合都不写自定义高度", () => {
  for (const groupAutoExpand of [true, false]) {
    for (const isCurrent of [true, false]) {
      for (const unlimited of [false, true]) {
        assert.equal(
          groupHeight({ ...base, mode: 'off', groupAutoExpand, isCurrent, unlimited, percent: 150 }),
          null,
          `off 必须完全关闭：groupAutoExpand=${groupAutoExpand} isCurrent=${isCurrent} unlimited=${unlimited}`,
        )
      }
    }
  }
})

test("'auto-expand'：当前组 + 总开关开启时按百分比生效", () => {
  assert.deepEqual(groupHeight({ ...base, mode: 'auto-expand', percent: 150 }),
    { maxHeight: 'min(600px, 75vh)' })
})

test("'auto-expand'：历史组（isCurrent=false）不应用", () => {
  assert.equal(groupHeight({ ...base, mode: 'auto-expand', isCurrent: false, percent: 150 }), null)
})

test("'auto-expand'：总开关关闭时当前组也不应用", () => {
  assert.equal(groupHeight({ ...base, mode: 'auto-expand', groupAutoExpand: false, percent: 150 }), null)
})

test("'auto-expand'：capped=false 不干预", () => {
  assert.equal(groupHeight({ ...base, mode: 'auto-expand', capped: false, percent: 150 }), null)
})

test("'auto-expand'：无上限时成对给 overflow-y", () => {
  assert.deepEqual(groupHeight({ ...base, mode: 'auto-expand', unlimited: true }),
    { maxHeight: 'none', overflowY: 'visible' })
})

test("'all'：总开关关闭时当前组仍应用", () => {
  assert.deepEqual(groupHeight({ ...base, mode: 'all', groupAutoExpand: false, percent: 150 }),
    { maxHeight: 'min(600px, 75vh)' })
})

test("'all'：总开关关闭时历史组仍应用", () => {
  assert.deepEqual(groupHeight({ ...base, mode: 'all', groupAutoExpand: false, isCurrent: false, percent: 150 }),
    { maxHeight: 'min(600px, 75vh)' })
})

test("'all'：总开关开启时当前组与历史组都应用", () => {
  for (const isCurrent of [true, false]) {
    assert.deepEqual(groupHeight({ ...base, mode: 'all', isCurrent, percent: 150 }),
      { maxHeight: 'min(600px, 75vh)' })
  }
})

test("'all'：capped=false 仍不干预（官方 detailed 平铺）", () => {
  assert.equal(groupHeight({ ...base, mode: 'all', capped: false, percent: 150 }), null)
})

test("'all'：总开关关闭的历史组也能无上限", () => {
  assert.deepEqual(
    groupHeight({ ...base, mode: 'all', groupAutoExpand: false, isCurrent: false, unlimited: true }),
    { maxHeight: 'none', overflowY: 'visible' },
  )
})

test('100% 是官方默认：三档下都不写内联，交给 CSS 的 min(400px, 50vh)', () => {
  assert.ok(Array.isArray(GROUP_HEIGHT_MODES), 'GROUP_HEIGHT_MODES 必须是数组')
  for (const mode of GROUP_HEIGHT_MODES) {
    for (const groupAutoExpand of [true, false]) {
      for (const isCurrent of [true, false]) {
        assert.equal(
          groupHeight({ ...base, mode, groupAutoExpand, isCurrent }),
          null,
          `100% 不干预：mode=${mode} groupAutoExpand=${groupAutoExpand} isCurrent=${isCurrent}`,
        )
      }
    }
  }
})

test('50% 等比缩放', () => {
  assert.deepEqual(groupHeight({ ...base, percent: 50 }), { maxHeight: 'min(200px, 25vh)' })
})

test('200% 可以超过官方上限', () => {
  assert.deepEqual(groupHeight({ ...base, percent: 200 }), { maxHeight: 'min(800px, 100vh)' })
})

test('小数百分比原样代入公式（不取整）', () => {
  assert.deepEqual(groupHeight({ ...base, mode: 'all', percent: 2.5 }),
    { maxHeight: 'min(10px, 1.25vh)' })
  assert.deepEqual(groupHeight({ ...base, mode: 'all', percent: 12.5 }),
    { maxHeight: 'min(50px, 6.25vh)' })
})

test('percent 为 0 是普通值，不是无上限', () => {
  assert.deepEqual(groupHeight({ ...base, percent: 0 }), { maxHeight: 'min(0px, 0vh)' })
})

test('判断顺序：off 优先于 capped/unlimited', () => {
  assert.equal(groupHeight({ ...base, mode: 'off', capped: false, unlimited: true, percent: 150 }), null)
})

test('判断顺序：capped 优先于 unlimited', () => {
  assert.equal(groupHeight({ ...base, mode: 'all', capped: false, unlimited: true }), null)
})

test('判断顺序：auto-expand 窗口优先于 unlimited', () => {
  assert.equal(groupHeight({ ...base, mode: 'auto-expand', groupAutoExpand: false, unlimited: true }), null)
  assert.equal(groupHeight({ ...base, mode: 'auto-expand', isCurrent: false, unlimited: true }), null)
})

test('判断顺序：无上限优先于 100%', () => {
  assert.deepEqual(groupHeight({ ...base, mode: 'all', unlimited: true, percent: 100 }),
    { maxHeight: 'none', overflowY: 'visible' })
})

test("'all'：percent=150 时 unlimited 仍独立返回无上限", () => {
  assert.deepEqual(groupHeight({ ...base, mode: 'all', unlimited: true, percent: 150 }),
    { maxHeight: 'none', overflowY: 'visible' })
})

// ── 设置源码契约 ────────────────────────────────────────────────────────

test('DEFAULT_SETTINGS 的高度默认值与设计一致', () => {
  const source = read('src/client/settings.ts')
  assert.match(source, /groupHeightUnlimited:\s*false/)
  assert.match(source, /groupHeightPercent:\s*DEFAULT_GROUP_HEIGHT_PERCENT/)
})

test('read() 的百分比回到普通 ?? 回落（不再有 null 语义）', () => {
  const source = read('src/client/settings.ts')
  assert.match(source, /groupHeightPercent:\s*value\?\.groupHeightPercent\s*\?\?/)
  // 旧的「null = 留空 = 不设上限」三分支必须已经消失
  assert.doesNotMatch(source, /groupHeightPercent\s*===\s*undefined/)
})

// ── 文案 ────────────────────────────────────────────────────────────────

test('高度文案键在中英两套里都存在且非空', async () => {
  const { zh, en } = await import('../src/client/locales.ts')
  const keys = [
    'heightUnlimitedTitle', 'heightUnlimitedDesc',
    'heightPercentTitle', 'heightPercentDesc',
    'heightPercentTooSmall', 'heightOverridden', 'heightReset',
    'heightModeTitle', 'heightModeDesc',
    'heightModeOff', 'heightModeAutoExpand', 'heightModeAll',
    'gatedByHeightUnlimited',
    'gatedByHeightModeOff', 'gatedByHeightModeAutoExpand',
  ]
  for (const key of keys) {
    assert.ok(typeof zh[key] === 'string' && zh[key].length > 0, `zh 缺 ${key}`)
    assert.ok(typeof en[key] === 'string' && en[key].length > 0, `en 缺 ${key}`)
  }
  assert.equal(zh.heightPercentTooSmall, '高度过小，内容几乎不可见')
})

test('settings.ts 与 group-height.ts 的高度字段名必须逐字相同', () => {
  // settings.ts 依赖 dsh-client-store，Node 里加载不了 —— 改用源码断言。
  const source = read('src/client/settings.ts')
  for (const [name, value] of [
    ['GROUP_HEIGHT_MODE_FIELD', GROUP_HEIGHT_MODE_FIELD],
    ['GROUP_HEIGHT_UNLIMITED_FIELD', GROUP_HEIGHT_UNLIMITED_FIELD],
    ['GROUP_HEIGHT_PERCENT_FIELD', GROUP_HEIGHT_PERCENT_FIELD],
  ]) {
    const pattern = new RegExp(`${name}\\s*=\\s*'([^']+)'`)
    const match = source.match(pattern)
    assert.ok(match, `settings.ts 必须显式声明 ${name} 字面量（不能只 re-export）`)
    assert.equal(match[1], value, `${name} 两处取值必须相同`)
  }
})

// ── 非法输入判据（与 UI 层的 NumberRow 保持一致）──────────────────────

/**
 * 复现 `NumberRow` 里的判据，确认它的行为与官方 `settingsNumberField` 一致、
 * 只多一条「非负」。
 *
 * 单测放在这里而不是渲染测试里：`settings-card.tsx` 依赖 React 与 slot 运行时，
 * Node 里加载不了；而这条判据本身就是纯数学，可以直接复述。
 * @param {string} draft - 输入框里的原始文本。
 * @returns {{invalid: boolean, value: number|null}} 判定结果。
 */
function classify(draft) {
  const trimmed = draft.trim()
  const num = trimmed === '' ? null : Number(trimmed)
  const notNumber = trimmed !== '' && !Number.isFinite(num)
  const negative = Number.isFinite(num) && num < 0
  return { invalid: notNumber || negative, value: notNumber || negative ? null : num }
}

test('空输入合法（视作恢复默认）', () => {
  assert.deepEqual(classify(''), { invalid: false, value: null })
  assert.deepEqual(classify('   '), { invalid: false, value: null })
})

test('普通整数与负数判据', () => {
  assert.deepEqual(classify('150'), { invalid: false, value: 150 })
  assert.deepEqual(classify('-5'), { invalid: true, value: null })
})

test('小数合法（本插件接受小数）', () => {
  assert.deepEqual(classify('2.5'), { invalid: false, value: 2.5 })
  assert.deepEqual(classify('0.5'), { invalid: false, value: 0.5 })
})

test('字母与混合输入非法（不过滤，原样判错）', () => {
  assert.equal(classify('abc').invalid, true)
  assert.equal(classify('15a').invalid, true)
  assert.equal(classify('1,000').invalid, true)
})

test('全角数字非法（照搬官方：Number() 不认全角）', () => {
  assert.equal(classify('１５０').invalid, true,
    '官方 parse 用 Number.isFinite，全角数字是 NaN —— 这是照搬官方的代价')
})

test('NaN 与 Infinity 都非法', () => {
  assert.equal(classify('NaN').invalid, true)
  assert.equal(classify('Infinity').invalid, true)
})

test('负数比"不是数字"优先报错（文案要分开）', () => {
  // -5 是有限数但为负；abc 不是数字。两者 invalid 文案不同。
  const neg = classify('-5')
  const notNum = classify('abc')
  assert.equal(neg.invalid && notNum.invalid, true)
  assert.equal(neg.value, null)
  assert.equal(notNum.value, null)
})
