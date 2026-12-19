/**
 * 漂移/记录脚本的端到端行为测试。
 *
 * 这些用例直接运行真实的 `record-upstream.mjs` / `check-drift.mjs`，因为需要
 * 钉死的是**进程退出码**与「写文件之前失败」这类可观察行为：
 *
 *  - 版本错配、live 版本不可读、HEAD 不可得都必须在写记录之前以 exit 1 失败，
 *    且旧记录原样保留（受控升级入口：维护者先显式更新 PACKAGES 期望版本）。
 *  - 损坏记录必须 exit 1（受控报告），缺失记录保持 exit 2（既有契约）。
 *  - 显式 `--upstream` 失败时不得回退环境变量；缺值必须显式报错。
 *  - clean 与 dirty 两条路径都检查 live peer 范围，并纳入退出码。
 *
 * 每个用例在临时目录里复制 `scripts/` 并造一份带真实 git HEAD 的 checkout，
 * 不触碰仓库自身的 `spec/upstream.json`。
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { ENTRIES, PACKAGES, resolveSource } from '../scripts/upstream-manifest.mjs'
import { PROJECT_ROOT } from '../scripts/upstream-io.mjs'

/** 本文件创建的临时目录，测试结束后统一清理。 */
const tempDirs = []

/** 全量 checkout 模板（含真实 git 历史），各用例复制后使用。 */
let checkoutTemplate

/**
 * 建一个临时目录。
 * @param prefix - 目录名前缀。
 * @returns 绝对路径。
 */
function makeTempDir(prefix) {
  const directory = mkdtempSync(join(tmpdir(), `dsh-drift-${prefix}-`))
  tempDirs.push(directory)
  return directory
}

/**
 * 运行 git 并断言成功。
 * @param args - git 参数。
 * @param cwd - 工作目录。
 * @returns 标准输出（已 trim）。
 */
function git(args, cwd) {
  const result = spawnSync('git', [
    '-c', 'user.name=dsh-test', '-c', 'user.email=dsh-test@example.invalid', ...args,
  ], { cwd, encoding: 'utf8' })
  assert.equal(result.status, 0, `git ${args.join(' ')} 失败：${result.stderr}`)
  return result.stdout.trim()
}

/**
 * 建一个含全部清单来源、包版本与真实 HEAD 的 checkout 模板。
 * @returns checkout 根目录。
 */
function buildCheckoutTemplate() {
  const checkout = makeTempDir('template')
  const sources = new Set(ENTRIES.flatMap(entry => entry.sources))
  for (const source of sources) {
    const { path } = resolveSource(source, checkout)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `// upstream fixture: ${source}\n`, 'utf8')
  }
  for (const [name, info] of Object.entries(PACKAGES)) {
    const sourceRoot = join(checkout, info.sourceRoot)
    mkdirSync(sourceRoot, { recursive: true })
    writeFileSync(join(sourceRoot, 'package.json'),
      `${JSON.stringify({ name, version: info.version }, null, 2)}\n`, 'utf8')
  }
  git(['init', '-q'], checkout)
  git(['add', '-A'], checkout)
  git(['commit', '-q', '-m', 'upstream fixture'], checkout)
  return checkout
}

/**
 * 复制一份 checkout 模板。
 * @returns 新 checkout 根目录。
 */
function copyCheckout() {
  const parent = makeTempDir('checkout-copy')
  const checkout = join(parent, 'checkout')
  cpSync(checkoutTemplate, checkout, { recursive: true })
  return checkout
}

/**
 * 建一个临时项目：复制 scripts/、写 package.json 与空 spec/。
 * @param peerOverrides - 覆盖的 peerDependencies。
 * @returns 项目根目录。
 */
function createProject(peerOverrides = null) {
  const project = makeTempDir('project')
  cpSync(join(PROJECT_ROOT, 'scripts'), join(project, 'scripts'), { recursive: true })
  mkdirSync(join(project, 'spec'))
  const manifest = JSON.parse(readFileSync(join(PROJECT_ROOT, 'package.json'), 'utf8'))
  if (peerOverrides !== null) {
    manifest.peerDependencies = { ...manifest.peerDependencies, ...peerOverrides }
  }
  writeFileSync(join(project, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  return project
}

/**
 * 覆盖项目的 peerDependencies（不改变其余字段）。
 * @param project - 项目根目录。
 * @param peers - peer 覆盖项。
 */
function setPeers(project, peers) {
  const path = join(project, 'package.json')
  const manifest = JSON.parse(readFileSync(path, 'utf8'))
  manifest.peerDependencies = { ...manifest.peerDependencies, ...peers }
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
}

/**
 * 写入记录文件。
 * @param project - 项目根目录。
 * @param value - 任意 JSON 值。
 */
function writeRecordFile(project, value) {
  writeFileSync(join(project, 'spec', 'upstream.json'),
    typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

/**
 * 读取记录文件。
 * @param project - 项目根目录。
 * @returns 解析后的记录。
 */
function readRecordFile(project) {
  return JSON.parse(readFileSync(join(project, 'spec', 'upstream.json'), 'utf8'))
}

/**
 * 在临时项目里运行脚本。
 * @param project - 项目根目录。
 * @param script - 脚本文件名。
 * @param args - 参数。
 * @param extraEnv - 附加环境变量。
 * @returns 退出码与输出。
 */
function runScript(project, script, args, extraEnv = {}) {
  const env = { ...process.env }
  delete env.DSH_SOURCE_CHECKOUT
  Object.assign(env, extraEnv)
  const result = spawnSync(process.execPath, [join(project, 'scripts', script), ...args], {
    cwd: project,
    encoding: 'utf8',
    env,
  })
  return { code: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

/**
 * 用受控 record 流程生成一份一致的项目（可选覆盖 peer 范围）。
 * @param checkout - 上游 checkout。
 * @param peers - peer 覆盖项。
 * @returns 项目根目录。
 */
function recordProject(checkout, peers = null) {
  const project = createProject(peers)
  const result = runScript(project, 'record-upstream.mjs', ['--upstream', checkout])
  assert.equal(result.code, 0, `受控 record 应成功：${result.stderr}`)
  return project
}

before(() => {
  checkoutTemplate = buildCheckoutTemplate()
})

after(() => {
  for (const directory of tempDirs) rmSync(directory, { recursive: true, force: true })
})

// ── record-upstream：受控记录 ─────────────────────────────────────────

test('受控 record 写入 64 个文件 / 80 个来源 / 12 个包', () => {
  const checkout = copyCheckout()
  const project = createProject()
  const result = runScript(project, 'record-upstream.mjs', ['--upstream', checkout])
  assert.equal(result.code, 0, result.stderr)

  const written = readRecordFile(project)
  assert.equal(written.files.length, 64, '行级披露补齐后清单应为 64 个本地文件')
  const sourceCount = written.files.reduce((sum, file) => sum + file.sources.length, 0)
  assert.equal(sourceCount, 80, '行级披露补齐后清单应为 80 条来源')
  assert.equal(Object.keys(written.packages).length, 12, '应记录 12 个上游包')
  assert.equal(written.commit, git(['rev-parse', 'HEAD'], checkout).slice(0, 10),
    '记录的 commit 必须是 checkout 的真实 HEAD')
  for (const [name, info] of Object.entries(PACKAGES)) {
    assert.equal(written.packages[name].version, info.version, `${name} 的 live 版本`)
    assert.equal(written.packages[name].recorded, info.version, `${name} 的期望版本`)
    assert.equal(written.packages[name].sourceRoot, info.sourceRoot, `${name} 的源码根`)
  }
  assert.deepEqual(readdirSync(join(project, 'spec')), ['upstream.json'],
    '原子写入不得遗留临时文件')
})

test('版本错配在写文件之前失败并保留旧记录', () => {
  const checkout = copyCheckout()
  const name = '@deepseek-ai/dsh-client-ui-chat'
  writeFileSync(join(checkout, PACKAGES[name].sourceRoot, 'package.json'),
    `${JSON.stringify({ name, version: '0.2.2-rc.9' }, null, 2)}\n`, 'utf8')
  const project = createProject()
  writeRecordFile(project, { old: true })

  const result = runScript(project, 'record-upstream.mjs', ['--upstream', checkout])
  assert.equal(result.code, 1, '版本错配必须失败')
  assert.match(result.stderr, /上游包版本与清单期望不一致/)
  assert.match(result.stderr, /0\.2\.2-rc\.9/)
  assert.doesNotMatch(result.stderr, /以下上游来源不存在/,
    '版本检查必须在收集/写入来源之前完成')
  assert.deepEqual(readRecordFile(project), { old: true }, '失败时不得改写旧记录')
})

test('live 版本不可读在写文件之前失败', () => {
  const checkout = copyCheckout()
  const name = '@deepseek-ai/dsh-client-locale'
  rmSync(join(checkout, PACKAGES[name].sourceRoot, 'package.json'))
  const project = createProject()
  writeRecordFile(project, { old: true })

  const result = runScript(project, 'record-upstream.mjs', ['--upstream', checkout])
  assert.equal(result.code, 1)
  assert.match(result.stderr, /版本不可读/)
  assert.deepEqual(readRecordFile(project), { old: true })
})

test('无法获取 HEAD 时失败，不回退固定历史 commit', () => {
  const checkout = copyCheckout()
  rmSync(join(checkout, '.git'), { recursive: true, force: true })
  const project = createProject()
  writeRecordFile(project, { old: true })

  const result = runScript(project, 'record-upstream.mjs', ['--upstream', checkout])
  assert.equal(result.code, 1, 'HEAD 不可得必须失败而不是回退 UPSTREAM_COMMIT')
  assert.match(result.stderr, /无法获取上游 HEAD/)
  assert.deepEqual(readRecordFile(project), { old: true })
})

test('写入失败保留旧目标且不遗留临时文件', () => {
  const checkout = copyCheckout()
  const project = createProject()
  // 目标是目录：rename 必然失败，用来验证「临时文件 + rename」的失败清理。
  mkdirSync(join(project, 'spec', 'upstream.json'))

  const result = runScript(project, 'record-upstream.mjs', ['--upstream', checkout])
  assert.equal(result.code, 1)
  assert.match(result.stderr, /无法写入上游记录/, '写失败必须是受控报告，而不是未捕获堆栈')
  assert.ok(statSync(join(project, 'spec', 'upstream.json')).isDirectory(), '旧目标必须原样保留')
  assert.deepEqual(readdirSync(join(project, 'spec')), ['upstream.json'],
    '失败路径必须删除同目录临时文件')
})

// ── check-drift：missing/invalid checkout ─────────────────────────────

test('损坏记录以 exit 1 受控失败（不是当成缺失）', () => {
  const checkout = copyCheckout()
  const project = createProject()
  writeRecordFile(project, '{ "files": [')

  const result = runScript(project, 'check-drift.mjs', ['--upstream', checkout])
  assert.equal(result.code, 1, '损坏记录必须 exit 1，而不是 exit 2「还没有记录」')
  assert.match(result.stderr, /无法读取上游记录/)
  assert.doesNotMatch(result.stdout, /无漂移/)
})

test('缺失记录保持 exit 2 既有契约', () => {
  const checkout = copyCheckout()
  const project = createProject()

  const result = runScript(project, 'check-drift.mjs', ['--upstream', checkout])
  assert.equal(result.code, 2)
  assert.match(result.stderr, /还没有 spec\/upstream\.json/)
})

test('显式 --upstream 无效时不回退环境变量', () => {
  const checkout = copyCheckout()
  const project = createProject()
  writeRecordFile(project, { commit: 'deadbeef', packages: {}, files: [] })

  const result = runScript(project, 'check-drift.mjs',
    ['--upstream', join(checkout, 'missing')], { DSH_SOURCE_CHECKOUT: checkout })
  assert.equal(result.code, 2, '显式 checkout 无效时不得静默改用环境变量')
  assert.match(result.stdout, /找不到上游/)
  assert.doesNotMatch(result.stdout, /无漂移/)
})

test('--upstream 缺值显式报错 exit 2', () => {
  const checkout = copyCheckout()
  const project = createProject()
  writeRecordFile(project, { commit: 'deadbeef', packages: {}, files: [] })

  const result = runScript(project, 'check-drift.mjs', ['--upstream'])
  assert.equal(result.code, 2)
  assert.match(result.stderr, /--upstream 需要一个路径/)
})

test('显式 --upstream 有效时忽略无效环境变量', () => {
  const checkout = copyCheckout()
  const project = recordProject(checkout)

  const result = runScript(project, 'check-drift.mjs',
    ['--upstream', checkout], { DSH_SOURCE_CHECKOUT: join(checkout, 'missing') })
  assert.equal(result.code, 0, result.stderr)
  assert.match(result.stdout, /无漂移/)
})

// ── check-drift：live peer 门禁 ───────────────────────────────────────

test('clean 漂移检查也检查 live peer 范围并失败', () => {
  const checkout = copyCheckout()
  const project = recordProject(checkout)
  const name = '@deepseek-ai/dsh-client-ui-chat'
  setPeers(project, { [name]: '>=999.0.0' })

  const result = runScript(project, 'check-drift.mjs', ['--upstream', checkout])
  assert.equal(result.code, 1, '内容无漂移但 peer 范围不覆盖 live 版本时必须失败')
  assert.match(result.stdout,
    /peer 范围 >=999\.0\.0 不覆盖 live 版本/)
  assert.ok(result.stdout.includes(`live 版本 ${PACKAGES[name].version}`))
  assert.doesNotMatch(result.stdout, /✅ 无漂移/,
    'peer 门禁失败时不得打印「无漂移」成功摘要')
})

test('dirty 漂移检查同样报告 live peer 范围', () => {
  const checkout = copyCheckout()
  const project = recordProject(checkout)
  const name = '@deepseek-ai/dsh-client-ui-chat'
  setPeers(project, { [name]: '>=999.0.0' })
  const source = resolveSource('ui-chat:chat/AssistantMarkdown.tsx', checkout)
  writeFileSync(source.path, `${readFileSync(source.path, 'utf8')}// drifted\n`, 'utf8')

  const result = runScript(project, 'check-drift.mjs', ['--upstream', checkout])
  assert.equal(result.code, 1)
  assert.match(result.stdout, /上游内容已变/)
  assert.match(result.stdout, /peer 范围 >=999\.0\.0 不覆盖 live 版本/,
    'dirty 路径也检查 peer 范围')
  assert.ok(result.stdout.includes(`live 版本 ${PACKAGES[name].version}`))
})

test('peer 检查使用 checkout 的 live 版本而不是记录版本', () => {
  const checkout = copyCheckout()
  const project = recordProject(checkout)
  const name = '@deepseek-ai/dsh-client-ui-chat'
  // 记录里是当前清单版本；checkout 的 live 版本改成一个明显更高的版本。
  // peer 范围沿用真实包声明，它覆盖记录版本但不覆盖 live 版本。
  writeFileSync(join(checkout, PACKAGES[name].sourceRoot, 'package.json'),
    `${JSON.stringify({ name, version: '999.0.0' }, null, 2)}\n`, 'utf8')

  const result = runScript(project, 'check-drift.mjs', ['--upstream', checkout])
  assert.equal(result.code, 1)
  assert.match(result.stdout, /上游包版本已变/)
  assert.match(result.stdout, /peer 范围 .* 不覆盖 live 版本 999\.0\.0/,
    'peer 门禁必须对照 live 版本；用记录版本会漏掉这次升级')
})

test('非法 peer 范围受控失败', () => {
  const checkout = copyCheckout()
  const project = recordProject(checkout)
  setPeers(project, { '@deepseek-ai/dsh-client-ui-chat': 'not-a-range' })

  const result = runScript(project, 'check-drift.mjs', ['--upstream', checkout])
  assert.equal(result.code, 1)
  assert.match(result.stdout, /peer 范围 "not-a-range" 无效/)
  assert.doesNotMatch(result.stderr, /\n\s+at\s/, '不得甩原始堆栈')
})

test('clean 且 peer 覆盖 live 版本时 exit 0', () => {
  const checkout = copyCheckout()
  const project = recordProject(checkout)

  const result = runScript(project, 'check-drift.mjs', ['--upstream', checkout])
  assert.equal(result.code, 0, result.stderr)
  assert.match(result.stdout, /✅ 无漂移：80 个上游来源全部与记录一致。/)
})
