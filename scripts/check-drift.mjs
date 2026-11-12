/**
 * 上游漂移检测。
 *
 * 本插件登记了每个克隆/重实现文件的上游出处（`scripts/upstream-manifest.mjs`
 * 是唯一事实源）。上游一旦改动，克隆会**静默**偏离——P4 的事故就是这样发生的：
 * 接管了一个渲染路径，却没发现它还有别的分支。
 *
 * `spec/upstream.json` 记录了每个来源在克隆时刻的上游内容哈希。本脚本重新
 * 计算并比对，给升级后的第一件事提供一个明确的入口。
 *
 * ## 比较的是完整来源身份
 *
 * 旧实现只比对 `local`：只改一个来源路径、只改 `kind`、或者增删一个来源时，
 * 记录会被判成「仍然一致」，漂移检测静默失效。现在 `local + kind + sources`
 * 三者一起比较（`compareIdentities`）。
 *
 * ## 所有读取失败都显式聚合
 *
 * 记录的包缺项/孤儿、live 版本不可读、来源格式非法、重复的本地文件、文件
 * 不可读、哈希格式错误，都进入报告而不是静默跳过或崩溃。清单自身的非法来源
 * 先经 `validateManifestEntries` 聚合成受控报告（exit 1），不会甩出原始堆栈。
 * 退出码保持既有契约：0 = 无漂移；1 = 有漂移；2 = 找不到上游 checkout 或还
 * 没有记录。
 *
 * 用法：
 *   pnpm drift                               # 自动定位 ../deepseek-harness
 *   pnpm drift -- --upstream <path>          # 指定 checkout
 */
import {
  PACKAGES, ENTRIES, compareIdentities, compareRecordPackages, countIdentityIssues,
  resolveSource, validateManifestEntries,
} from './upstream-manifest.mjs'
import {
  hashFile, readHeadCommit, readPackageVersion, readRecord, resolveCheckout,
} from './upstream-io.mjs'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const record = readRecord()
if (record === null) {
  console.error('还没有 spec/upstream.json。先运行 `pnpm drift:record`。')
  process.exit(2)
}

const checkout = resolveCheckout(process.argv.slice(2))
if (checkout === null) {
  console.log('跳过漂移检测：找不到上游 deepseek-harness checkout。')
  console.log('用 `--upstream <path>` 或环境变量 `DSH_SOURCE_CHECKOUT` 指定，')
  console.log('或把 checkout 放在与本项目同级的 `../deepseek-harness`。')
  process.exit(2)
}

const head = readHeadCommit(checkout)
console.log(`上游 checkout : ${checkout}`)
console.log(`HEAD          : ${head ?? '(未知)'}`)
console.log(`记录时 HEAD   : ${record.commit ?? '(未知)'}`)
if (head !== null && record.commit !== null && record.commit !== undefined && head !== record.commit) {
  console.log('注意：checkout HEAD 与记录时不同，下面逐文件比对才是准确结论。')
}

// ── 清单预检：非法来源必须是受控报告，不能甩出原始堆栈 ─────────────────
const manifestIssues = validateManifestEntries(ENTRIES)
if (manifestIssues.invalid.length > 0) {
  console.log('❌ 清单里有非法的上游来源（漂移检测无法进行）：')
  for (const item of manifestIssues.invalid) console.log(`   ${item.local}（${item.reason}）`)
  console.log('修正 scripts/upstream-manifest.mjs 后重试。')
  process.exit(1)
}

// ── 清单与记录的完整身份（local + kind + sources）──────────────────────
const identity = compareIdentities(ENTRIES, record.files ?? [])

// ── 包版本与记录包完整性 ────────────────────────────────────────────────
const packages = compareRecordPackages(
  record.packages,
  PACKAGES,
  name => readPackageVersion(checkout, name),
)

// ── 逐文件哈希 ──────────────────────────────────────────────────────────
/** 哈希与记录不一致。 */
const drifted = []
/** 上游已删除的文件。 */
const deleted = []
/** 记录里的来源无法解析 / 读取 / 校验。 */
const unreadable = []

for (const file of record.files ?? []) {
  if (!Array.isArray(file?.sources)) {
    unreadable.push({ local: file?.local ?? '(未知)', source: '(缺失)', reason: '记录行没有 sources 数组' })
    continue
  }
  for (const source of file.sources) {
    let resolved
    try {
      resolved = resolveSource(source?.source, checkout)
    } catch (error) {
      unreadable.push({ local: file.local, source: source?.source ?? '(缺失)', reason: error.message })
      continue
    }
    if (source.package !== resolved.pkg) {
      unreadable.push({
        local: file.local,
        source: source.source,
        reason: `记录的包名与来源短名不一致：${String(source.package)} ≠ ${resolved.pkg}`,
      })
      continue
    }
    if (typeof source.sha256 !== 'string' || !/^sha256-[0-9a-f]{64}$/.test(source.sha256)) {
      unreadable.push({
        local: file.local,
        source: source.source,
        reason: `记录的哈希格式错误：${String(source.sha256)}`,
      })
      continue
    }
    if (!existsSync(resolved.path)) {
      deleted.push({ local: file.local, source: source.source })
      continue
    }

    let live
    try {
      live = hashFile(resolved.path)
    } catch (error) {
      unreadable.push({ local: file.local, source: source.source, reason: `读取失败：${error.message}` })
      continue
    }
    if (live !== source.sha256) {
      drifted.push({ local: file.local, kind: file.kind, source: source.source })
    }
  }
}

// ── 报告 ────────────────────────────────────────────────────────────────
const total = (record.files ?? []).reduce((sum, file) => sum + (file.sources?.length ?? 0), 0)
const staleRecord = identity.notRecorded.length > 0
  || identity.orphaned.length > 0
  || identity.changed.length > 0
  || identity.invalidSources.length > 0
  || identity.duplicates.length > 0
  || packages.missing.length > 0
  || packages.orphaned.length > 0
  || packages.stale.length > 0

if (!staleRecord && packages.unreadable.length === 0 && packages.mismatched.length === 0
  && drifted.length === 0 && deleted.length === 0 && unreadable.length === 0) {
  console.log(`\n✅ 无漂移：${total} 个上游来源全部与记录一致。`)
  process.exit(0)
}

console.log('')
if (identity.notRecorded.length > 0) {
  console.log('❌ 清单里有克隆文件未被记录（漂移检测会漏掉它们）：')
  for (const local of identity.notRecorded) console.log(`   ${local}`)
}
if (identity.orphaned.length > 0) {
  console.log('⚠️  记录里有清单已移除的条目：')
  for (const local of identity.orphaned) console.log(`   ${local}`)
}
if (identity.changed.length > 0) {
  console.log('❌ 清单与记录的身份不一致（local + kind + sources）：')
  for (const item of identity.changed) {
    const labels = item.reasons.map((reason) => reason === 'kind' ? 'kind' : 'sources')
    console.log(`   ${item.local}（${labels.join(' + ')}）`)
    console.log(`      记录：${item.recordedKind} ← ${item.recordedSources.join(', ') || '(无来源)'}`)
    console.log(`      清单：${item.kind} ← ${item.sources.join(', ') || '(无来源)'}`)
  }
}
if (identity.invalidSources.length > 0) {
  // 逐条原因在下面的 `unreadable` 报告里；这里只说明记录身份已不可信。
  console.log(`❌ 记录里有 ${identity.invalidSources.length} 条来源格式非法（身份比较判定为不一致）。`)
}
if (identity.duplicates.length > 0) {
  // 重复行不能静默折叠：`new Map` 只保留最后一条时，重复条目会看起来像一条。
  console.log('❌ 清单或记录里出现重复的本地文件（身份无法唯一定位）：')
  for (const item of identity.duplicates) {
    console.log(`   ${item.local}（${item.side === 'manifest' ? '清单' : '记录'}）`)
  }
}
if (packages.missing.length > 0) {
  console.log('❌ 清单声明的包未被记录（漂移检测会漏掉它们的版本）：')
  for (const name of packages.missing) console.log(`   ${name}`)
}
if (packages.orphaned.length > 0) {
  console.log('⚠️  记录里有清单未声明的包：')
  for (const name of packages.orphaned) console.log(`   ${name}`)
}
if (packages.stale.length > 0) {
  console.log('❌ 记录的包版本或源码根已过期：')
  for (const item of packages.stale) console.log(`   ${item.name}（${item.fields.join(', ')}）`)
}
if (packages.unreadable.length > 0) {
  console.log('❌ 上游包版本不可读（缺包或 package.json 损坏）：')
  for (const item of packages.unreadable) console.log(`   ${item.name}（${item.reason}）`)
}
if (packages.mismatched.length > 0) {
  console.log('❌ 上游包版本已变（克隆必须重新对照）：')
  for (const item of packages.mismatched) {
    console.log(`   ${item.name}: ${item.recorded} → ${item.live}`)
  }
}
if (deleted.length > 0) {
  console.log('❌ 上游文件已不存在（可能被重命名或删除）：')
  for (const item of deleted) console.log(`   ${item.source}  ← ${item.local}`)
}
if (unreadable.length > 0) {
  console.log('❌ 记录里的来源无法解析：')
  for (const item of unreadable) console.log(`   ${item.source}（${item.reason}）← ${item.local}`)
}
if (drifted.length > 0) {
  console.log('❌ 上游内容已变：')
  for (const item of drifted) {
    const hint = item.kind === 'verbatim' ? '整份克隆，必须逐行重新对照' : '部分摘取/重实现，复核被摘片段即可'
    console.log(`   ${item.local}`)
    console.log(`      ← ${item.source}`)
    console.log(`      ${hint}`)
  }
}

console.log('')
console.log(`共 ${drifted.length + deleted.length + unreadable.length} 处内容漂移 / ${total} 个来源。`)
if (staleRecord) {
  // 同一个 local 可能同时命中多类问题（例如非法来源既进 changed 又进
  // invalidSources）；逐类相加会重复计数，这里按唯一本地文件统计。
  console.log(`另有 ${countIdentityIssues(identity)} 处清单与记录身份不一致。`)
}
console.log('处理完并确认克隆已对齐后，运行 `pnpm drift:record` 刷新记录。')

// ── 顺带检查 package.json 的 peer 范围是否仍覆盖记录版本 ────────────────
checkPeerRanges()

// 退出码与"有漂移"对齐，这样 `pnpm drift && ...` 能在 CI 里起到门禁作用。
process.exit(1)

/**
 * 检查 `package.json` 的 peerDependencies 是否仍覆盖记录的上游版本。
 *
 * 这条容易漏：克隆已对齐、但 peer 范围还卡在旧 minor 上时，装到新 DSH 会
 * 报 peer 冲突或静默装错版本。
 */
function checkPeerRanges() {
  const packageJsonPath = join(process.cwd(), 'package.json')
  if (!existsSync(packageJsonPath)) return
  let manifest
  try {
    manifest = JSON.parse(readFileSync(packageJsonPath, 'utf8'))
  } catch {
    return
  }
  const peers = manifest.peerDependencies ?? {}
  for (const [name, info] of Object.entries(record.packages ?? {})) {
    const range = peers[name]
    if (range === undefined || typeof info.version !== 'string') continue
    if (!satisfiesSimple(range, info.version)) {
      console.log(`⚠️  ${name} 的 peer 范围 ${range} 可能不覆盖记录版本 ${info.version}。`)
    }
  }
}

/**
 * 极简 semver 范围判断，只支持本仓库实际用到的三种写法：
 * `>=x.y.z-rc.n <x.y+1.0`、`~x.y.z`、精确版本。
 * @param range - 范围字符串。
 * @param version - 待判断版本。
 * @returns 是否可能覆盖（判断不了时返回 true，避免误报）。
 */
function satisfiesSimple(range, version) {
  const [base] = version.split('-')
  const baseParts = base.split('.').map(Number)
  const comparators = range.trim().split(/\s+/)
  for (const comparator of comparators) {
    if (comparator.startsWith('>=')) {
      const bound = comparator.slice(2).split('-')[0].split('.').map(Number)
      if (compare(baseParts, bound) < 0) return false
    } else if (comparator.startsWith('<')) {
      const bound = comparator.slice(1).split('-')[0].split('.').map(Number)
      if (compare(baseParts, bound) >= 0) return false
    } else if (comparator.startsWith('~')) {
      const bound = comparator.slice(1).split('-')[0].split('.').map(Number)
      if (baseParts[0] !== bound[0] || baseParts[1] !== bound[1]) return false
    } else if (/^\d/.test(comparator)) {
      if (comparator !== base) return false
    }
  }
  return true
}

/**
 * 按段比较两个版本号。
 * @param left - 版本段。
 * @param right - 版本段。
 * @returns 负数 / 0 / 正数。
 */
function compare(left, right) {
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const a = left[index] ?? 0
    const b = right[index] ?? 0
    if (a !== b) return a - b
  }
  return 0
}
