/**
 * 工具行自动展开判据的单元测试。
 *
 * 判据是三个条件的合取（`src/client/tool/tool-auto-open.ts`）。其中
 * `groupAuto` 是最容易漏掉的一个——它保证「用户手动展开历史大段」时
 * 里面的工具行**不会被自动弹出**，即 `CAPABILITY_MATRIX.md` 的 E1。
 *
 * 与 `tests/auto-disclosure.spec.mjs` 不同，本文件走**真实 import**：
 * 判据是纯函数、不需要 React dispatcher，因此没有内联副本，不会与源码脱节。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toolStarted } from '../src/client/collapse-timing.ts'
import { toolAutoOpen, toolRowAutoOpen } from '../src/client/tool/tool-auto-open.ts'

/**
 * 构造一次判据输入。
 * @param {boolean} toolAutoExpand - 用户开关。
 * @param {boolean} groupOpen - 本组 body 是否展开。
 * @param {boolean} groupAuto - 本组是否处于当前轮的自动展开窗口。
 * @returns {object} 判据输入。
 */
function input(toolAutoExpand, groupOpen, groupAuto) {
  return { toolAutoExpand, groupOpen, groupAuto }
}

test('当前轮：开关开启且本组展开 → 自动展开', () => {
  assert.equal(toolAutoOpen(input(true, true, true)), true)
})

test('开关关闭 → 不展开（回到官方恒折叠）', () => {
  assert.equal(toolAutoOpen(input(false, true, true)), false)
})

test('本组已收起 → 不展开（跟着 group 走）', () => {
  assert.equal(toolAutoOpen(input(true, false, true)), false)
})

test('E1：用户手动展开历史大段 → 工具行保持折叠', () => {
  // 历史 group 被手动展开时 open 为真，但它不在当前轮的自动展开窗口内。
  // 若判据漏掉 `groupAuto`，这里会错误地返回 true，历史轮次就被污染了。
  assert.equal(toolAutoOpen(input(true, true, false)), false)
})

test('当前轮手动收起大段 → 工具行一并收起', () => {
  assert.equal(toolAutoOpen(input(true, false, true)), false)
})

test('历史大段未展开 → 不展开', () => {
  assert.equal(toolAutoOpen(input(true, false, false)), false)
})

test('关闭大段开关后再关工具开关：两者都关时不展开', () => {
  assert.equal(toolAutoOpen(input(false, false, false)), false)
})

test('全部 8 种组合都等同三条件合取', () => {
  for (const toolAutoExpand of [false, true]) {
    for (const groupOpen of [false, true]) {
      for (const groupAuto of [false, true]) {
        assert.equal(
          toolAutoOpen(input(toolAutoExpand, groupOpen, groupAuto)),
          toolAutoExpand && groupOpen && groupAuto,
          `组合 ${toolAutoExpand}/${groupOpen}/${groupAuto} 不符`,
        )
      }
    }
  }
})

test('只有一个组合会展开：三条件全真', () => {
  const opens = []
  for (const toolAutoExpand of [false, true]) {
    for (const groupOpen of [false, true]) {
      for (const groupAuto of [false, true]) {
        if (toolAutoOpen(input(toolAutoExpand, groupOpen, groupAuto))) {
          opens.push([toolAutoExpand, groupOpen, groupAuto])
        }
      }
    }
  }
  assert.deepEqual(opens, [[true, true, true]])
})

// ── toolRowAutoOpen：把三合取与收起时机合成的完整判据 ──────────────────

/**
 * 构造 toolRowAutoOpen 的输入。
 *
 * 默认值取「当前轮、只有一行、已开始、未完成、最新」——即最普通的运行中工具行。
 * @param {object} over - 要覆盖的字段。
 * @returns {object} 判据输入。
 */
function rowInput(over = {}) {
  return {
    timing: 'group',
    done: false,
    started: true,
    step: 5,
    anchorSeq: 10,
    latestStep: 5,
    latestStartedAnchorSeq: 10,
    toolAutoExpand: true,
    groupOpen: true,
    groupAuto: true,
    ...over,
  }
}

test('toolRowAutoOpen：enabled 三合取仍然生效', () => {
  // 任一条件为假 → 不自动展开，与 toolAutoOpen 单独测的三合取保持一致。
  assert.equal(toolRowAutoOpen(rowInput()), true, '三条件全真 → 展开（timing=group 恒真）')
  assert.equal(toolRowAutoOpen(rowInput({ toolAutoExpand: false })), false)
  assert.equal(toolRowAutoOpen(rowInput({ groupOpen: false })), false)
  assert.equal(toolRowAutoOpen(rowInput({ groupAuto: false })), false)
})

test('toolRowAutoOpen：跟随四个收起时机', () => {
  // ① self：做完就收
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'self', done: false })), true, 'self 未完成 → 展开')
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'self', done: true })), false, 'self 已完成 → 收起')

  // ② next-call：只留最新一条已开始的操作
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'next-call' })), true, '自己是最新 → 展开')
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'next-call', latestStartedAnchorSeq: 11 })), false,
    '有更新的操作 → 收起')

  // ③ next-node：整批一起留到下一批
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'next-node' })), true, '自己是本批 → 展开')
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'next-node', latestStep: 6 })), false,
    '下一批已出现 → 收起')

  // ④ group：留到操作组收起
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'group', done: true, latestStep: 9 })), true,
    'group 恒保持展开')
})

test('toolRowAutoOpen：未开始的行在 next-call 下不展开', () => {
  // preparing 阶段的工具不该算作「最新一条已开始的操作」。
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'next-call', started: false })), false)
})

test('toolRowAutoOpen：started=false 否决全部四个时机', () => {
  // 「未开始」是四个时机**共享**的否决门，不是 next-call 专属：
  // 参数还在流式（preparing）时，这一行根本还没轮到执行。
  //
  // | 时机 | 旧行为的错误来源 |
  // |---|---|
  // | self | `!done` → 未完成 → 展开 |
  // | next-node | `step >= latestStep` → 同批 → 展开 |
  // | group | 恒真 → 展开 |
  // | next-call | 已正确（`started &&` 只在这里） |
  for (const timing of ['self', 'next-call', 'next-node', 'group']) {
    for (const done of [false, true]) {
      assert.equal(toolRowAutoOpen(rowInput({ timing, started: false, done })), false,
        `timing=${timing} done=${done}：未开始的行一律不展开`)
    }
  }
  // 对照：同一条输入把 started 打开后，各时机的原有语义不变。
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'self', started: true, done: false })), true)
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'next-node', started: true })), true)
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'group', started: true, done: true })), true)
})

test('toolRowAutoOpen：未知 phase 的行按未开始处理', () => {
  // 上游新增阶段 / 损坏存档读出的 phase 不认识时，不得当成「已开始」而弹出。
  // 这里用真实生产的 `toolStarted` 把 phase 翻成 started，再走判据。
  for (const timing of ['self', 'next-call', 'next-node', 'group']) {
    assert.equal(toolRowAutoOpen(rowInput({ timing, started: toolStarted({ phase: 'mystery' }) })), false,
      `timing=${timing}：未知 phase 不得展开`)
  }
  assert.equal(toolStarted({ phase: 'mystery' }), false, '未知 phase 不算已开始')
})

test('toolRowAutoOpen：本行 step 未知时 fail-open（保持展开）', () => {
  // result 重挂载后若既没有 location 也没有 start 字段，step 是未知的。
  // 未知必须保持展开，不能被当成 0 而误收起。
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'next-node', step: undefined, latestStep: 5 })), true)
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'next-node', step: undefined, latestStep: undefined })), true)
  // 其它时机不受影响：self 仍看 done、group 仍恒真、next-call 仍看操作坐标。
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'self', step: undefined, done: true })), false)
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'group', step: undefined })), true)
  assert.equal(toolRowAutoOpen(rowInput({ timing: 'next-call', step: undefined })), true)
})

test('toolRowAutoOpen：这条判据同时决定「行是否展开」与「按钮是否隐藏」', () => {
  // 两个调用点（use-tool-disclosure 与 AutoToolCallTree）必须用同一个函数，
  // 否则会出现「行还亮着、按钮却已交回官方」这种不一致。
  // 这里用一组典型取值断言结果，作为该契约的锚点。
  const running = rowInput({ timing: 'next-node' })
  assert.equal(toolRowAutoOpen(running), true, '运行中 → 行展开（因而按钮隐藏）')
  const folded = rowInput({ timing: 'next-node', latestStep: 6 })
  assert.equal(toolRowAutoOpen(folded), false, '已收起 → 行折叠（因而按钮交回官方）')
})