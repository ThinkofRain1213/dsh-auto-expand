/**
 * 包裹所有权的随机状态机回归测试。
 *
 * 单元测试只覆盖少数已知时序；这里用固定种子的随机序列压更大的空间：
 * 反复「应用 / 销毁 / 槽位条目重建 / slots/changed」，检查
 *   1. 不崩溃；
 *   2. **活跃期间**：只要还有任一 owner 存活，每条 entry 都必须仍是插件包裹
 *      （D099：单个令牌会让「接管者先销毁」时静默丢包裹）；
 *   3. 全部实例销毁后，每条 entry 的 component 必须精确回到它自己的官方实现
 *      （无泄漏）。
 *
 * 伪随机用 `Math.imul` 做 32 位乘法，输出域为 `[0, 1)`；固定种子保证可复现，
 * 失败时打印轮次与操作序列前缀，便于定位。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { installWrappers } from '../src/client/install-wrappers.ts'

/** 可包裹的假组件。 */
function component(name) {
  const fn = function fakeComponent() {}
  Object.defineProperty(fn, 'name', { value: name })
  return fn
}

const FLOW = 'conversation.chat.flow'
const NODE = 'conversation.chat.node'

const OFFICIAL = {
  flow: component('OfficialFlow'),
  assistant: component('OfficialAssistant'),
  tool: component('OfficialTool'),
}
/** tool 的工厂返回稳定组件，便于按 entry 精确断言。 */
const AUTO_TOOL = component('AutoTool')
const COMPONENTS = {
  flow: component('AutoFlow'),
  assistant: component('AutoAssistant'),
  tool: () => AUTO_TOOL,
}

/** 官方组件集合：用于「必须不是官方实现」的判定。 */
const OFFICIALS = new Set([OFFICIAL.flow, OFFICIAL.assistant, OFFICIAL.tool])
/** 插件写入的包裹组件集合：用于活跃期间的精确断言。 */
const WRAPPERS = new Set([COMPONENTS.flow, COMPONENTS.assistant, AUTO_TOOL])

/** 确定性伪随机（32 位 LCG），输出域 `[0, 1)`，避免测试抖动。 */
function createRandom(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0
    return state / 0x100000000
  }
}

/** 新建一套官方 entry。 */
function officialRecords() {
  return new Map([
    [FLOW, [{ component: OFFICIAL.flow, options: {} }]],
    [NODE, [
      { component: OFFICIAL.assistant, options: { key: 'assistant-step' } },
      { component: OFFICIAL.tool, options: { key: 'tool-call' } },
    ]],
  ])
}

/** 按 entry 精确列出「目标 id → entry → 官方组件」。 */
function entriesOf(records) {
  const [flowEntry] = records.get(FLOW)
  const [assistantEntry, toolEntry] = records.get(NODE)
  return [
    ['flow', flowEntry, OFFICIAL.flow],
    ['assistant', assistantEntry, OFFICIAL.assistant],
    ['tool', toolEntry, OFFICIAL.tool],
  ]
}

/**
 * 跑一轮随机操作，返回泄漏次数。
 * @param random - 伪随机源。
 * @param rounds - 轮数。
 * @param steps - 每轮操作步数。
 * @returns 泄漏次数。
 */
function stress(random, rounds, steps) {
  let leaks = 0
  for (let round = 0; round < rounds; round += 1) {
    const records = officialRecords()
    const listeners = []
    const ctx = {
      slots: {
        entries: key => records.get(key) ?? [],
      },
      on: (event, callback) => {
        listeners.push(callback)
        return () => {
          const index = listeners.indexOf(callback)
          if (index >= 0) listeners.splice(index, 1)
        }
      },
    }
    const emit = key => { for (const callback of listeners.slice()) callback(key) }

    const live = []
    const history = []
    for (let step = 0; step < steps; step += 1) {
      const roll = random()
      if (roll < 0.25 || live.length === 0) {
        live.push(installWrappers(ctx, COMPONENTS, '[stress]'))
        history.push('apply')
      } else if (roll < 0.45) {
        live.splice(Math.floor(random() * live.length), 1)[0]()
        history.push('dispose')
      } else if (roll < 0.65) {
        // 条目重建：全新对象，组件回到官方实现。
        if (random() < 0.5) records.set(FLOW, [{ component: OFFICIAL.flow, options: {} }])
        else {
          records.set(NODE, [
            { component: OFFICIAL.assistant, options: { key: 'assistant-step' } },
            { component: OFFICIAL.tool, options: { key: 'tool-call' } },
          ])
        }
        emit(FLOW)
        emit(NODE)
        history.push('rebuild+emit')
      } else {
        emit(random() < 0.5 ? FLOW : NODE)
        history.push('emit')
      }

      // 活跃期间不变量：任一 owner 存活，每条 entry 都必须仍是插件包裹。
      if (live.length > 0) {
        for (const [id, item, official] of entriesOf(records)) {
          assert.notEqual(item.component, official,
            `round=${round} step=${step} ${id} 活跃期间丢了包裹，操作序列: ${history.join(' → ')}`)
          assert.ok(WRAPPERS.has(item.component),
            `round=${round} step=${step} ${id} 的 component 不是本插件的包裹，操作序列: ${history.join(' → ')}`)
        }
      }
    }

    while (live.length > 0) live.pop()()

    for (const [id, item, official] of entriesOf(records)) {
      if (item.component !== official) {
        leaks += 1
        console.error(`round=${round} ${id} 泄漏（component 未回到官方实现），操作序列: ${history.join(' → ')}`)
        break
      }
    }
  }
  return leaks
}

test('随机状态机：活跃期间不丢包裹、全部销毁后不泄漏（固定种子）', () => {
  // 压测期间 installWrappers 会打印一次 tool-call 诊断，这里静默掉以免刷屏。
  const original = console.info
  console.info = () => {}
  try {
    const leaks = stress(createRandom(20261110), 500, 40)
    assert.equal(leaks, 0, `出现 ${leaks} 轮泄漏`)
  } finally {
    console.info = original
  }
})
