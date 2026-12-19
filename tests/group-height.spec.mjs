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
 * 「自定义高度应用范围」是三档：`off`（默认）/ `auto-expand` / `all`。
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
import {
  MAX_GROUP_HEIGHT_PERCENT,
  isValidGroupHeightPercent,
} from '../src/shared/group-height-validation.ts'
import { Config as HostConfig } from '../src/index.ts'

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
  assert.equal(DEFAULT_GROUP_HEIGHT_MODE, 'off')
  assert.ok(GROUP_HEIGHT_MODES.includes(DEFAULT_GROUP_HEIGHT_MODE),
    '默认值必须是三档之一（off = 新配置不启用自定义高度）')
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

// ── 共享判据：非负、有限、派生乘法有限 ─────────────────────────────────
//
// 高度百分比会同时参与两次派生乘法（`percent * 4` 与 `percent * 0.5`）。
// 只要其中一个溢出成 Infinity，生成的 `min(Infinitypx, …)` 就是**无效声明**，
// 浏览器静默忽略整条规则 —— 表现为「设了值却没反应」。
//
// 上界因此必须是「派生乘法仍有限」的精确边界，而不是任意产品上界
// （1000 / 10000 都是编造的，设计明确禁止）。

test('MAX_GROUP_HEIGHT_PERCENT 是派生乘法仍有限的精确上界', () => {
  assert.equal(MAX_GROUP_HEIGHT_PERCENT, Number.MAX_VALUE / 4)
  assert.equal(MAX_GROUP_HEIGHT_PERCENT * 4, Number.MAX_VALUE,
    '上界乘以 4 必须恰好等于 MAX_VALUE（再多一点就会溢出）')
  assert.equal(Number.isFinite(MAX_GROUP_HEIGHT_PERCENT * 4), true)
  assert.equal(Number.isFinite((MAX_GROUP_HEIGHT_PERCENT * 2) * 4), false,
    '两倍上界再乘 4 必须溢出，否则这个上界不是「派生乘法有限」的边界')
})

test('isValidGroupHeightPercent：NaN / ±Infinity / 溢出 / 负数 / null 全部非法', () => {
  // 这一组是「写进 CSS 会得到 NaNpx / Infinitypx」的全部输入。
  // `null` 与字符串不属于数值契约，同样必须被拒。
  for (const value of [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    1e308,
    Number.MAX_VALUE,
    Number.MAX_VALUE / 2,
    -1,
    -Number.MIN_VALUE,
    null,
    undefined,
    '100',
  ]) {
    assert.equal(isValidGroupHeightPercent(value), false, `${String(value)} 必须被判为非法`)
  }
})

test('isValidGroupHeightPercent：0、小数与上界本身合法', () => {
  // 2.5 是合法 CSS（min(10px, 1.25vh)）；不设任意产品上界。
  for (const value of [0, 0.5, 2.5, 100, MAX_GROUP_HEIGHT_PERCENT]) {
    assert.equal(isValidGroupHeightPercent(value), true, `${value} 必须被判为合法`)
  }
})

test('groupHeight 对非法百分比不写内联样式（绝不生成 NaNpx / Infinitypx）', () => {
  for (const percent of [
    Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY,
    1e308, Number.MAX_VALUE, -1,
  ]) {
    assert.equal(groupHeight({ ...base, percent }), null,
      `${String(percent)} 必须回落到官方 CSS，而不是写一条被浏览器忽略的声明`)
  }
})

test('groupHeight 在合法上界生成的 CSS 数值仍有限', () => {
  const style = groupHeight({ ...base, percent: MAX_GROUP_HEIGHT_PERCENT })
  assert.ok(style !== null, '上界本身合法，必须生成样式')
  assert.doesNotMatch(style.maxHeight, /NaN|Infinity/,
    '生成的 max-height 里不得出现 NaN / Infinity')
  const numbers = [...style.maxHeight.matchAll(/([-+\d.e]+)(?:px|vh)/g)]
    .map(match => Number(match[1]))
  assert.equal(numbers.length, 2, `必须解析出两个派生数值：${style.maxHeight}`)
  for (const number of numbers) {
    assert.equal(Number.isFinite(number), true, `${number} 必须是有限数`)
  }
})

// ── Host schema：存量值必须能解析（激活可用性优先）──────────────────────
//
// Task 10 一度让这个字段用 `z.transform` + `z.ValidationError` 拒绝
// NaN / ±Infinity / 1e308 / 负数。**那是一次回归**：schema 在激活期解析用户
// **已经存着**的设置文档，旧版本本来就把 NaN / +Infinity / 1e308 写了进去。
// 解析抛错 → Host 半边激活失败 → `apply` 不运行 → `configForms` 接管不上 →
// 设置页空着，用户连改成 100 的入口都没有。
//
// 现在的分工（见 `tests/host-lifecycle.spec.mjs` 的运行时证明）：
//  1. Host schema 宽容解析，只做类型与默认值；
//  2. `setAutoExpandSetting` 在**乐观投影之前**拒绝新的非法高度值；
//  3. `groupHeight()` 用同一份判据兜底，存量非法值不生成任何内联样式。

/**
 * 剥掉注释，只留可执行代码。
 *
 * 「有没有用 refine」必须看代码：注释里解释「为什么不用 refine」是正常的，
 * 但不能反过来让注释豁免一次真实调用。
 * @param source - 源码文本。
 * @returns 去掉块注释与行注释的文本。
 */
function withoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

/**
 * 读取 Host schema 解析后的某个字段值。
 *
 * 所有设置字段都是 `volatile()`：解析结果不是裸值，而是带 `get()` 的稳定
 * 引用包装（`Volatile<number>`）。断言必须走 `.get()`，否则比较的是包装对象。
 * @param input - 传给 `HostConfig` 的原始设置文档。
 * @param field - 字段名。
 * @returns 解析后的裸值。
 */
function hostValue(input, field) {
  return HostConfig(input)[field].get()
}

test('Host schema 宽容解析存量非有限值：不抛错且原样保留', () => {
  // 这些值是**已经存在**于用户设置文档里的：拒绝它们等于拒绝用户升级。
  for (const value of [
    Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY,
    1e308, Number.MAX_VALUE, Number.MAX_VALUE / 2, -1, -Number.MIN_VALUE,
  ]) {
    let parsed
    assert.doesNotThrow(
      () => { parsed = HostConfig({ [GROUP_HEIGHT_PERCENT_FIELD]: value }) },
      `${String(value)} 必须能解析：schema 抛错会让 Loader 在 apply 之前失败`,
    )
    const roundTripped = parsed[GROUP_HEIGHT_PERCENT_FIELD].get()
    assert.ok(Object.is(roundTripped, value),
      `存量值必须原样保留（实际 ${String(roundTripped)}），否则用户失去对账依据`)
  }
})

test('Host schema 的默认值不含 `.min(0)`：负值同样不得阻断激活', () => {
  // 旧 schema 的 `.min(0)` 会拒绝 -1 / -Infinity —— 那同样是一次激活期抛错。
  // 拒绝新非法写入的责任在 `setAutoExpandSetting`，不在激活期 schema。
  const host = withoutComments(read('src/index.ts'))
  assert.match(host,
    /\[GROUP_HEIGHT_PERCENT_FIELD\]:\s*z\.number\(\)\s*\.default\(DEFAULT_GROUP_HEIGHT_PERCENT\)\s*\.volatile\(\)/,
    'Host 高度字段必须是宽容的 z.number().default(100).volatile()')
  assert.doesNotMatch(host, /z\.transform\(/,
    'Host schema 不得在激活期校验：存量值会让 Loader 在 apply 之前失败')
  assert.doesNotMatch(host, /\.min\(\s*0\s*\)/,
    '不得恢复 .min(0)：-1 / -Infinity 同样是存量文档可能留下的值，会阻断激活')
})

test('Host schema 接受 0 / 小数 / 上界，null 与缺省回落到 100', () => {
  for (const value of [0, 2.5, MAX_GROUP_HEIGHT_PERCENT]) {
    assert.equal(
      hostValue({ [GROUP_HEIGHT_PERCENT_FIELD]: value }, GROUP_HEIGHT_PERCENT_FIELD),
      value,
      `${value} 是合法输入`,
    )
  }
  for (const value of [null, undefined]) {
    assert.equal(
      hostValue({ [GROUP_HEIGHT_PERCENT_FIELD]: value }, GROUP_HEIGHT_PERCENT_FIELD),
      DEFAULT_GROUP_HEIGHT_PERCENT,
      `${String(value)} 必须回落到默认值 100`,
    )
  }
  assert.equal(
    hostValue({}, GROUP_HEIGHT_PERCENT_FIELD), DEFAULT_GROUP_HEIGHT_PERCENT,
  )
})

test('Host schema 的百分比默认值等于客户端默认值 100', () => {
  assert.equal(hostValue({}, GROUP_HEIGHT_PERCENT_FIELD), 100)
  assert.equal(DEFAULT_GROUP_HEIGHT_PERCENT, 100)
})

// ── 文案 ────────────────────────────────────────────────────────────────

test('高度文案键在中英两套里都存在且非空', async () => {
  const { zh, en } = await import('../src/client/locales.ts')
  const keys = [
    'heightUnlimitedTitle', 'heightUnlimitedDesc',
    'heightPercentTitle', 'heightPercentDesc',
    'heightPercentTooSmall', 'heightPercentNotNumber', 'heightPercentNegative',
    'heightPercentTooLarge', 'heightOverridden', 'heightReset',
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
  // 「过大」与「不是数字」「负数」必须分开说：1e308 是数字，说「请填数字」是错的。
  assert.notEqual(zh.heightPercentTooLarge, zh.heightPercentNotNumber)
  assert.notEqual(en.heightPercentTooLarge, en.heightPercentNotNumber)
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

// ── 非法输入判据（与 UI 层的 NumberRow 共用同一份）─────────────────────

/**
 * 复现 `NumberRow` 的**合法性**判定。
 *
 * 合法性不再是这里另写一份 `!Number.isFinite(num) || num < 0` 的副本，
 * 而是直接消费 `isValidGroupHeightPercent` —— 生产代码与测试消费同一个谓词，
 * 上界（派生乘法溢出）只可能在一处修改。
 *
 * 「为什么非法」由 `NumberRow` 自己分三类（不是数字 / 负数 / 过大）以便给出
 * 不同文案；那一步不参与合法性判定。
 *
 * 单测放在这里而不是渲染测试里：`settings-card.tsx` 依赖 React 与 slot 运行时，
 * Node 里加载不了；而这条判据本身就是纯数学，可以直接复述。
 * @param {string} draft - 输入框里的原始文本。
 * @returns {{invalid: boolean, value: number|null}} 判定结果。
 */
function classify(draft) {
  const trimmed = draft.trim()
  if (trimmed === '') return { invalid: false, value: null }
  const num = Number(trimmed)
  const invalid = !isValidGroupHeightPercent(num)
  return { invalid, value: invalid ? null : num }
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

test('NaN 与 ±Infinity 都非法', () => {
  assert.equal(classify('NaN').invalid, true)
  assert.equal(classify('Infinity').invalid, true)
  assert.equal(classify('-Infinity').invalid, true)
})

test('派生乘法会溢出的草稿非法（1e308 / MAX_VALUE）', () => {
  // 1e308 是**有限数**，旧判据会放行，然后生成 `min(Infinitypx, …)`：
  // 浏览器忽略整条声明，用户看到「输入没反应」。上界必须与派生乘法一致。
  assert.equal(classify('1e308').invalid, true)
  assert.equal(classify(String(Number.MAX_VALUE)).invalid, true)
  assert.equal(classify(String(MAX_GROUP_HEIGHT_PERCENT)).invalid, false,
    '上界本身必须合法')
})

test('草稿判据与共享谓词逐字一致', () => {
  for (const draft of ['0', '2.5', '100', '1e308', '-1', 'abc', 'Infinity', '']) {
    const trimmed = draft.trim()
    const expected = trimmed !== '' && !isValidGroupHeightPercent(Number(trimmed))
    assert.equal(classify(draft).invalid, expected, `草稿 "${draft}" 的判定必须与共享谓词一致`)
  }
})

test('负数比"不是数字"优先报错（文案要分开）', () => {
  // -5 是有限数但为负；abc 不是数字；1e308 是有限数但过大。三者 invalid 文案不同。
  const neg = classify('-5')
  const notNum = classify('abc')
  const tooLarge = classify('1e308')
  assert.equal(neg.invalid && notNum.invalid && tooLarge.invalid, true)
  assert.equal(neg.value, null)
  assert.equal(notNum.value, null)
  assert.equal(tooLarge.value, null)
})

// ── 共享判据的接线 ────────────────────────────────────────────────────
//
// 判据本身是纯函数，但「三处是否真的消费它」只能靠源码断言守住：
// 任何一处退回自己那份 `Number.isFinite` 副本，上界修复就会被静默绕过。
//
// 注意 Host schema **故意不消费**它：激活期校验会让存量非法值阻断
// `apply`（见上面的 Host schema 小节）。写入边界由 `setAutoExpandSetting`
// 守住，运行时证明在 `tests/host-lifecycle.spec.mjs`。

test('Host schema 宽容、写入边界与渲染层消费共享判据', () => {
  const shared = read('src/shared/group-height-validation.ts')
  assert.match(shared, /export const MAX_GROUP_HEIGHT_PERCENT = Number\.MAX_VALUE \/ 4/)
  assert.match(shared, /export function isValidGroupHeightPercent\(value: number\): boolean/)

  // Host schema：只做类型与默认值，绝不在激活期抛错。
  const host = withoutComments(read('src/index.ts'))
  assert.doesNotMatch(host, /z\.transform\(/,
    'Host schema 不得在激活期校验（存量值会让 apply 根本不运行）')
  assert.doesNotMatch(host, /\.refine\(/, 'schemastery 没有 refine，用了会直接 TypeError')

  // 写入边界：新非法高度值必须在乐观投影之前被拒。
  const settings = withoutComments(read('src/client/settings.ts'))
  assert.match(settings,
    /import \{ isValidGroupHeightPercent \} from '\.\.\/shared\/group-height-validation\.ts'/,
    '写入边界必须消费共享判据，而不是再写一份有限值判断')
  assert.match(settings, /return isValidGroupHeightPercent\(value as number\)/,
    '写入边界必须用共享判据判定高度值')
  assert.match(settings, /if \(!isWritableSettingValue\(field, value\)\) return false/,
    '拒绝必须直接 return false（早于 writeOptimistic 的乐观投影）')

  // 纯函数：非法百分比返回 null，不生成内联样式。
  const pure = withoutComments(read('src/client/group-height.ts'))
  assert.match(pure,
    /import \{ isValidGroupHeightPercent \} from '\.\.\/shared\/group-height-validation\.ts'/)
  assert.match(pure, /if \(!isValidGroupHeightPercent\(input\.percent\)\) return null/)

  // 草稿：合法性判定复用共享谓词，而不是再写一份有限/非负判断。
  const card = withoutComments(read('src/client/settings-card.tsx'))
  assert.match(card,
    /import \{[^}]*isValidGroupHeightPercent[^}]*\} from '\.\.\/shared\/group-height-validation\.ts'/)
  assert.match(card, /return !isValidGroupHeightPercent\(Number\(trimmed\)\)/)
})

// ── 组关闭首帧：AutoGroupSeat 接线 ─────────────────────────────────────
//
// 纯状态序列在 `tests/closing-height.spec.mjs`。这里只守「接线」——
// 一旦有人把 height 改回每帧重算、加过渡事件/定时器，或改动官方的
// `shownCap`/`closingCap` 公式，下面的断言就必须失败。

test('AutoGroupSeat 用渲染期派生 state 保存关闭高度', () => {
  const source = read('src/client/flow/AutoGroupSeat.tsx')
  assert.match(source, /import \{ resolveClosingHeight \} from '\.\/closing-height\.ts'/,
    '必须消费纯函数 resolveClosingHeight')
  assert.match(source, /const \[closingHeight, setClosingHeight\] = useState<GroupHeightStyle \| null>\(/)
  assert.match(source, /const heightStyle = resolveClosingHeight\(closingHeight, shownCap, height\)/,
    'previous 必须是 closingHeight，current 必须按当前设置算出的 height')
  assert.match(source,
    /if \(shownCap !== undefined && !sameGroupHeightStyle\(closingHeight, heightStyle\)\) setClosingHeight\(heightStyle\)/,
    '只在 shownCap 有定义时记录；undefined（关闭）原样沿用')
  // 状态记录是渲染期派生，不得挪进 effect（否则关闭首帧已经跳变）。
  assert.doesNotMatch(source, /use(?:Layout)?Effect\([^)]*closingHeight/,
    'closingHeight 必须是渲染期派生 state，不能依赖 effect 时序')
  // body 必须消费解析后的样式。
  assert.match(source, /style=\{heightStyle \?\? undefined\}/)
})

test('关闭高度不引入过渡事件或定时器（reduced-motion 同路径）', () => {
  // 注释里会提到这些名字（解释「为什么不用」），断言前先剥掉注释，
  // 只检查可执行代码。
  const helperCode = read('src/client/flow/closing-height.ts')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
  assert.doesNotMatch(helperCode, /transitionend|animationend|setTimeout|setInterval|requestAnimationFrame/i,
    '关闭高度不得依赖动画结束信号或定时器')

  const source = read('src/client/flow/AutoGroupSeat.tsx')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
  assert.doesNotMatch(source, /transitionend|animationend/i,
    'AutoGroupSeat 不得监听过渡结束事件')
})

test('官方 shownCap / capped 公式逐字保留', () => {
  const source = read('src/client/flow/AutoGroupSeat.tsx')
  assert.match(source, /const shownCap = !grouped \? false : open \? true : undefined/)
  assert.match(source, /const \[closingCap, setClosingCap\] = useState\(shownCap \?\? true\)/)
  assert.match(source, /const capped = grouped && \(!deferCompletedTurns \|\| \(shownCap \?\? closingCap\)\)/)
})
