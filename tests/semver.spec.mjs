/**
 * 零依赖 semver helper 的行为测试。
 *
 * 为什么不能继续用 check-drift 里那份「按 `-` 截断、只比数字段」的实现：
 *
 *  - `0.2.2-rc.0` 与 `0.2.2-rc.1` 被截断成同一个版本，rc.0 会被当成满足
 *    `>=0.2.2-rc.1`；
 *  - `~1.2.3` 只比较 major/minor，1.2.0（低到下界之外）被误判满足；
 *  - `0.2.3-rc.1` 在 `<0.2.3` 下被当成「小于稳定版」，把下一个 minor 的
 *    预发布放进 peer 门禁。
 *
 * 这里把 semver 2.0.0 的排序规则、项目实际使用的比较符（`>=`、`<`、`~`、
 * `^`、精确版本、`||`）与预发布准入规则分别钉死。Task 5 的发布通道会复用
 * 同一个 `compareVersions`。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareVersions, satisfiesSimple } from '../scripts/semver.mjs'

// ── compareVersions：semver 2.0.0 排序 ─────────────────────────────────

test('compareVersions 按数字段比较而不是字典序', () => {
  assert.equal(compareVersions('1.2.3', '1.2.3'), 0)
  assert.equal(compareVersions('1.2.3', '1.2.4'), -1)
  assert.equal(compareVersions('1.2.4', '1.2.3'), 1)
  assert.equal(compareVersions('1.10.0', '1.9.0'), 1, '数字段必须按数值比较')
  assert.equal(compareVersions('2.0.0', '10.0.0'), -1)
})

test('compareVersions 让预发布低于同版本稳定版', () => {
  assert.equal(compareVersions('0.2.2-rc.0', '0.2.2-rc.1'), -1)
  assert.equal(compareVersions('0.2.2-rc.1', '0.2.2-rc.2'), -1)
  assert.equal(compareVersions('0.2.2-rc.2', '0.2.2'), -1)
  assert.equal(compareVersions('0.2.2', '0.2.2-rc.2'), 1)
})

test('compareVersions 按 semver 规则比较预发布标识符', () => {
  // 数字标识符按数值比较。
  assert.equal(compareVersions('1.0.0-rc.2', '1.0.0-rc.10'), -1)
  // 数字标识符低于字母标识符。
  assert.equal(compareVersions('1.0.0-1', '1.0.0-alpha'), -1)
  // 字母标识符按 ASCII 字典序。
  assert.equal(compareVersions('1.0.0-alpha', '1.0.0-beta'), -1)
  // 前缀相同时字段更多者更高。
  assert.equal(compareVersions('1.0.0-rc.1', '1.0.0-rc.1.1'), -1)
  assert.equal(compareVersions('1.0.0-rc.1.1', '1.0.0-rc.1'), 1)
})

test('compareVersions 忽略 build metadata', () => {
  assert.equal(compareVersions('1.2.3+build.1', '1.2.3+build.999'), 0)
  assert.equal(compareVersions('1.2.3-rc.1+sha.abc', '1.2.3-rc.1'), 0)
})

test('compareVersions 拒绝非法版本号', () => {
  for (const version of ['1.2', '1.2.3.4', 'abc', '1.2.3-', 'v1.2.3', '']) {
    assert.throws(() => compareVersions(version, '1.2.3'), /版本号格式非法/,
      `应拒绝非法版本号：${JSON.stringify(version)}`)
  }
  assert.throws(() => compareVersions(undefined, '1.2.3'), /版本号必须是字符串/)
})

// ── satisfiesSimple：比较符与预发布 ───────────────────────────────────

test('satisfiesSimple 支持 DSH 的 >=rc <release 范围', () => {
  const range = '>=0.2.2-rc.1 <0.2.3'
  assert.equal(satisfiesSimple('0.2.2-rc.1', range), true)
  assert.equal(satisfiesSimple('0.2.2-rc.2', range), true)
  assert.equal(satisfiesSimple('0.2.2', range), true)
  assert.equal(satisfiesSimple('0.2.2-rc.0', range), false, '低于预发布下界')
  assert.equal(satisfiesSimple('0.2.2-rc.1.1', range), true)
  assert.equal(satisfiesSimple('0.2.3', range), false, '稳定上界不含')
})

test('satisfiesSimple 不把下一个版本的预发布放进稳定上界', () => {
  // `0.2.3-rc.1 < 0.2.3` 在裸比较下为真；npm 语义要求比较符里存在同一
  // major.minor.patch 的预发布才允许预发布版本。
  assert.equal(satisfiesSimple('0.2.3-rc.1', '>=0.2.2-rc.1 <0.2.3'), false)
  assert.equal(satisfiesSimple('1.3.0-rc.1', '~1.2.3'), false)
  assert.equal(satisfiesSimple('1.2.3-rc.1', '>=1.2.3 <2.0.0'), false)
})

test('satisfiesSimple 支持精确版本与精确预发布', () => {
  assert.equal(satisfiesSimple('1.2.3', '1.2.3'), true)
  assert.equal(satisfiesSimple('1.2.3', '=1.2.3'), true)
  assert.equal(satisfiesSimple('1.2.4', '1.2.3'), false)
  assert.equal(satisfiesSimple('1.2.3-rc.1', '1.2.3-rc.1'), true)
  assert.equal(satisfiesSimple('1.2.3-rc.2', '1.2.3-rc.1'), false)
  assert.equal(satisfiesSimple('1.2.3', '1.2.3-rc.1'), false, '稳定版不等于同版本预发布')
})

test('satisfiesSimple 的 ~ 使用正确下界与上界', () => {
  const range = '~1.2.3'
  assert.equal(satisfiesSimple('1.2.0', range), false, '1.2.0 低于 ~1.2.3 的下界')
  assert.equal(satisfiesSimple('1.2.2', range), false)
  assert.equal(satisfiesSimple('1.2.3', range), true)
  assert.equal(satisfiesSimple('1.2.4', range), true)
  assert.equal(satisfiesSimple('1.3.0', range), false, '~1.2.3 的上界是 1.3.0（不含）')
  // 部分版本：~1.2 → >=1.2.0 <1.3.0；~1 → >=1.0.0 <2.0.0。
  assert.equal(satisfiesSimple('1.2.0', '~1.2'), true)
  assert.equal(satisfiesSimple('1.2.9', '~1.2'), true)
  assert.equal(satisfiesSimple('1.3.0', '~1.2'), false)
  assert.equal(satisfiesSimple('1.9.9', '~1'), true)
  assert.equal(satisfiesSimple('2.0.0', '~1'), false)
})

test('satisfiesSimple 的 ~ 支持预发布下界', () => {
  assert.equal(satisfiesSimple('1.2.3-rc.1', '~1.2.3-rc.1'), true)
  assert.equal(satisfiesSimple('1.2.3-rc.0', '~1.2.3-rc.1'), false)
  assert.equal(satisfiesSimple('1.2.3', '~1.2.3-rc.1'), true)
  assert.equal(satisfiesSimple('1.2.4-rc.1', '~1.2.3-rc.1'), false,
    '预发布版本仍受上界与预发布准入规则约束')
})

test('satisfiesSimple 支持 ^ caret 范围', () => {
  assert.equal(satisfiesSimple('1.2.3', '^1.2.3'), true)
  assert.equal(satisfiesSimple('1.9.0', '^1.2.3'), true)
  assert.equal(satisfiesSimple('2.0.0', '^1.2.3'), false)
  assert.equal(satisfiesSimple('0.2.3', '^0.2.3'), true)
  assert.equal(satisfiesSimple('0.2.4', '^0.2.3'), true)
  assert.equal(satisfiesSimple('0.3.0', '^0.2.3'), false)
  assert.equal(satisfiesSimple('0.0.4', '^0.0.3'), false)
})

test('satisfiesSimple 支持空格分隔的 AND 与 || 的 OR', () => {
  assert.equal(satisfiesSimple('1.5.0', '>=1.2.3 <2.0.0'), true)
  assert.equal(satisfiesSimple('2.0.0', '>=1.2.3 <2.0.0'), false)
  assert.equal(satisfiesSimple('1.5.0', '^1.2.3 || >=2.0.0'), true)
  assert.equal(satisfiesSimple('2.1.0', '^1.2.3 || >=2.0.0'), true)
  assert.equal(satisfiesSimple('1.0.0', '^1.2.3 || >=2.0.0'), false)
})

test('satisfiesSimple 拒绝非法范围而不是静默放行', () => {
  for (const range of ['', '~', '>=abc', '1.2.3 - 2.0.0', '*']) {
    assert.throws(() => satisfiesSimple('1.2.3', range), /版本号格式非法|版本范围|不支持的版本范围/,
      `应拒绝非法范围：${JSON.stringify(range)}`)
  }
  assert.throws(() => satisfiesSimple('1.2', '~1.2.3'), /版本号格式非法/)
})
