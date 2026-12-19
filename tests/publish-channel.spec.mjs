/**
 * 发布通道判定（`scripts/publish-channel.mjs`）的发布矩阵与工作流顺序契约。
 *
 * 为什么需要这一层：`dist-tags.latest` 是**包级**共享状态，而旧工作流只按
 * 发布 tag 加并发锁。两个不同版本同时发布时，各自读到同一个旧 latest、各自
 * 通过「是不是更新版本」的隐式判断，后完成的那次会把 latest 回退——npm 上
 * 用户 `npm install` 拿到的版本因此可能倒退。
 *
 * 这里把三件事钉死：
 *
 *  1. 通道判定的发布矩阵（稳定且严格更新才允许 latest）；
 *  2. 同版本继续走既有幂等跳过，不新增第二条「已发布」路径；
 *  3. registry 的 latest 查询与通道门禁都在**任何** `npm publish` 之前，
 *     且并发组是包级（不是 per-tag）。
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { assertPublishChannel } from '../scripts/publish-channel.mjs'
import { PROJECT_ROOT } from '../scripts/upstream-io.mjs'

/**
 * 读一个项目内文件。
 * @param {string} relativePath - 相对项目根的路径。
 * @returns {string} 文件文本。
 */
function read(relativePath) {
  return readFileSync(join(PROJECT_ROOT, relativePath), 'utf8')
}

const PUBLISH = read('.github/workflows/publish.yml')

/**
 * 去掉整行注释，只留 YAML 的可执行行。
 *
 * 静态断言必须看**代码**：注释里解释「为什么不能用 `--tag latest`」是正常的，
 * 但不能反过来让注释里的字面量满足或违反断言。
 * @param {string} source - 工作流文本。
 * @returns {string} 去注释文本。
 */
function codeOnly(source) {
  return source.split('\n').filter(line => !line.trim().startsWith('#')).join('\n')
}

/**
 * 按缩进取出某个顶层键的 YAML 块。
 * @param {string} source - 工作流文本。
 * @param {string} key - 键名（如 `concurrency`）。
 * @returns {string} 缩进块文本。
 */
function blockOf(source, key) {
  const lines = source.split('\n')
  const start = lines.findIndex(line => new RegExp(`^\\s*${key}:\\s*$`).test(line))
  assert.notEqual(start, -1, `publish.yml 必须声明 ${key}`)
  const indent = /^\s*/.exec(lines[start])[0].length
  const block = []
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index]
    if (line.trim() === '') {
      block.push(line)
      continue
    }
    // 缩进回到同级或更浅 => 块结束。
    if (/^\s*/.exec(line)[0].length <= indent) break
    block.push(line)
  }
  return block.join('\n')
}

// ── 发布矩阵 ──────────────────────────────────────────────────────────

test('稳定且严格更新的版本才允许 latest 通道', () => {
  assert.equal(assertPublishChannel('1.0.1', '1.0.0'), 'latest')
  assert.equal(assertPublishChannel('1.10.0', '1.9.9'), 'latest', '数字段必须按数值比较')
  assert.equal(assertPublishChannel('2.0.0', '1.9.9'), 'latest')
})

test('旧版拒绝 latest 通道（latest 只能前进）', () => {
  assert.throws(() => assertPublishChannel('0.9.0', '1.0.0'), /不是严格新于|旧版/)
  assert.throws(() => assertPublishChannel('1.0.0', '1.0.1'), /不是严格新于|旧版/)
  // 同版本不是「严格更新」：由既有幂等跳过路径处理，门禁本身不能放行。
  assert.throws(() => assertPublishChannel('1.0.0', '1.0.0'), /不是严格新于/)
})

test('预发布版本一律拒绝（包括首发）', () => {
  for (const version of ['1.0.0-beta.1', '1.0.0-rc.1', '2.0.0-alpha.2']) {
    assert.throws(() => assertPublishChannel(version, '0.9.0'), /预发布/,
      `预发布版本 ${version} 不得以 latest 通道发布`)
  }
  // 首发也不能发预发布：`--tag latest` 会让它直接成为 latest。
  assert.throws(() => assertPublishChannel('1.0.0-beta.1', ''), /预发布/)
  assert.throws(() => assertPublishChannel('1.0.0-beta.1', undefined), /预发布/)
})

test('空 latest 允许稳定版首发', () => {
  assert.equal(assertPublishChannel('0.1.0', ''), 'latest')
  assert.equal(assertPublishChannel('1.0.0', undefined), 'latest')
  // registry 输出可能带尾随空白。
  assert.equal(assertPublishChannel('1.0.0', '  \n'), 'latest')
})

test('非法版本与非法 latest 必须失败而不是放行', () => {
  for (const version of ['1.2', '1.2.3.4', 'v1.2.3', '']) {
    assert.throws(() => assertPublishChannel(version, '1.0.0'), /版本号格式非法/,
      `非法版本 ${JSON.stringify(version)} 不得放行`)
  }
  assert.throws(() => assertPublishChannel(undefined, '1.0.0'), /版本号必须是字符串/)
  assert.throws(() => assertPublishChannel('1.0.1', 'latest'), /版本号格式非法/,
    'latest 不是合法 semver 时必须失败（无法判断就不得发布）')
})

test('CLI：允许时输出 latest，拒绝时非零退出', () => {
  /**
   * 运行 publish-channel 入口。
   * @param {...string} args - 版本与 latest。
   * @returns {import('node:child_process').SpawnSyncReturns<string>} 结果。
   */
  const run = (...args) => spawnSync(
    process.execPath,
    [join(PROJECT_ROOT, 'scripts', 'publish-channel.mjs'), ...args],
    { cwd: PROJECT_ROOT, encoding: 'utf8' },
  )

  const forward = run('1.0.1', '1.0.0')
  assert.equal(forward.status, 0, forward.stderr)
  assert.equal(forward.stdout.trim(), 'latest')

  const firstPublish = run('0.1.0', '')
  assert.equal(firstPublish.status, 0, firstPublish.stderr)
  assert.equal(firstPublish.stdout.trim(), 'latest')

  const older = run('0.9.0', '1.0.0')
  assert.notEqual(older.status, 0, '旧版必须以非零退出')
  assert.match(older.stderr, /不是严格新于|旧版/)

  const prerelease = run('1.0.0-beta.1', '1.0.0')
  assert.notEqual(prerelease.status, 0, '预发布必须以非零退出')
  assert.match(prerelease.stderr, /预发布/)
})

test('CLI 必须同时收到 version 与 latest 两个参数（漏参不得当成首发）', () => {
  /**
   * 运行 publish-channel 入口。
   * @param {...string} args - 版本与 latest。
   * @returns {import('node:child_process').SpawnSyncReturns<string>} 结果。
   */
  const run = (...args) => spawnSync(
    process.execPath,
    [join(PROJECT_ROOT, 'scripts', 'publish-channel.mjs'), ...args],
    { cwd: PROJECT_ROOT, encoding: 'utf8' },
  )

  // 库调用里 `undefined` 表示「从未发布」，但 CLI 的 `process.argv` 少一个
  // 参数时 latest 也是 `undefined`：两者无法区分，漏参的调用会被静默当成首发。
  // 因此入口必须要求两个参数都在，首发要传**显式空串**。
  const missingLatest = run('1.0.1')
  assert.notEqual(missingLatest.status, 0, '缺少 latest 参数必须失败（首发要传显式空串）')
  assert.match(missingLatest.stderr, /用法|latest/)

  const missingBoth = run()
  assert.notEqual(missingBoth.status, 0, '缺少全部参数必须失败')
  assert.match(missingBoth.stderr, /用法/)
})

test('工作流向 publish-channel 显式传递 version 与 latest 两个参数', () => {
  const code = codeOnly(PUBLISH)
  // 少一个引号就会让空 latest 消失（`"$LATEST"` 为空时仍是显式参数）。
  assert.match(code, /node scripts\/publish-channel\.mjs "\$VERSION" "\$LATEST"/,
    '首发必须传显式空串：CLI 不接受漏参（undefined 与「从未发布」不能混为一谈）')
})

test('registry latest 读取走 --json 与独立 stderr，不把警告当版本号', () => {
  const code = codeOnly(PUBLISH)
  const latestLine = code.split('\n').find(line => line.includes('npm view "${NAME}" dist-tags.latest'))
  assert.ok(latestLine !== undefined, '必须读取 registry 的 dist-tags.latest')
  assert.match(latestLine, /--json/,
    '必须用 --json：人类可读输出（含 npm 警告）不能被当成版本号')
  assert.doesNotMatch(latestLine, /2>&1/,
    'stderr 不得并入版本号：npm 的警告会变成一个「看起来像版本」的垃圾串')
  assert.match(latestLine, /2>"\$STDERR_FILE"/, 'stderr 必须单独落盘')
  assert.match(code, /LATEST_JSON=/, '--json 输出是带引号的 JSON 字符串，必须先接收再解析')
  assert.match(code, /JSON\.parse\(/, '必须用 JSON.parse 解析 --json 输出，而不是把原文当版本')
  assert.match(code, /typeof value !== "string"/,
    '非字符串的 latest（例如 `null`）必须失败，不能继续当成首发')
  assert.match(code, /grep -q 'E404' "\$STDERR_FILE"/,
    'E404 仍表示从未发布，必须允许稳定版首发')
  assert.match(code, /exit "\$STATUS"/,
    '非 E404 的 registry 错误必须终止，不能当成首发')
})

// ── 工作流顺序与并发 ──────────────────────────────────────────────────

test('publish 使用包级并发锁（不是 per-tag 锁）', () => {
  const block = blockOf(PUBLISH, 'concurrency')
  assert.match(block, /group:\s*publish-\$\{\{\s*github\.repository\s*\}\}/,
    'dist-tags.latest 是包级状态，并发组必须按仓库（包）而不是按 tag')
  assert.doesNotMatch(block, /tag_name|inputs\.tag|github\.ref\b/,
    'per-tag 并发组会让不同版本同时读到同一个旧 latest')
  assert.match(block, /cancel-in-progress:\s*false/,
    '排队的那次必须继续跑并由幂等检查报告跳过，而不是被取消')
})

test('registry latest 查询与通道门禁都在任何 npm publish 之前', () => {
  const code = codeOnly(PUBLISH)
  const publish = code.indexOf('run: npm publish')
  assert.notEqual(publish, -1, 'publish.yml 必须有 npm publish 步骤')
  const latest = code.indexOf('npm view "${NAME}" dist-tags.latest')
  const gate = code.indexOf('scripts/publish-channel.mjs')
  assert.notEqual(latest, -1, '必须读取 registry 的 dist-tags.latest')
  assert.notEqual(gate, -1, '必须调用 scripts/publish-channel.mjs 门禁')
  assert.ok(latest < publish, 'registry latest 查询必须在 npm publish 之前')
  assert.ok(gate < publish, 'publish-channel 门禁必须在 npm publish 之前')
  assert.ok(latest < gate, '门禁的输入必须来自 registry 查询结果')
})

test('registry 查询在 verify 之后、publish 之前（发布事实已全部验证）', () => {
  const code = codeOnly(PUBLISH)
  const verify = code.indexOf('run: pnpm verify\n')
  const latest = code.indexOf('npm view "${NAME}" dist-tags.latest')
  assert.notEqual(verify, -1)
  assert.notEqual(latest, -1)
  assert.ok(verify < latest, '先验证构建与测试，再读 registry 状态')
})

test('同版本走既有幂等跳过路径，latest 通道由门禁输出决定', () => {
  const code = codeOnly(PUBLISH)
  assert.match(code, /skip=true/, '既有的「已发布」输出必须保留')
  assert.match(code, /E404/, 'registry 404 仍表示「未发布」')
  assert.match(code, /if:\s*steps\.existing\.outputs\.skip\s*!=\s*'true'/,
    '通道门禁必须在同版本跳过之后才运行')
  assert.match(code, /--tag\s+"?\$\{\{\s*steps\.channel\.outputs\.tag\s*\}\}"?/,
    '发布 tag 必须来自通道门禁的输出')
  assert.doesNotMatch(code, /--tag latest/,
    '不得硬编码 --tag latest：通道判定必须真的接进发布命令')
})
