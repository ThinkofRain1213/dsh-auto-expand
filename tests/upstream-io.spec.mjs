/**
 * 上游记录 I/O、checkout 定位与 HEAD 解析的测试。
 *
 * 这些行为在旧实现里都是「看起来能用、坏掉时静默」的：
 *
 *  - `readRecord` 把损坏的 JSON 当成「没有记录」，于是 `check-drift` 以
 *    exit 2「先运行 record」混淆了「还没记录」与「记录已损坏」；
 *  - `writeRecord` 直接覆盖目标文件，写一半崩溃会留下截断的记录；
 *  - `readHeadCommit` 只读 `.git/HEAD` 文件，linked worktree（`.git` 是文件）
 *    和 packed refs 都会得到 `(未知)`，随后 record-upstream 又会回落到固定
 *    历史 commit，记录里就出现一个并不存在的 HEAD；
 *  - `resolveCheckout` 把 `--upstream` 与环境变量混在同一个候选列表里，
 *    显式指定坏路径时会静默改用环境变量里的另一个 checkout。
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { PACKAGES } from '../scripts/upstream-manifest.mjs'
import {
  hashFile, readHeadCommit, readPackageVersion, readRecord, resolveCheckout,
} from '../scripts/upstream-io.mjs'

/** 本文件创建的临时目录，测试结束后统一清理。 */
const tempDirs = []

/**
 * 建一个临时目录。
 * @param prefix - 目录名前缀。
 * @returns 绝对路径。
 */
function makeTempDir(prefix) {
  const directory = mkdtempSync(join(tmpdir(), `dsh-task2-${prefix}-`))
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
 * 建一个含有全部包源码根的 checkout 目录。
 * @returns checkout 根目录。
 */
function makeCheckout() {
  const checkout = makeTempDir('checkout')
  for (const [name, info] of Object.entries(PACKAGES)) {
    const sourceRoot = join(checkout, info.sourceRoot)
    mkdirSync(sourceRoot, { recursive: true })
    writeFileSync(join(sourceRoot, 'package.json'),
      `${JSON.stringify({ name, version: info.version }, null, 2)}\n`, 'utf8')
  }
  return checkout
}

/**
 * 建一个至少含一个 commit 的 git 仓库。
 * @returns 仓库目录与完整 commit。
 */
function makeGitRepo() {
  const repository = makeTempDir('repo')
  writeFileSync(join(repository, 'README.md'), '# fixture\n', 'utf8')
  git(['init', '-q'], repository)
  git(['add', '-A'], repository)
  git(['commit', '-q', '-m', 'fixture'], repository)
  return { repository, commit: git(['rev-parse', 'HEAD'], repository) }
}

after(() => {
  for (const directory of tempDirs) rmSync(directory, { recursive: true, force: true })
})

// ── readRecord：missing 与 invalid 必须区分 ────────────────────────────

test('readRecord 文件缺失返回 null（既有契约）', () => {
  const directory = makeTempDir('record-missing')
  assert.equal(readRecord(join(directory, 'upstream.json')), null)
})

test('readRecord 截断/坏 JSON 受控失败', () => {
  const directory = makeTempDir('record-corrupt')
  const path = join(directory, 'upstream.json')
  for (const content of ['{ "files": [', 'not json', '']) {
    writeFileSync(path, content, 'utf8')
    assert.throws(() => readRecord(path), /无法读取上游记录/,
      `损坏记录必须失败而不是当成缺失：${JSON.stringify(content)}`)
  }
})

test('readRecord 非对象 JSON 视为无效记录', () => {
  const directory = makeTempDir('record-shape')
  const path = join(directory, 'upstream.json')
  for (const content of ['[]', 'null', '42', '"record"']) {
    writeFileSync(path, content, 'utf8')
    assert.throws(() => readRecord(path), /无法读取上游记录/,
      `记录必须是对象：${content}`)
  }
})

test('readRecord 目录等不可读路径受控失败', () => {
  const directory = makeTempDir('record-unreadable')
  assert.throws(() => readRecord(directory), /无法读取上游记录/)
})

test('readRecord 读取合法记录', () => {
  const directory = makeTempDir('record-valid')
  const path = join(directory, 'upstream.json')
  const record = { commit: '66491b05e3', files: [] }
  writeFileSync(path, `${JSON.stringify(record)}\n`, 'utf8')
  assert.deepEqual(readRecord(path), record)
})

// ── readHeadCommit：必须用真实 git（支持 worktree/packed refs）────────

test('readHeadCommit 解析普通仓库 HEAD', () => {
  const { repository, commit } = makeGitRepo()
  assert.equal(readHeadCommit(repository), commit.slice(0, 10))
})

test('readHeadCommit 支持 linked worktree（.git 是文件）', () => {
  const { repository, commit } = makeGitRepo()
  const worktree = join(makeTempDir('worktree-parent'), 'linked')
  git(['worktree', 'add', '-q', '-b', 'linked-branch', worktree], repository)
  assert.ok(existsSync(join(worktree, '.git')), 'worktree 的 .git 应是文件');
  assert.equal(readHeadCommit(worktree), commit.slice(0, 10),
    'linked worktree 的 HEAD 必须与主仓库一致，不能回落成「未知」')
})

test('readHeadCommit 无提交的仓库返回 null', () => {
  const repository = makeTempDir('repo-empty')
  git(['init', '-q'], repository)
  assert.equal(readHeadCommit(repository), null)
})

test('readHeadCommit 非仓库目录返回 null', () => {
  assert.equal(readHeadCommit(makeTempDir('not-repo')), null)
})

// ── resolveCheckout：显式 --upstream 绝不回退环境 ──────────────────────

test('resolveCheckout 解析显式 --upstream', () => {
  const checkout = makeCheckout()
  assert.equal(resolveCheckout(['--upstream', checkout]), resolve(checkout))
})

test('resolveCheckout 显式 --upstream 失败时不回退环境变量', () => {
  const valid = makeCheckout()
  const previous = process.env.DSH_SOURCE_CHECKOUT
  process.env.DSH_SOURCE_CHECKOUT = valid
  try {
    assert.equal(resolveCheckout(['--upstream', join(valid, 'missing')]), null,
      '显式指定的 checkout 无效时必须返回 null，而不是改用环境变量')
  } finally {
    if (previous === undefined) delete process.env.DSH_SOURCE_CHECKOUT
    else process.env.DSH_SOURCE_CHECKOUT = previous
  }
})

test('resolveCheckout 显式 --upstream 成功时忽略无效环境变量', () => {
  const valid = makeCheckout()
  const previous = process.env.DSH_SOURCE_CHECKOUT
  process.env.DSH_SOURCE_CHECKOUT = join(valid, 'missing')
  try {
    assert.equal(resolveCheckout(['--upstream', valid]), resolve(valid))
  } finally {
    if (previous === undefined) delete process.env.DSH_SOURCE_CHECKOUT
    else process.env.DSH_SOURCE_CHECKOUT = previous
  }
})

test('resolveCheckout 的 --upstream 缺值必须显式报错', () => {
  assert.throws(() => resolveCheckout(['--upstream']), /--upstream 需要一个路径/)
  assert.throws(() => resolveCheckout(['--upstream', '--json']), /--upstream 需要一个路径/,
    '把另一个选项当成路径时不能静默回退')
})

test('resolveCheckout 环境变量无效时不回退同级 checkout', () => {
  const previous = process.env.DSH_SOURCE_CHECKOUT
  process.env.DSH_SOURCE_CHECKOUT = join(makeTempDir('env-invalid'), 'missing')
  try {
    assert.equal(resolveCheckout([]), null,
      '显式设置的环境变量无效时不得静默使用 ../deepseek-harness')
  } finally {
    if (previous === undefined) delete process.env.DSH_SOURCE_CHECKOUT
    else process.env.DSH_SOURCE_CHECKOUT = previous
  }
})

test('resolveCheckout 使用有效的环境变量', () => {
  const checkout = makeCheckout()
  const previous = process.env.DSH_SOURCE_CHECKOUT
  process.env.DSH_SOURCE_CHECKOUT = checkout
  try {
    assert.equal(resolveCheckout([]), resolve(checkout))
  } finally {
    if (previous === undefined) delete process.env.DSH_SOURCE_CHECKOUT
    else process.env.DSH_SOURCE_CHECKOUT = previous
  }
})

// ── readPackageVersion / hashFile ──────────────────────────────────────

test('readPackageVersion 对未知包与缺失/损坏 package.json 返回 null', () => {
  const checkout = makeCheckout()
  assert.equal(readPackageVersion(checkout, '@deepseek-ai/dsh-client-unknown'), null)
  const sourceRoot = join(checkout, PACKAGES['@deepseek-ai/dsh-client-ui-chat'].sourceRoot)
  writeFileSync(join(sourceRoot, 'package.json'), '{ "version": ', 'utf8')
  assert.equal(readPackageVersion(checkout, '@deepseek-ai/dsh-client-ui-chat'), null)
  rmSync(join(sourceRoot, 'package.json'))
  assert.equal(readPackageVersion(checkout, '@deepseek-ai/dsh-client-ui-chat'), null)
})

test('hashFile 把 CRLF 规范化成 LF', () => {
  const directory = makeTempDir('hash')
  const lf = join(directory, 'lf.txt')
  const crlf = join(directory, 'crlf.txt')
  writeFileSync(lf, 'a\nb\n', 'utf8')
  writeFileSync(crlf, 'a\r\nb\r\n', 'utf8')
  assert.equal(hashFile(crlf), hashFile(lf))
  assert.match(hashFile(lf), /^sha256-[0-9a-f]{64}$/)
  assert.equal(readFileSync(lf, 'utf8'), 'a\nb\n')
})
