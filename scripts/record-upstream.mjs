/**
 * 生成/刷新 `spec/upstream.json`。
 *
 * 只在**人工确认克隆与上游已对齐**之后运行。它记录每个克隆文件在上游 checkout
 * 里的内容哈希；`check-drift.mjs` 之后靠这些哈希判断上游是否变了。
 *
 * ## 受控升级
 *
 * 记录里的包版本必须与 `scripts/upstream-manifest.mjs` 的 `PACKAGES` 期望
 * 版本一致。上游升级时如果直接写记录，peer 范围还卡在旧 minor 上，装到新
 * DSH 会 peer 冲突或静默装错版本。因此版本错配**在写文件之前**失败：
 * 维护者必须先显式更新期望版本，再运行本脚本——这条入口保留，但不能被
 * 「顺手 record 一下」绕过。
 *
 * ## HEAD 必须是真实 commit
 *
 * 用 `git rev-parse` 取 HEAD，支持 linked worktree / packed refs。取不到时
 * **失败**而不是回落到固定的历史 commit：那会在记录里写下一个并不存在的
 * 「上游版本」，漂移检测从此失去意义。
 *
 * 用法：
 *   pnpm drift:record                       # 自动定位 ../deepseek-harness
 *   pnpm drift:record -- --upstream <path>  # 指定 checkout
 */
import { existsSync } from 'node:fs'
import { ENTRIES, PACKAGES, resolveSource } from './upstream-manifest.mjs'
import {
  hashFile, readHeadCommit, readPackageVersion, resolveCheckout, writeRecord,
} from './upstream-io.mjs'

let checkout
try {
  checkout = resolveCheckout(process.argv.slice(2))
} catch (error) {
  console.error(`❌ ${error.message}`)
  process.exit(2)
}
if (checkout === null) {
  console.error('找不到上游 deepseek-harness checkout。')
  console.error('用 `--upstream <path>` 或环境变量 `DSH_SOURCE_CHECKOUT` 指定，')
  console.error('或把 checkout 放在与本项目同级的 `../deepseek-harness`。')
  process.exit(2)
}

const head = readHeadCommit(checkout)
if (head === null) {
  console.error('❌ 无法获取上游 HEAD（`git rev-parse --verify HEAD` 失败）。')
  console.error('   记录必须绑定真实 commit；不会回落到固定历史 commit。')
  process.exit(1)
}

// ── 版本门禁：先收集全部错配，存在时不写文件 ──────────────────────────
const packages = {}
const versionIssues = []
for (const name of Object.keys(PACKAGES)) {
  const info = PACKAGES[name]
  const live = readPackageVersion(checkout, name)
  packages[name] = {
    version: live,
    recorded: info.version,
    sourceRoot: info.sourceRoot,
  }
  if (typeof live !== 'string' || live === '') {
    versionIssues.push({ name, reason: '版本不可读（缺 package.json 或 JSON 损坏）' })
  } else if (live !== info.version) {
    versionIssues.push({ name, reason: `版本错配：期望 ${info.version}，实际 ${live}` })
  }
}
if (versionIssues.length > 0) {
  console.error('❌ 上游包版本与清单期望不一致，拒绝写入记录：')
  for (const item of versionIssues) console.error(`   ${item.name}（${item.reason}）`)
  console.error('如确认升级，请先显式更新 scripts/upstream-manifest.mjs 的 PACKAGES 版本。')
  process.exit(1)
}

// ── 收集来源哈希 ───────────────────────────────────────────────────────
const files = []
const missing = []
for (const entry of ENTRIES) {
  const sources = []
  for (const source of entry.sources) {
    const { pkg, path } = resolveSource(source, checkout)
    if (!existsSync(path)) {
      missing.push(`${source}  ← ${entry.local}`)
      continue
    }
    sources.push({ source, package: pkg, sha256: hashFile(path) })
  }
  if (sources.length === 0) continue
  files.push({ local: entry.local, kind: entry.kind, sources })
}

if (missing.length > 0) {
  console.error('以下上游来源不存在，清单可能已过期：')
  for (const item of missing) console.error(`  ✗ ${item}`)
  process.exit(1)
}

const sourceCount = files.reduce((sum, file) => sum + file.sources.length, 0)
try {
  writeRecord({
    $comment: '由 `pnpm drift:record` 生成。记录每个克隆文件在上游 checkout 里的内容哈希。',
    commit: head,
    generatedAt: new Date().toISOString(),
    packages,
    files,
  })
} catch (error) {
  console.error(`❌ ${error.message}`)
  process.exit(1)
}

console.log('已写入 spec/upstream.json')
console.log(`  上游 checkout : ${checkout}`)
console.log(`  HEAD          : ${head}`)
console.log(`  记录文件数    : ${files.length}`)
console.log(`  来源数        : ${sourceCount}`)
for (const [name, info] of Object.entries(packages)) {
  const mark = info.version === info.recorded ? '✓' : '✗'
  console.log(`  ${mark} ${name} ${info.version ?? '(未知)'}（清单记录 ${info.recorded}）`)
}
