/**
 * 设置写入的乐观投影与官方对账。
 *
 * ## 权威只有一份
 *
 * 官方 `ConfigFormController`（`ui-settings/src/client/config-form.ts`）已经实现了
 * 完整的一致语义：
 *
 *  - **串行 queue**：写入按调用顺序逐个执行，不会并发乱序；
 *  - **writeGeneration**：每次写入递增，只有「最新一次写入」的结算可以发布到镜像；
 *  - **recover**：Host 明确拒绝时重新读取 Host 真值；但**被更新写入取代**的失败
 *    不 recover（交给后来者），否则旧快照会覆盖新写入；
 *  - 传输失败直接 reject（官方**不做** recovery，也不会再发一次「下一次通知」）。
 *
 * 因此插件侧**不允许**再维护第二份整份快照回滚：那会
 *  1. 把**别的字段**已经成功的写入一起覆盖回旧值（A 失败时连 B 的成功一起回滚）；
 *  2. 与官方 recovery 竞争，最终值取决于谁后到。
 *
 * 但传输异常这条路径上官方没有对账者，乐观值会无界领先 Host。因此
 * `setAutoExpandSetting` 在写入未被接受时，从 form 的**当前权威快照**对账一次
 * （不是 previous 快照，也不是 per-field 回滚），并用单调递增的 `writeSeq`
 * 守住：只有「最新一次本地写入」的结算才有权对账，过期失败绝不覆盖更新的
 * 乐观值。
 *
 * 本文件因此钉住三条契约：
 *  - 纯 `writeOptimistic`：只做「立即投影」，拒绝/抛错都不回滚；
 *  - 传输失败：由 `settings.ts` 的 `syncFrom(form)` 立即对账，不依赖未来的官方通知；
 *  - 过期失败：seq 落后时不得对账（否则会覆盖 B 的乐观值）。
 *
 * ## 为什么用 stateful fake form
 *
 * 只断言「set 返回 false」无法区分「插件回滚」与「官方 recover」——两者都会
 * 让快照变回旧值。这里的 fake form 按官方实现模拟 queue / writeGeneration /
 * recover / 订阅通知，于是**快照序列**能直接暴露第二份回滚：旧实现会在 B 的
 * 乐观值之后插入一份 A 的整份旧快照。
 *
 * ## 为什么要给 `@deepseek-ai/dsh-client-store` 打桩
 *
 * 该包把 `zustand` 声明为 devDependency（发布产物直接 `import 'zustand/vanilla'`），
 * 本仓库的 devDependency 安装里没有它，Node 加载 `settings.ts` 会 ERR_MODULE_NOT_FOUND。
 * 桩只实现本测试用到的快照语义（getSnapshot / set / update / subscribe，写入即通知），
 * 与官方实现一致；被测试的是 `settings.ts` / `settings-write.ts` 自身。
 */
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { writeOptimistic } from '../src/client/settings-write.ts'

/** `@deepseek-ai/dsh-client-store` 的最小快照实现（与官方 set/update 语义一致）。 */
const storeStub = `
export function createSnapshotStore(initial) {
  let value = initial
  const listeners = new Set()
  const notify = () => {
    for (const listener of [...listeners]) listener()
  }
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next) {
      value = next
      notify()
    },
    update(mutator) {
      const draft = { ...value }
      mutator(draft)
      value = draft
      notify()
    },
  }
}
export function defineStore() {
  return {}
}
`

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-client-store') {
      return { url: `data:text/javascript,${encodeURIComponent(storeStub)}`, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

const {
  DEFAULT_SETTINGS, attachSettingsForm, setAutoExpandSetting, settingsSource,
} = await import('../src/client/settings.ts')

/** 构造一个可观察的假 store（纯 `writeOptimistic` 用）。 */
function fakeStore(initial) {
  let value = initial
  const sets = []
  return {
    getSnapshot: () => value,
    set: (next) => { value = next; sets.push(next) },
    /** 记录到的所有写入（用于断言"没有写"）。 */
    sets,
  }
}

/** 构造一个可控的假表单（不模拟 recovery，只返回结果）。 */
function fakeForm(behavior) {
  const calls = []
  return {
    calls,
    set: async (field, value) => {
      calls.push({ field, value })
      if (behavior === 'reject') throw new Error('rpc failed')
      return behavior !== 'refuse'
    },
  }
}

/**
 * 有状态的假 `ConfigForm`，按官方 `ConfigFormController` 的契约实现。
 *
 * @param initial - Host 文档里的初始 section。
 * @param plans - 每次写入的结局；省略时默认接受。
 *   `{ ok: false }` = Host 拒绝（官方会 recover）；
 *   `{ ok: true }` = 接受；
 *   `{ throw: error }` = 传输失败（官方不会 recover，直接 reject）。
 * @returns 表单、写入记录与外部同步入口。
 */
function statefulForm(initial, plans = []) {
  let host = { ...initial }
  let revision = 1
  let generation = 0
  let tail = Promise.resolve()
  const listeners = new Set()
  const outcomes = [...plans]
  const writes = []

  /** 官方镜像快照的形状（本插件只读 `value`）。 */
  function snapshot() {
    return {
      status: 'ready',
      value: { ...host },
      base: undefined,
      user: undefined,
      revision,
      writable: true,
    }
  }

  let current = snapshot()

  /** 发布一次快照替换（官方的 derive → store.update）。 */
  function notify() {
    current = snapshot()
    for (const listener of [...listeners]) listener()
  }

  const form = {
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(field, value) {
      writes.push({ field, value })
      return form.mutate([{ op: 'set', path: [field], value }])
    },
    mutate(ops) {
      const myGeneration = ++generation
      const task = tail.then(async () => {
        const outcome = outcomes.shift() ?? { ok: true }
        if (outcome.throw !== undefined) throw outcome.throw
        if (!outcome.ok) {
          // 官方 recover：被更新写入取代的失败不恢复（交给后来者）。
          if (myGeneration !== generation) return false
          notify()
          return false
        }
        // 接受：写入落到 Host 真值上。
        for (const op of ops) {
          if (op.op === 'set') host = { ...host, [op.path[0]]: op.value }
        }
        revision += 1
        // 官方只把**最新一次**写入的结算折进镜像；被取代的成功不发布。
        if (myGeneration === generation) notify()
        return true
      })
      // 队列尾保持 fulfilled：一次失败不能卡住后续写入。
      tail = task.then(() => {}, () => {})
      return task
    },
  }

  return {
    form,
    writes,
    /** 模拟 Host 文档被外部修改（另一端写入 / 官方 recovery 读到的新值）。 */
    applyExternal(patch) {
      host = { ...host, ...patch }
      revision += 1
      notify()
    },
  }
}

/** 把模块级 `settingsSource` 复位到默认值，并断开上一次接管。 */
function resetSettings() {
  const { form } = statefulForm({ ...DEFAULT_SETTINGS })
  attachSettingsForm(form)()
}

/**
 * 记录 `settingsSource` 的每一次快照替换，并在用例结束时退订。
 * @param t - Node test context（用于注册 cleanup）。
 * @returns 快照序列（首项是当前值）。
 */
function recordSnapshots(t) {
  const snapshots = [settingsSource.getSnapshot()]
  const unsubscribe = settingsSource.subscribe(() => {
    snapshots.push(settingsSource.getSnapshot())
  })
  t.after(unsubscribe)
  return { snapshots }
}

// ── 纯 writeOptimistic：只负责立即投影 ──────────────────────────────────

test('正常写入：先乐观更新，Host 接受后保持', async () => {
  const store = fakeStore({ a: true, b: false })
  const form = fakeForm('accept')
  const accepted = await writeOptimistic(store, form, 'a', false)
  assert.equal(accepted, true)
  assert.deepEqual(store.getSnapshot(), { a: false, b: false })
  assert.deepEqual(form.calls, [{ field: 'a', value: false }])
})

test('值未变化：不写 Host、不动本地状态', async () => {
  const store = fakeStore({ a: true, b: false })
  const form = fakeForm('accept')
  const accepted = await writeOptimistic(store, form, 'a', true)
  assert.equal(accepted, true)
  assert.equal(store.sets.length, 0, '本地快照不应被替换')
  assert.equal(form.calls.length, 0, '不应发起写入')
})

test('没有写入通道：不改本地状态', async () => {
  const store = fakeStore({ a: true, b: false })
  const accepted = await writeOptimistic(store, undefined, 'a', false)
  assert.equal(accepted, false)
  assert.deepEqual(store.getSnapshot(), { a: true, b: false }, '快照必须原样不动')
  assert.equal(store.sets.length, 0, '一次 set 都不该发生')
})

test('Host 拒绝：保留乐观投影，不写第二份整份回滚', async () => {
  // 回滚由官方 recovery 负责；插件再写一次旧快照会覆盖别的字段的新值。
  const store = fakeStore({ a: true, b: false })
  const accepted = await writeOptimistic(store, fakeForm('refuse'), 'a', false)
  assert.equal(accepted, false)
  assert.deepEqual(store.getSnapshot(), { a: false, b: false }, '拒绝后仍保持投影，等官方对账')
  assert.equal(store.sets.length, 1, '只允许一次乐观写入，不允许回滚写入')
})

test('写入抛错：不抛出、也不自行回滚（对账由 settings.ts 的 syncFrom 负责）', async () => {
  const store = fakeStore({ a: true, b: false })
  // 调用方是 `void setAutoExpandSetting(...)`，抛出会变成未捕获 rejection。
  // 纯函数只负责「立即投影」：它没有 form 快照可读，也不许写第二份旧快照；
  // 权威对账由 `setAutoExpandSetting` 在本函数返回 false 后调用 `syncFrom(form)` 完成。
  const accepted = await writeOptimistic(store, fakeForm('reject'), 'a', false)
  assert.equal(accepted, false)
  assert.deepEqual(store.getSnapshot(), { a: false, b: false }, '纯投影保持，回滚不属于这里')
  assert.equal(store.sets.length, 1)
})

test('多字段快照：只改目标字段，其余原样保留', async () => {
  const store = fakeStore({ groupAutoExpand: true, reasoningAutoExpand: true })
  await writeOptimistic(store, fakeForm('accept'), 'reasoningAutoExpand', false)
  assert.deepEqual(store.getSnapshot(), { groupAutoExpand: true, reasoningAutoExpand: false })
})

// ── 接到真实 settingsSource：form 快照是唯一权威 ──────────────────────

test('Host 拒绝：只投影一次，由官方 recovery 对账回 Host 真值', async (t) => {
  resetSettings()
  const { form } = statefulForm(
    { groupAutoExpand: true, reasoningAutoExpand: true, toolAutoExpand: true },
    [{ ok: false }],
  )
  attachSettingsForm(form)
  const { snapshots } = recordSnapshots(t)

  const accepted = await setAutoExpandSetting('groupAutoExpand', false)

  assert.equal(accepted, false)
  assert.equal(snapshots.length, 3,
    '只允许「初始 + 乐观投影 + 官方对账」三次快照，拒绝后的 syncFrom 必须是 no-op')
  assert.equal(snapshots[1].groupAutoExpand, false, '先乐观投影')
  assert.equal(snapshots[2].groupAutoExpand, true, '官方 recovery 必须对账回 Host 真值')
  assert.equal(settingsSource.getSnapshot().groupAutoExpand, true)
})

test('A 延迟失败、B 成功：A 的旧快照不得覆盖 B 的乐观值与成功值', async (t) => {
  resetSettings()
  const { form } = statefulForm(
    { groupAutoExpand: true, reasoningAutoExpand: true, toolAutoExpand: true },
    [{ ok: false }, { ok: true }],
  )
  attachSettingsForm(form)
  const { snapshots } = recordSnapshots(t)

  // 两次写入都在队列里：A 先被 Host 拒绝，B 随后成功。
  const first = setAutoExpandSetting('groupAutoExpand', false)
  const second = setAutoExpandSetting('reasoningAutoExpand', false)
  await Promise.all([first, second])

  const projected = snapshots.findIndex(snapshot => snapshot.reasoningAutoExpand === false)
  assert.ok(projected >= 0, 'B 必须被乐观投影')
  const afterProjection = snapshots.slice(projected + 1)
  assert.equal(
    afterProjection.some(snapshot => snapshot.reasoningAutoExpand === true),
    false,
    'B 投影之后不允许再出现 reasoningAutoExpand=true 的旧快照（整份 previous 回滚的指纹）',
  )
  assert.equal(settingsSource.getSnapshot().groupAutoExpand, true, 'A 被拒绝，值回到 Host 真值')
  assert.equal(settingsSource.getSnapshot().reasoningAutoExpand, false, 'B 成功值必须保留')
})

test('传输失败：立即从 form 当前快照对账，不等待未来的官方通知', async (t) => {
  resetSettings()
  const { form } = statefulForm(
    { groupAutoExpand: true, reasoningAutoExpand: true, toolAutoExpand: true },
    [{ throw: new Error('rpc failed') }],
  )
  attachSettingsForm(form)
  const { snapshots } = recordSnapshots(t)

  // 官方对传输失败不做 recovery，也**不会**再发一次通知：必须由插件从 form
  // 的当前权威快照（Host 真值 true）对账，否则本地会无界领先 Host。
  assert.equal(await setAutoExpandSetting('groupAutoExpand', false), false)

  assert.equal(snapshots.length, 3, '初始 + 乐观投影 + 插件对账，恰好三次')
  assert.equal(snapshots[1].groupAutoExpand, false, '先乐观投影')
  assert.equal(snapshots[2].groupAutoExpand, true, '随后从 form 快照对账回 Host 真值')
  assert.equal(settingsSource.getSnapshot().groupAutoExpand, true, '不得停在领先 Host 的值上')
})

test('传输失败后 B 成功：过期失败不得覆盖 B 的乐观值与成功值', async (t) => {
  resetSettings()
  const { form } = statefulForm(
    { groupAutoExpand: true, reasoningAutoExpand: true, toolAutoExpand: true },
    [{ throw: new Error('rpc failed') }, { ok: true }],
  )
  attachSettingsForm(form)
  const { snapshots } = recordSnapshots(t)

  // 串行 queue：A 先失败（传输异常），B 随后成功。A 的结算发生在 B 的乐观
  // 投影之后；若 A 失败时无条件下对账，就会用 form 的旧快照覆盖 B 的乐观值。
  const first = setAutoExpandSetting('groupAutoExpand', false)
  const second = setAutoExpandSetting('reasoningAutoExpand', false)
  await Promise.all([first, second])

  const projected = snapshots.findIndex(snapshot => snapshot.reasoningAutoExpand === false)
  assert.ok(projected >= 0, 'B 必须被乐观投影')
  assert.equal(
    snapshots.slice(projected + 1).some(snapshot => snapshot.reasoningAutoExpand === true),
    false,
    'B 投影之后不允许出现 A 的过期对账快照（会覆盖 B 的值）',
  )
  assert.equal(settingsSource.getSnapshot().groupAutoExpand, true, 'A 传输失败，值回到 Host 真值')
  assert.equal(settingsSource.getSnapshot().reasoningAutoExpand, false, 'B 的成功值必须保留')
})

test('外部同步：Host 值变化直接跟随，且不为未变化字段制造快照', (t) => {
  resetSettings()
  const { form, applyExternal } = statefulForm({ groupAutoExpand: true }, [])
  attachSettingsForm(form)
  const { snapshots } = recordSnapshots(t)

  applyExternal({ groupAutoExpand: false, toolAutoExpand: false })

  assert.equal(snapshots.length, 2, '一次外部变化只产生一次快照替换')
  assert.equal(snapshots[1].groupAutoExpand, false)
  assert.equal(snapshots[1].toolAutoExpand, false)
  assert.equal(snapshots[1].reasoningAutoExpand, true, '未涉及的字段回落到默认值')
})

test('同一字段：拒绝后重试仍能写入并生效', async () => {
  resetSettings()
  const { form, writes } = statefulForm({ groupAutoExpand: true }, [{ ok: false }, { ok: true }])
  attachSettingsForm(form)

  assert.equal(await setAutoExpandSetting('groupAutoExpand', false), false)
  assert.equal(settingsSource.getSnapshot().groupAutoExpand, true, '拒绝后回到 Host 值')

  assert.equal(await setAutoExpandSetting('groupAutoExpand', false), true, '重试必须真的写 Host')
  assert.equal(settingsSource.getSnapshot().groupAutoExpand, false)
  assert.equal(writes.length, 2)
})

test('form 替换：旧表单的订阅与写入都不再生效', async () => {
  resetSettings()
  const first = statefulForm({ groupAutoExpand: true }, [])
  const disposeFirst = attachSettingsForm(first.form)

  const second = statefulForm({ groupAutoExpand: false }, [])
  attachSettingsForm(second.form)
  // 旧 scope 随后销毁：不能把新接管一起撤掉。
  disposeFirst()

  assert.equal(settingsSource.getSnapshot().groupAutoExpand, false, '新表单接管后立刻对齐')

  first.applyExternal({ groupAutoExpand: true })
  assert.equal(settingsSource.getSnapshot().groupAutoExpand, false, '旧表单的订阅必须已释放')

  assert.equal(await setAutoExpandSetting('groupAutoExpand', true), true)
  assert.deepEqual(second.writes, [{ field: 'groupAutoExpand', value: true }], '写入必须走新表单')
  assert.equal(first.writes.length, 0, '旧表单不应再收到写入')
  assert.equal(settingsSource.getSnapshot().groupAutoExpand, true)
})
