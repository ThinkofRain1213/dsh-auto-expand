/**
 * 设置卡片联动状态的测试。
 *
 * 覆盖的是"哪个开关该变灰"这条规则。它看起来简单，但错法都很隐蔽：
 *  - 该灰没灰 → 用户拨弄一个永远不生效的开关，以为插件坏了；
 *  - 灰了却把值改成 false → 用户重新打开大段，之前的选择被悄悄丢弃；
 *  - 连大段开关一起灰 → 两个都动不了，彻底锁死设置页。
 *
 * 第三条尤其要防：大段开关是这组设置里唯一能独立决策的一层。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { PROJECT_ROOT } from '../scripts/upstream-io.mjs'
import { deriveSettingsCardState } from '../src/client/settings-card-state.ts'

/**
 * 构造一组设置值。
 *
 * 前三个是位置参数（既有用例都这么用）；高度两项用可选的第四参数给出，
 * 测试夹具默认 `auto-expand` + 有上限，用于隔离门控测试；新配置的产品默认值是 off。
 * 三维收起用可选的第五参数给出，默认 `group + always`——与用户指定的默认组合一致。
 * @param {boolean} groupAutoExpand - 大段开关。
 * @param {boolean} reasoningAutoExpand - 思考行开关。
 * @param {boolean} toolAutoExpand - 工具行开关；默认与思考行同开。
 * @param {object} [height] - 高度两项；省略时为
 *   `{ unlimited: false, mode: 'auto-expand' }`。
 * @param {object} [groupCollapse] - 收起时机与条件；省略时为
 *   `{ timing: 'group', condition: 'always' }`。手动行策略无值可读——门控只
 *   取决于前两项，行内值由渲染层直接读设置。
 * @returns {object} 七个设置值（不含手动行策略）。
 */
function values(groupAutoExpand, reasoningAutoExpand, toolAutoExpand = true,
  height = { unlimited: false, mode: 'auto-expand' },
  groupCollapse = { timing: 'group', condition: 'always' }) {
  return {
    groupAutoExpand,
    groupCollapseTiming: groupCollapse.timing,
    groupCollapseCondition: groupCollapse.condition,
    reasoningAutoExpand,
    toolAutoExpand,
    groupHeightUnlimited: height.unlimited,
    groupHeightMode: height.mode,
  }
}

test('两个都开：两行都可操作，描述是常规文案', () => {
  const state = deriveSettingsCardState(values(true, true))
  assert.deepEqual(state.workGroup, { checked: true, locked: false, gatedText: false })
  assert.deepEqual(state.reasoning, { checked: true, locked: false, gatedText: false })
})

test('大段开、思考关：思考行仍可操作（不是被锁，只是关着）', () => {
  const state = deriveSettingsCardState(values(true, false))
  assert.equal(state.reasoning.checked, false)
  assert.equal(state.reasoning.locked, false, '"关着"与"被锁"是两件事')
  assert.equal(state.reasoning.gatedText, false)
})

test('大段关：思考行被锁且换文案', () => {
  const state = deriveSettingsCardState(values(false, true))
  assert.equal(state.reasoning.locked, true)
  assert.equal(state.reasoning.gatedText, true, '锁住时必须换成"由谁控制"的说明')
})

test('锁住时保留 checked 原值，不强制 false', () => {
  // 用户原本开着思考，然后关掉大段：思考开关应该灰着但**仍显示为开**。
  const state = deriveSettingsCardState(values(false, true))
  assert.equal(state.reasoning.checked, true,
    '强制成 false 会让用户重新打开大段后发现选择被丢了')
})

test('大段开关永不被锁', () => {
  for (const group of [true, false]) {
    for (const reasoning of [true, false]) {
      const state = deriveSettingsCardState(values(group, reasoning))
      assert.equal(state.workGroup.locked, false, '大段开关是唯一能独立决策的一层，不能锁')
      assert.equal(state.workGroup.gatedText, false)
      assert.equal(state.workGroup.checked, group, '工作大段的显示值必须等于实际值')
    }
  }
})

test('四种组合的完整矩阵', () => {
  const cases = [
    [true, true, false, false],
    [true, false, false, false],
    [false, true, true, true],
    [false, false, true, true],
  ]
  for (const [group, reasoning, expectedLocked, expectedGated] of cases) {
    const state = deriveSettingsCardState(values(group, reasoning))
    assert.equal(state.reasoning.locked, expectedLocked, `group=${group} 时锁状态错误`)
    assert.equal(state.reasoning.gatedText, expectedGated, `group=${group} 时文案状态错误`)
    // 无论哪种组合，大段值都原样透出。
    assert.equal(state.workGroup.checked, group)
    // 无论哪种组合，思考值都原样透出（即使被锁）。
    assert.equal(state.reasoning.checked, reasoning)
  }
})

// ── 工具行（P7）：与思考行共享「大段关闭即被锁」这条规则 ──────────────────

test('三个都开：工具行也可操作，描述是常规文案', () => {
  const state = deriveSettingsCardState(values(true, true, true))
  assert.deepEqual(state.tool, { checked: true, locked: false, gatedText: false })
})

test('大段关：工具行被锁且换文案，但保留 checked 原值', () => {
  const state = deriveSettingsCardState(values(false, true, true))
  assert.equal(state.tool.locked, true)
  assert.equal(state.tool.gatedText, true, '锁住时必须换成"由谁控制"的说明')
  assert.equal(state.tool.checked, true,
    '强制成 false 会让用户重新打开大段后发现选择被丢了')
})

test('大段开、工具关：工具行仍可操作（"关着"与"被锁"是两件事）', () => {
  const state = deriveSettingsCardState(values(true, true, false))
  assert.equal(state.tool.checked, false)
  assert.equal(state.tool.locked, false)
  assert.equal(state.tool.gatedText, false)
})

test('思考行与工具行的锁状态始终一致（两者都渲染在 group body 内部）', () => {
  for (const group of [true, false]) {
    for (const reasoning of [true, false]) {
      for (const tool of [true, false]) {
        const state = deriveSettingsCardState(values(group, reasoning, tool))
        assert.equal(state.tool.locked, state.reasoning.locked,
          `group=${group} 时两行锁状态不一致`)
        assert.equal(state.tool.gatedText, state.reasoning.gatedText)
        // 两行各自的值都原样透出（即使被锁）。
        assert.equal(state.reasoning.checked, reasoning)
        assert.equal(state.tool.checked, tool)
      }
    }
  }
})

// ── 时机行（P8）：比开关行多一层门控 ────────────────────────────────────

test('时机行：三行都开时未锁', () => {
  const state = deriveSettingsCardState(values(true, true, true))
  assert.equal(state.reasoningTiming.gate, 'none')
  assert.equal(state.reasoningTiming.locked, false)
  assert.equal(state.toolTiming.gate, 'none')
  assert.equal(state.toolTiming.locked, false)
})

test('时机行：操作组关闭时被操作组锁', () => {
  const state = deriveSettingsCardState(values(false, true, true))
  assert.equal(state.reasoningTiming.gate, 'workGroup')
  assert.equal(state.reasoningTiming.locked, true)
  assert.equal(state.toolTiming.gate, 'workGroup')
  assert.equal(state.toolTiming.locked, true)
})

test('时机行：本层开关关闭时被自己锁，且不影响另一层', () => {
  const state = deriveSettingsCardState(values(true, false, true))
  assert.equal(state.reasoningTiming.gate, 'own', '没有自动展开就没有收起时机')
  assert.equal(state.reasoningTiming.locked, true)
  assert.equal(state.toolTiming.gate, 'none', '工具层不受思考开关影响')
})

test('时机行：操作组与本层同时关闭时，优先报告操作组', () => {
  // 描述里应该点名最近的那一层控制者；操作组在更上层，先讲它。
  const state = deriveSettingsCardState(values(false, false, false))
  assert.equal(state.reasoningTiming.gate, 'workGroup')
  assert.equal(state.toolTiming.gate, 'workGroup')
})

test('X-03：外部把操作组关掉后，已展开的时机行从「未锁」翻成「被锁」', () => {
  // 事件序列（菜单已展开 → Host 快照外部变化）在
  // `tests/settings-card.spec.mjs` 里驱动真实组件；这里钉住它依赖的纯状态：
  // 锁定完全由当前快照派生，不携带「之前打开过菜单」的历史，因此渲染层
  // 一旦看到 locked=true 就必须关闭菜单。
  const before = deriveSettingsCardState(values(true, true, true))
  const after = deriveSettingsCardState(values(false, true, true))
  assert.equal(before.reasoningTiming.locked, false)
  assert.equal(after.reasoningTiming.locked, true)
  assert.equal(after.reasoningTiming.gate, 'workGroup', '锁定原因必须点名上层控制者')
})

test('时机行门控的全组合矩阵', () => {
  for (const group of [true, false]) {
    for (const own of [true, false]) {
      const state = deriveSettingsCardState(values(group, own, true))
      const expectedGate = !group ? 'workGroup' : own ? 'none' : 'own'
      assert.equal(state.reasoningTiming.gate, expectedGate,
        `group=${group} own=${own} 时思考时机行的锁定原因错误`)
      assert.equal(state.reasoningTiming.locked, expectedGate !== 'none')
    }
  }
})

// ── P9：隐藏查看按钮行 ──────────────────────────────────────────────────

test('隐藏范围：永不锁死（独立设置）', () => {
  // 用户明确要求这一行完全独立，不被操作组/思考/工具任何开关锁死。
  for (const group of [true, false]) {
    for (const reasoning of [true, false]) {
      for (const tool of [true, false]) {
        const state = deriveSettingsCardState(values(group, reasoning, tool))
        assert.equal(state.inspectScope.locked, false,
          `group=${group} reasoning=${reasoning} tool=${tool} 时该行不应被锁`)
        assert.equal(state.inspectScope.gate, 'none')
      }
    }
  }
})

test('隐藏范围：「运行中」档会因自动展开关闭而失效（idle）', () => {
  // 不锁死 ≠ 有效：选「运行中隐藏」时，若自动展开本身关了，
  // 就没有「运行中」可言，该档实际等同于「不隐藏」。说明文案要点名原因。
  assert.equal(deriveSettingsCardState(values(true, true, true)).inspectScopeIdle, 'none')
  assert.equal(deriveSettingsCardState(values(false, true, true)).inspectScopeIdle, 'workGroup',
    '操作组不自动展开 → 没有运行中')
  assert.equal(deriveSettingsCardState(values(true, true, false)).inspectScopeIdle, 'own',
    '工具行不自动展开 → 没有运行中')
  assert.equal(deriveSettingsCardState(values(false, true, false)).inspectScopeIdle, 'workGroup',
    '两者都关时优先报操作组（更上层）')
})

test('隐藏范围：思考开关不影响 idle', () => {
  assert.equal(deriveSettingsCardState(values(true, false, true)).inspectScopeIdle, 'none',
    '思考开关与工具的运行状态无关')
})

// ── 高度三行：应用范围 → 百分比 → 不限制高度 ─────────────────────────────
//
// 门控表（设计文档 §5.2）：
//  - 范围 = `off` → 百分比与「不限制高度」都锁（范围下拉本身永不开锁，
//    那是 JSX 契约，见下方「范围下拉永远不传 locked」用例）；
//  - 范围 = `auto-expand` + 总开关关闭 → 同上；总开关开启 → 都不锁；
//  - 范围 = `all` → 无论总开关都只按「不限制高度」规则锁百分比；
//  - 「不限制高度」开启 → 百分比锁，且该原因优先于范围锁。

test('高度值锁定公式：off 恒锁，auto-expand 看总开关，all 恒不锁', () => {
  for (const groupAutoExpand of [true, false]) {
    for (const mode of ['off', 'auto-expand', 'all']) {
      const state = deriveSettingsCardState(values(groupAutoExpand, true, true,
        { unlimited: false, mode }))
      const expected = mode === 'off' || (mode === 'auto-expand' && !groupAutoExpand)
      const label = `mode=${mode} groupAutoExpand=${groupAutoExpand}`
      assert.equal(state.heightValuesLocked, expected, `${label}：高度值锁定公式错误`)
      assert.equal(state.heightUnlimited.locked, expected, `${label}：「不限制高度」锁状态错误`)
      assert.equal(state.heightPercent.locked, expected, `${label}：百分比框锁状态错误`)
      assert.equal(state.heightPercent.gate, expected ? 'mode' : 'none',
        `${label}：百分比锁定原因错误`)
    }
  }
})

test("'off'：百分比与无上限都锁", () => {
  // 范围下拉**永不锁**由 JSX 契约用例（「范围下拉永远不传 locked」）保证：
  // 状态推导里刻意不再存一份 `heightMode`，避免同一个事实有两个来源。
  for (const groupAutoExpand of [true, false]) {
    const state = deriveSettingsCardState(values(groupAutoExpand, true, true,
      { unlimited: false, mode: 'off' }))
    assert.equal(state.heightValuesLocked, true)
    assert.equal(state.heightUnlimited.locked, true, '关闭自定义高度时无上限开关无意义')
    assert.equal(state.heightPercent.gate, 'mode')
  }
})

test("'auto-expand' + 总开关关闭：两项都锁；总开关开启：全部解锁", () => {
  const masterOff = deriveSettingsCardState(values(false, true, true,
    { unlimited: false, mode: 'auto-expand' }))
  assert.equal(masterOff.heightValuesLocked, true)
  assert.equal(masterOff.heightUnlimited.locked, true)
  assert.equal(masterOff.heightPercent.gate, 'mode')

  const masterOn = deriveSettingsCardState(values(true, true, true,
    { unlimited: false, mode: 'auto-expand' }))
  assert.equal(masterOn.heightValuesLocked, false)
  assert.equal(masterOn.heightUnlimited.locked, false)
  assert.equal(masterOn.heightPercent.gate, 'none')
})

test("'all'：总开关开或关都不锁高度值", () => {
  for (const groupAutoExpand of [true, false]) {
    const state = deriveSettingsCardState(values(groupAutoExpand, true, true,
      { unlimited: false, mode: 'all' }))
    assert.equal(state.heightValuesLocked, false, '`all` 不受自动展开总开关限制')
    assert.equal(state.heightUnlimited.locked, false)
    assert.equal(state.heightPercent.gate, 'none')
  }
})

test('unlimited 锁优先于 mode 锁：范围关闭时百分比仍报 unlimited', () => {
  const state = deriveSettingsCardState(values(false, true, true,
    { unlimited: true, mode: 'off' }))
  assert.equal(state.heightValuesLocked, true)
  assert.equal(state.heightUnlimited.locked, true, '无上限开关被范围锁住')
  assert.equal(state.heightUnlimited.checked, true, '锁住时保留用户的 true')
  assert.equal(state.heightPercent.gate, 'unlimited',
    '两个原因同时成立时先报最直接的那个：百分比本来就不生效')
})

test("'all' + unlimited=true：仅百分比锁，无上限可操作", () => {
  const state = deriveSettingsCardState(values(false, true, true,
    { unlimited: true, mode: 'all' }))
  assert.equal(state.heightValuesLocked, false)
  assert.equal(state.heightUnlimited.locked, false)
  assert.equal(state.heightUnlimited.checked, true)
  assert.equal(state.heightPercent.locked, true)
  assert.equal(state.heightPercent.gate, 'unlimited')
})

test('锁定不修改 checked / value，也不修改入参', () => {
  const input = values(false, true, true, { unlimited: true, mode: 'off' })
  const before = JSON.stringify(input)
  const state = deriveSettingsCardState(input)
  assert.equal(state.heightUnlimited.checked, true, '锁定只禁止输入，不得把值改成 false')
  assert.equal('value' in state.heightPercent, false,
    '百分比状态不带值：锁定不可能抹掉用户的选择')
  assert.equal(JSON.stringify(input), before, '状态推导不得修改入参')
})

test('高度值锁定原因能区分 off 与 auto-expand 无窗口', () => {
  assert.equal(deriveSettingsCardState(values(false, true, true,
    { unlimited: false, mode: 'off' })).heightValueLockReason, 'mode-off')
  assert.equal(deriveSettingsCardState(values(false, true, true,
    { unlimited: false, mode: 'auto-expand' })).heightValueLockReason, 'mode-auto-expand')
  assert.equal(deriveSettingsCardState(values(true, true, true,
    { unlimited: false, mode: 'auto-expand' })).heightValueLockReason, 'none')
  assert.equal(deriveSettingsCardState(values(false, true, true,
    { unlimited: false, mode: 'all' })).heightValueLockReason, 'none')
})

// ── 设置卡片结构（源码断言）─────────────────────────────────────────────
//
// `settings-card.tsx` 依赖 React 与 slot 运行时，Node 里不能渲染；但「三行
// 的顺序」与「哪个分组标题灰化」本身就是结构契约，可以直接从源码断言。

/** 设置卡片与样式源码。 */
const CARD_SOURCE = readFileSync(join(PROJECT_ROOT, 'src/client/settings-card.tsx'), 'utf8')
const CARD_CSS_SOURCE = readFileSync(join(PROJECT_ROOT, 'src/client/settings-card.module.css'), 'utf8')

/**
 * 取出一个分组的源码片段。
 *
 * 用 `</Section>` 作为终点而不是配对大括号：卡片里没有嵌套 Section，
 * 这个近似足够且不依赖格式化。
 * @param {string} name - 分组 id 的后缀（`workgroup` / `reasoning` / `tool` / `height`）。
 * @returns {{ opening: string, body: string }} 开标签与整段源码。
 */
function sectionOf(name) {
  const marker = CARD_SOURCE.indexOf(`-${name}\`}`)
  assert.notEqual(marker, -1, `找不到 ${name} 分组`)
  const opening = CARD_SOURCE.lastIndexOf('<Section', marker)
  const openingEnd = CARD_SOURCE.indexOf('>', opening) + 1
  const closing = CARD_SOURCE.indexOf('</Section>', marker)
  assert.ok(opening !== -1 && openingEnd > 0 && closing !== -1, `找不到 ${name} 分组边界`)
  return {
    opening: CARD_SOURCE.slice(opening, openingEnd),
    body: CARD_SOURCE.slice(opening, closing),
  }
}

/**
 * 取出一行设置（从标题到它的 `/>`）的源码。
 * @param {string} titleKey - 标题文案键。
 * @returns {string} 该行的源码片段。
 */
function rowOf(titleKey) {
  const start = CARD_SOURCE.indexOf(`t('${titleKey}'`)
  assert.notEqual(start, -1, `找不到 ${titleKey} 所在的行`)
  const end = CARD_SOURCE.indexOf('/>', start)
  assert.ok(end > start, `找不到 ${titleKey} 所在行的结尾`)
  return CARD_SOURCE.slice(start, end)
}

test('高度段顺序：应用范围 → 百分比 → 不限制高度', () => {
  const { body } = sectionOf('height')
  const percent = body.indexOf("t('heightPercentTitle'")
  const unlimited = body.indexOf("t('heightUnlimitedTitle'")
  const mode = body.indexOf("t('heightModeTitle'")
  assert.ok(percent !== -1 && unlimited !== -1 && mode !== -1,
    '高度段必须有三行：范围、百分比、无上限')
  assert.ok(mode < percent && percent < unlimited,
    `顺序必须是范围 → 百分比 → 不限制高度，实际下标 ${mode}/${percent}/${unlimited}`)
})

test('范围下拉永远不传 locked，且写入用字段常量', () => {
  const row = rowOf('heightModeTitle')
  assert.equal(/locked/.test(row), false, '范围下拉始终可用，不得传 locked')
  assert.match(row, /options=\{heightModeOptions\}/,
    '范围选项必须来自三档共享枚举生成的 heightModeOptions')
  assert.match(row, /applySetting\(GROUP_HEIGHT_MODE_FIELD,/,
    '范围下拉的写入口必须是字段常量 GROUP_HEIGHT_MODE_FIELD')
})

test('只有整组失效的思考标题灰化；工具与高度仍有独立可用设置', () => {
  assert.match(sectionOf('reasoning').opening,
    /gated=\{state\.reasoning\.locked\}/,
    '思考组的两行都被总开关锁住，标题必须同步灰化')
  assert.equal(/\bgated=/.test(sectionOf('tool').opening), false,
    '工具组仍有独立可用的「隐藏查看按钮」，标题不得灰化')
  assert.equal(/\bgated=/.test(sectionOf('height').opening), false,
    '高度分组始终有可用设置（范围下拉），标题不得整体灰化')
})

test('标题灰化选择器必须覆盖 heading 的默认文字色', () => {
  assert.match(CARD_CSS_SOURCE,
    /\.heading\s*\{[^}]*color:\s*var\(--dsw-alias-label-primary\)/s,
    '基线：heading 默认使用 primary 文字色')
  assert.match(CARD_CSS_SOURCE,
    /\.heading\.gated\s*\{[^}]*color:\s*var\(--dsw-alias-label-dimmed\)/s,
    'heading + gated 必须用更高 specificity 覆盖默认色；单独 .gated 会被后面的 .heading 覆盖')
})

test('Section 只给标题追加 css.gated，不改 section DOM 结构', () => {
  assert.match(CARD_SOURCE, /gated\?: boolean/,
    'Section 必须新增可选的 gated 入参')
  assert.match(CARD_SOURCE, /gated \? `\$\{css\.heading\} \$\{css\.gated\}` : css\.heading/,
    '灰化只能追加到标题的 class，不得包裹整个 section')
  assert.match(CARD_SOURCE, /<section className=\{css\.section\} aria-labelledby=\{id\}>/,
    'section DOM 结构必须保持不变')
})

test('「隐藏查看按钮」仍不传 locked，current 说明仍由 scopeDescription 生成', () => {
  const row = rowOf('inspectScopeTitle')
  assert.equal(/locked/.test(row), false, '查看按钮是独立设置，不得被总开关锁死')
  assert.match(CARD_SOURCE, /description=\{scopeDescription\(/,
    'current 档的失效说明必须继续由 scopeDescription 生成')
})

// ── 操作组三维收起：时机 → 条件 → 手动行处理，逐级门控 ──────────────────
//
// 锁定规则（设计文档 §7.2）：
//  - 总开关关闭 → 三行全锁，原因 `workGroup`；
//  - 时机为 `never` → 条件与策略锁，原因 `never`；
//  - 条件为 `no-manual-rows` → 仅策略锁，原因 `no-manual-rows`。
//
// 锁定只表达「拒绝输入」，不改写设置值：`SelectRowState` 里没有值字段，
// 渲染层直接读设置，因此值不可能被状态推导抹掉。

test('三维收起默认组合：三行均未锁', () => {
  const state = deriveSettingsCardState(values(true, true, true))
  assert.deepEqual(state.groupTiming, { locked: false, gate: 'none' })
  assert.deepEqual(state.groupCondition, { locked: false, gate: 'none' })
  assert.deepEqual(state.manualRowPolicy, { locked: false, gate: 'none' })
})

test('总开关关闭：三个新行全锁，且不碰设置值', () => {
  const input = values(false, true, true,
    { unlimited: true, mode: 'all' },
    { timing: 'turn', condition: 'no-manual-rows' })
  const before = JSON.stringify(input)
  const state = deriveSettingsCardState(input)
  for (const [name, row] of [
    ['groupTiming', state.groupTiming],
    ['groupCondition', state.groupCondition],
    ['manualRowPolicy', state.manualRowPolicy],
  ]) {
    assert.equal(row.locked, true, `总开关关闭时 ${name} 必须锁定`)
    assert.equal(row.gate, 'workGroup', `${name} 的锁定原因上报操作组开关（更上层）`)
    assert.equal('value' in row, false,
      `${name} 不能携带值：锁定只禁止输入，不得把设置改写成别的值`)
  }
  assert.equal(JSON.stringify(input), before, '状态推导不得修改入参')
})

test('时机为 never：条件与策略因 never 锁定，时机本身可操作', () => {
  const state = deriveSettingsCardState(values(true, true, true,
    undefined, { timing: 'never', condition: 'always' }))
  assert.deepEqual(state.groupTiming, { locked: false, gate: 'none' })
  assert.deepEqual(state.groupCondition, { locked: true, gate: 'never' })
  assert.deepEqual(state.manualRowPolicy, { locked: true, gate: 'never' },
    '没有收起事件，策略同样无意义')
})

test('时机为 never 且条件为 no-manual-rows：策略仍报 never（更上层原因）', () => {
  const state = deriveSettingsCardState(values(true, true, true,
    undefined, { timing: 'never', condition: 'no-manual-rows' }))
  assert.equal(state.groupCondition.gate, 'never')
  assert.equal(state.manualRowPolicy.gate, 'never',
    '描述里应点名最上层的原因：没有收起事件时，条件本身也已失效')
})

test('条件为 no-manual-rows：仅策略锁定，时机与条件均可操作', () => {
  const state = deriveSettingsCardState(values(true, true, true,
    undefined, { timing: 'group', condition: 'no-manual-rows' }))
  assert.deepEqual(state.groupTiming, { locked: false, gate: 'none' })
  assert.deepEqual(state.groupCondition, { locked: false, gate: 'none' })
  assert.deepEqual(state.manualRowPolicy, { locked: true, gate: 'no-manual-rows' },
    '真正收起时必无手动行，第三项无意义')
})

test('时机为 turn：三门均未锁（turn 与 group 同样产生收起事件）', () => {
  const state = deriveSettingsCardState(values(true, true, true,
    undefined, { timing: 'turn', condition: 'always' }))
  assert.deepEqual(state.groupTiming, { locked: false, gate: 'none' })
  assert.deepEqual(state.groupCondition, { locked: false, gate: 'none' })
  assert.deepEqual(state.manualRowPolicy, { locked: false, gate: 'none' })
})

test('三维门控的全组合矩阵（总开关 × 时机 × 条件）', () => {
  for (const group of [true, false]) {
    for (const timing of ['group', 'turn', 'never']) {
      for (const condition of ['always', 'no-manual-rows']) {
        const state = deriveSettingsCardState(values(group, true, true,
          undefined, { timing, condition }))
        const timingGate = group ? 'none' : 'workGroup'
        const conditionGate = !group ? 'workGroup' : timing === 'never' ? 'never' : 'none'
        const policyGate = !group ? 'workGroup'
          : timing === 'never' ? 'never'
            : condition === 'no-manual-rows' ? 'no-manual-rows'
              : 'none'
        const label = `group=${group} timing=${timing} condition=${condition}`
        assert.equal(state.groupTiming.gate, timingGate, `${label}：时机行原因错误`)
        assert.equal(state.groupCondition.gate, conditionGate, `${label}：条件行原因错误`)
        assert.equal(state.manualRowPolicy.gate, policyGate, `${label}：策略行原因错误`)
        assert.equal(state.groupTiming.locked, timingGate !== 'none')
        assert.equal(state.groupCondition.locked, conditionGate !== 'none')
        assert.equal(state.manualRowPolicy.locked, policyGate !== 'none')
      }
    }
  }
})

test('三维门控不依赖思考/工具开关：两类行关闭时新行仍可操作', () => {
  // 设计文档 §7.2 末条：即使某类行自动展开关闭，用户仍可能手动打开它，
  // 因此收起条件与策略依然有意义，不能被那两个开关锁住。
  const state = deriveSettingsCardState(values(true, false, false,
    undefined, { timing: 'group', condition: 'no-manual-rows' }))
  assert.equal(state.groupTiming.locked, false)
  assert.equal(state.groupCondition.locked, false)
  assert.equal(state.manualRowPolicy.gate, 'no-manual-rows')
})
