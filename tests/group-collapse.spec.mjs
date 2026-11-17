/**
 * 操作组三维自动收起判据的单元测试。
 *
 * `src/shared/group-collapse.ts` 是零依赖的纯模块（Host 与 Client 共用），
 * 因此这里**直接 import 真实实现**，不复制公式。
 *
 * 三维语义（设计文档 §6 / §8.2）：
 *
 * | 维度 | 取值 | 判据 |
 * |---|---|---|
 * | 时机 | `group` | `groupClosed === true` |
 * | 时机 | `turn` | `turnClosed === true` |
 * | 时机 | `never` | 恒假 |
 * | 条件 | `always` | 恒真 |
 * | 条件 | `no-manual-rows` | `manualOpenCount === 0` |
 * | 手动行策略 | `collapse` | 实际收起时 `resetRows = true` |
 * | 手动行策略 | `preserve` | 实际收起时 `resetRows = false` |
 *
 * 只有 `shouldCollapse` 为真才允许组级 reset 与焦点交接；`groupAutoExpand`
 * 是总开关，关闭时任何组合都不收起。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  GROUP_COLLAPSE_CONDITIONS,
  GROUP_COLLAPSE_TIMINGS,
  GROUP_MANUAL_ROW_POLICIES,
  decideGroupCollapse,
} from '../src/shared/group-collapse.ts'

/**
 * 构造判据输入：默认组合 = `group + always + collapse`，组已结束、无手动行。
 * @param {object} [overrides] - 覆盖其中任意字段。
 * @returns {object} 判据输入。
 */
function input(overrides = {}) {
  return {
    timing: 'group',
    condition: 'always',
    manualRowPolicy: 'collapse',
    groupAutoExpand: true,
    groupClosed: true,
    turnClosed: false,
    manualOpenCount: 0,
    ...overrides,
  }
}

// ── 默认组合：group + always + collapse ─────────────────────────────────

test('默认组合且组已结束：四个判定全真', () => {
  assert.deepEqual(decideGroupCollapse(input()), {
    due: true,
    conditionAllows: true,
    shouldCollapse: true,
    resetRows: true,
  })
})

test('组尚未结束：不到时机，不收起也不 reset', () => {
  assert.deepEqual(decideGroupCollapse(input({ groupClosed: false })), {
    due: false,
    conditionAllows: true,
    shouldCollapse: false,
    resetRows: false,
  })
})

// ── 时机：group / turn / never ──────────────────────────────────────────

test('group 只看组结束信号，不看整轮结束信号', () => {
  assert.equal(decideGroupCollapse(input({ groupClosed: false, turnClosed: true })).shouldCollapse, false,
    '整轮结束不代替组结束')
  assert.equal(decideGroupCollapse(input({ groupClosed: true, turnClosed: false })).shouldCollapse, true)
})

test('turn 只看整轮结束信号：组结束但整轮未结束时不收', () => {
  assert.equal(decideGroupCollapse(input({ timing: 'turn', groupClosed: true, turnClosed: false })).shouldCollapse,
    false, '组已结束不等于整轮已结束')
  const collapsed = decideGroupCollapse(input({ timing: 'turn', groupClosed: true, turnClosed: true }))
  assert.equal(collapsed.due, true)
  assert.equal(collapsed.shouldCollapse, true)
  assert.equal(collapsed.resetRows, true)
})

test('never 在任何 closed 组合下都不产生收起事件', () => {
  for (const groupClosed of [false, true]) {
    for (const turnClosed of [false, true]) {
      const decision = decideGroupCollapse(input({ timing: 'never', groupClosed, turnClosed }))
      assert.equal(decision.due, false, `groupClosed=${groupClosed} turnClosed=${turnClosed}`)
      assert.equal(decision.shouldCollapse, false)
      assert.equal(decision.resetRows, false)
    }
  }
})

// ── 条件：always / no-manual-rows ───────────────────────────────────────

test('always：有多少手动展开行都允许收起', () => {
  for (const manualOpenCount of [0, 1, 7]) {
    assert.equal(decideGroupCollapse(input({ manualOpenCount })).conditionAllows, true)
    assert.equal(decideGroupCollapse(input({ manualOpenCount })).shouldCollapse, true)
  }
})

test('no-manual-rows：还有手动展开行时跳过，归零后才收起', () => {
  const blocked = decideGroupCollapse(input({ condition: 'no-manual-rows', manualOpenCount: 1 }))
  assert.equal(blocked.due, true, '时机仍已到达')
  assert.equal(blocked.conditionAllows, false)
  assert.equal(blocked.shouldCollapse, false)
  assert.equal(blocked.resetRows, false, '没有实际收起就没有行 reset')

  const allowed = decideGroupCollapse(input({ condition: 'no-manual-rows', manualOpenCount: 0 }))
  assert.equal(allowed.conditionAllows, true)
  assert.equal(allowed.shouldCollapse, true)
  assert.equal(allowed.resetRows, true)
})

// ── 手动行策略：collapse / preserve ─────────────────────────────────────

test('preserve：实际收起时只收组，不清行 override', () => {
  const decision = decideGroupCollapse(input({ manualRowPolicy: 'preserve' }))
  assert.equal(decision.shouldCollapse, true)
  assert.equal(decision.resetRows, false)
})

test('preserve 在条件不允许收起时同样不 reset', () => {
  const decision = decideGroupCollapse(input({
    manualRowPolicy: 'preserve',
    condition: 'no-manual-rows',
    manualOpenCount: 2,
  }))
  assert.equal(decision.shouldCollapse, false)
  assert.equal(decision.resetRows, false)
})

// ── 总开关 ──────────────────────────────────────────────────────────────

test('groupAutoExpand=false：不收起、不 reset（时机与条件仍各自计算）', () => {
  const decision = decideGroupCollapse(input({ groupAutoExpand: false }))
  assert.equal(decision.due, true)
  assert.equal(decision.conditionAllows, true)
  assert.equal(decision.shouldCollapse, false)
  assert.equal(decision.resetRows, false)
})

// ── 取值列表 ────────────────────────────────────────────────────────────

test('三个取值列表与设计一致，顺序即下拉展示顺序', () => {
  assert.deepEqual([...GROUP_COLLAPSE_TIMINGS], ['group', 'turn', 'never'])
  assert.deepEqual([...GROUP_COLLAPSE_CONDITIONS], ['always', 'no-manual-rows'])
  assert.deepEqual([...GROUP_MANUAL_ROW_POLICIES], ['collapse', 'preserve'])
})

test('三个取值列表内部无重复', () => {
  for (const values of [GROUP_COLLAPSE_TIMINGS, GROUP_COLLAPSE_CONDITIONS, GROUP_MANUAL_ROW_POLICIES]) {
    assert.equal(new Set(values).size, values.length)
  }
})

// ── 全矩阵：与显式公式等价 ──────────────────────────────────────────────

test('全部组合等价于显式公式', () => {
  for (const timing of GROUP_COLLAPSE_TIMINGS) {
    for (const condition of GROUP_COLLAPSE_CONDITIONS) {
      for (const manualRowPolicy of GROUP_MANUAL_ROW_POLICIES) {
        for (const groupAutoExpand of [false, true]) {
          for (const groupClosed of [false, true]) {
            for (const turnClosed of [false, true]) {
              for (const manualOpenCount of [0, 1, 3]) {
                const due = timing === 'group' ? groupClosed
                  : timing === 'turn' ? turnClosed
                    : false
                const conditionAllows = condition === 'always'
                  || (condition === 'no-manual-rows' && manualOpenCount === 0)
                const shouldCollapse = groupAutoExpand && due && conditionAllows
                assert.deepEqual(decideGroupCollapse({
                  timing, condition, manualRowPolicy, groupAutoExpand,
                  groupClosed, turnClosed, manualOpenCount,
                }), {
                  due,
                  conditionAllows,
                  shouldCollapse,
                  resetRows: shouldCollapse && manualRowPolicy === 'collapse',
                }, `timing=${timing} condition=${condition} policy=${manualRowPolicy}`
                  + ` enabled=${groupAutoExpand} groupClosed=${groupClosed}`
                  + ` turnClosed=${turnClosed} manual=${manualOpenCount}`)
              }
            }
          }
        }
      }
    }
  }
})
