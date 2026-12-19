/**
 * 设置写入的乐观投影。
 *
 * 单独成模块的理由和 `scroll-align.ts` 一样：它是有分支的纯逻辑，必须能被
 * `tests/settings-write.spec.mjs` 直接断言。真机上的表现差异很微妙——
 * 开关看起来切换了但重启又变回去，是最难发现的一类缺陷。
 *
 * ## 写入权威只有一份
 *
 * 官方 `ConfigFormController`（`ui-settings/src/client/config-form.ts`）已经实现了
 * 完整的一致语义：
 *
 *  - **串行 queue**：写入按调用顺序逐个执行；
 *  - **writeGeneration**：每次写入递增，只有最新一次写入的结算能发布到镜像；
 *  - **recover**：Host 明确拒绝时重新读取 Host 真值并通知订阅者；被更新写入
 *    取代的失败不 recover，交给后来者；
 *  - 传输失败直接 reject（官方**不做** recovery，也**不会**再发一次通知）。
 *
 * 因此插件**不能再回滚一次整份快照**——那是第二份权威：
 *
 *  1. 它会把**别的字段**已经成功的写入一起覆盖回旧值：A 失败时，B 的成功被
 *     整份 `previous` 抹掉，订阅者看到一次错误快照（甚至可能停在错误值上）；
 *  2. 它与官方 recovery 竞争，最终值取决于谁后到。
 *
 * 本函数只负责「立即投影」这一件事：把用户的选择同步到本地快照，然后交给
 * `form.set`。Host 拒绝由官方 recovery 与订阅对账；传输失败没有官方对账者，
 * 由调用方（`settings.ts` 的 `setAutoExpandSetting`）在本函数返回 false 后
 * 从 form 的当前权威快照 `syncFrom(form)` 对账一次，并用本地写入序号保证
 * 只有最新一次写入的失败才会对账。
 */

/** 可观察、可写入的快照存储（`SnapshotStore` 的最小形状）。 */
export interface OptimisticStore<Snapshot extends object> {
  /** @returns 当前快照。 */
  getSnapshot(): Snapshot
  /** @param next - 新快照。 */
  set(next: Snapshot): void
}

/** 可写入的配置表单（`ConfigForm.set` 的最小形状）。 */
export interface OptimisticForm {
  /**
   * @param field - 字段名。
   * @param value - 新值。
   * @returns Host 是否接受（拒绝或跳过时返回 false；传输失败时 reject）。
   */
  set(field: string, value: unknown): Promise<boolean>
}

/**
 * 乐观写入一个开关。
 *
 * 三条规则，缺一条都会留下"显示与实际不一致"或"互相覆盖"的窗口：
 *
 *  1. **没有写入通道就不改本地状态**。否则开关视觉上切换了、Host 从未收到
 *     写入，重启后变回去。
 *  2. **只投影一次**。乐观值通过 `set` 同步到快照后，不再写第二次——
 *     拒绝/抛错都不回滚；Host 拒绝由官方 recovery 对账，传输失败由调用方
 *     的 `syncFrom(form)` 对账。
 *  3. **传输失败不抛出**。调用方是 `void setAutoExpandSetting(...)`，抛出会
 *     变成未捕获的 promise rejection。
 *
 * 已知边界：官方对**传输失败**不做 recovery，也不会再发一次通知。插件不再
 * 用第二次回滚掩盖它，而是在本函数返回 false 后立刻从 form 的当前快照
 * 对账（见 `setAutoExpandSetting`），因此不存在「等下一次通知」的无界窗口。
 *
 * @param store - 本地快照存储。
 * @param form - 官方配置表单；`undefined` 表示没有写入通道。
 * @param field - 字段名。
 * @param value - 目标值。
 * @returns 写入是否被接受（无变化时也算接受）。
 */
export async function writeOptimistic<Snapshot extends object, Field extends keyof Snapshot>(
  store: OptimisticStore<Snapshot>,
  form: OptimisticForm | undefined,
  field: Field,
  value: Snapshot[Field],
): Promise<boolean> {
  const previous = store.getSnapshot()
  if (previous[field] === value) return true
  if (form === undefined) return false

  store.set({ ...previous, [field]: value })
  try {
    return await form.set(String(field), value)
  } catch {
    // 传输失败：官方 form 不会 recover。这里既不伪装成"已接受"，也不自行
    // 回滚（那是第二份权威）；保持投影并返回 false，由调用方从 form 的当前
    // 快照对账。
    return false
  }
}
