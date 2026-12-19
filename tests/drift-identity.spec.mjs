/**
 * 漂移「完整来源身份」的单元测试。
 *
 * 漂移记录不能只比对 `local`：如果只改了一个来源路径、只改了 kind、或者
 * 增删了一个来源，旧实现会认为「记录仍然一致」，漂移检测静默失效。
 *
 * 本文件把清单解析、身份比较、包版本比较三条纯逻辑分别钉死：
 *  - `normalizeSource`：别名/路径必须受控校验，绝不因原型键、绝对路径、
 *    `..`、缺冒号而静默通过或崩溃；
 *  - `compareIdentities`：`local + kind + sources` 任一变化都必须报告；
 *  - `compareRecordPackages`：记录的包缺项、孤儿、live 不可读与版本错配
 *    都必须显式返回，不得静默跳过。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  PACKAGES, PACKAGE_ALIASES, compareIdentities, compareRecordPackages,
  countIdentityIssues, normalizeSource, resolveSource, validateManifestEntries,
} from '../scripts/upstream-manifest.mjs'

/** 构造一条清单条目。 */
function entry(local, sources, kind = 'verbatim') {
  return { local, sources, kind }
}

/** 构造一条记录文件（模拟 spec/upstream.json 的 files 行）。 */
function recordFile(local, sources, kind = 'verbatim') {
  return {
    local,
    kind,
    sources: sources.map(source => ({
      source,
      package: PACKAGE_ALIASES[source.slice(0, source.indexOf(':'))],
      sha256: `sha256-${source.length.toString(16).padStart(8, '0')}`,
    })),
  }
}

// ── normalizeSource：受控解析 ───────────────────────────────────────────

test('normalizeSource 解析包短名与源码根内相对路径', () => {
  const normalized = normalizeSource('ui-chat:chat/ChatFlow.tsx')
  assert.equal(normalized.alias, 'ui-chat')
  assert.equal(normalized.package, '@deepseek-ai/dsh-client-ui-chat')
  assert.equal(normalized.relative, 'chat/ChatFlow.tsx')
  assert.equal(normalized.sourceRoot, 'packages/client/ui-chat/src/client')
  assert.equal(normalized.source, 'ui-chat:chat/ChatFlow.tsx')
})

test('normalizeSource 接受新增的官方依赖包短名', () => {
  const expected = {
    'ui-tool': '@deepseek-ai/dsh-client-ui-tool',
    'ui-slots': '@deepseek-ai/dsh-client-ui-slots',
    'ui-settings': '@deepseek-ai/dsh-client-ui-settings',
    'ui-plugin-manager': '@deepseek-ai/dsh-client-ui-plugin-manager',
    'ui-primitives': '@deepseek-ai/dsh-client-ui-primitives',
    // `LocaleService.register(ns, dicts)` 的真实上游声明在 locale 包。
    locale: '@deepseek-ai/dsh-client-locale',
  }
  for (const [alias, pkg] of Object.entries(expected)) {
    assert.equal(normalizeSource(`${alias}:index.ts`).package, pkg)
  }
})

test('normalizeSource 把反斜杠与 . 段规范成正斜杠路径', () => {
  assert.equal(normalizeSource('ui-chat:.\\chat\\\\ChatFlow.tsx').source, 'ui-chat:chat/ChatFlow.tsx')
})

test('normalizeSource 拒绝没有冒号的来源', () => {
  for (const source of ['ui-chat', '', 'ui-chatchat/ChatFlow.tsx']) {
    assert.throws(() => normalizeSource(source), /来源格式错误（应为 <包短名>:<路径>）/,
      `应拒绝无冒号来源：${source}`)
  }
})

test('normalizeSource 拒绝空包短名与空路径', () => {
  assert.throws(() => normalizeSource(':chat/ChatFlow.tsx'), /包短名为空/)
  assert.throws(() => normalizeSource('ui-chat:'), /路径为空/)
  assert.throws(() => normalizeSource('ui-chat:.'), /路径为空/)
})

test('normalizeSource 拒绝首尾空白而不是静默规范化', () => {
  // 首尾空白会让「同一来源」出现两种写法，身份比较与哈希定位都会失真。
  // 策略：受控拒绝（内部空格仍允许，文件名可能包含空格）。
  for (const source of [
    ' ui-chat:chat/ChatFlow.tsx',
    'ui-chat:chat/ChatFlow.tsx ',
    '\tui-chat:chat/ChatFlow.tsx',
    'ui-chat :chat/ChatFlow.tsx',
    'ui-chat: chat/ChatFlow.tsx',
    'ui-chat:chat/ChatFlow.tsx\n',
  ]) {
    assert.throws(() => normalizeSource(source), /首尾空白/, `应拒绝首尾空白：${JSON.stringify(source)}`)
  }
  assert.equal(normalizeSource('ui-chat:chat/my file.tsx').source, 'ui-chat:chat/my file.tsx')
})

test('normalizeSource 拒绝未知包短名', () => {
  assert.throws(() => normalizeSource('ui-unknown:chat/ChatFlow.tsx'), /未知的包短名：ui-unknown/)
})

test('normalizeSource 拒绝原型键且不污染对象原型', () => {
  for (const alias of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty']) {
    assert.throws(() => normalizeSource(`${alias}:chat/ChatFlow.tsx`), /未知的包短名/,
      `原型键必须被拒绝：${alias}`)
  }
  assert.equal(Object.prototype.polluted, undefined)
  assert.equal({}.polluted, undefined)
})

test('normalizeSource 拒绝绝对路径', () => {
  for (const source of [
    'ui-chat:/chat/ChatFlow.tsx',
    'ui-chat:C:\\chat\\ChatFlow.tsx',
    'ui-chat:\\\\server\\share\\ChatFlow.tsx',
  ]) {
    assert.throws(() => normalizeSource(source), /绝对路径/, `应拒绝绝对路径：${source}`)
  }
})

test('normalizeSource 拒绝 .. 路径段', () => {
  for (const source of [
    'ui-chat:../secret.ts',
    'ui-chat:chat/../../secret.ts',
    'ui-chat:chat/..',
  ]) {
    assert.throws(() => normalizeSource(source), /不能包含 \.\./, `应拒绝 ..：${source}`)
  }
})

test('normalizeSource 拒绝路径中的冒号', () => {
  assert.throws(() => normalizeSource('ui-chat:chat/a:b.tsx'), /不能包含冒号/)
})

test('normalizeSource 拒绝非字符串来源', () => {
  assert.throws(() => normalizeSource(undefined), /来源必须是字符串/)
  assert.throws(() => normalizeSource(null), /来源必须是字符串/)
  assert.throws(() => normalizeSource(42), /来源必须是字符串/)
})

test('resolveSource 拼接到包的 sourceRoot 之下', () => {
  const resolved = resolveSource('ui-primitives:settings-form/fields.module.css', '/checkout')
  assert.equal(resolved.pkg, '@deepseek-ai/dsh-client-ui-primitives')
  assert.equal(resolved.relative, 'settings-form/fields.module.css')
  assert.match(resolved.path, /(?:^|[\\/])checkout[\\/]packages[\\/]client[\\/]ui-primitives[\\/]src[\\/]client[\\/]settings-form[\\/]fields\.module\.css$/)
})

test('locale 来源解析到 locale 包的 client/index.ts', () => {
  const resolved = resolveSource('locale:index.ts', '/checkout')
  assert.equal(resolved.alias, 'locale')
  assert.equal(resolved.pkg, '@deepseek-ai/dsh-client-locale')
  assert.equal(resolved.sourceRoot, 'packages/client/locale/src/client')
  assert.equal(resolved.source, 'locale:index.ts')
  // 上游 `LocaleRuntime.register`（含 `(ns, dicts)` 重载）就在这个文件里。
  assert.match(resolved.path, /(?:^|[\\/])checkout[\\/]packages[\\/]client[\\/]locale[\\/]src[\\/]client[\\/]index\.ts$/)
})

// ── validateManifestEntries：清单非法来源受控聚合 ───────────────────────

test('validateManifestEntries 聚合非法来源而不是抛栈', () => {
  const result = validateManifestEntries([
    entry('ok.ts', ['ui-chat:chat/ChatFlow.tsx']),
    entry('bad.ts', ['ui-chatchat/ChatFlow.tsx']),
    entry('missing.ts', []),
    entry('whitespace.ts', [' ui-chat:chat/ChatFlow.tsx']),
  ])
  assert.deepEqual(result.invalid.map(item => item.local), ['bad.ts', 'missing.ts', 'whitespace.ts'])
  assert.match(result.invalid[0].reason, /来源格式错误/)
  assert.match(result.invalid[1].reason, /没有上游来源/)
  assert.match(result.invalid[2].reason, /首尾空白/)
})

test('validateManifestEntries 全部合法时没有任何问题', () => {
  const result = validateManifestEntries([entry('ok.ts', ['ui-chat:chat/ChatFlow.tsx'])])
  assert.deepEqual(result.invalid, [])
})

// ── compareIdentities：local + kind + sources ───────────────────────────

test('compareIdentities 完整一致时没有任何差异', () => {
  const entries = [
    entry('a.ts', ['ui-chat:chat/ChatFlow.tsx']),
    entry('b.css', ['ui-chat:chat/MessageItem.module.css', 'ui-chat:chat/MessageIconActions.module.css'], 'partial'),
  ]
  const result = compareIdentities(entries, entries.map(e => recordFile(e.local, e.sources, e.kind)))
  assert.deepEqual(result.notRecorded, [])
  assert.deepEqual(result.orphaned, [])
  assert.deepEqual(result.changed, [])
  assert.deepEqual(result.invalidSources, [])
  assert.deepEqual(result.duplicates, [])
})

test('compareIdentities 仅 kind 变化也必须报告', () => {
  const entries = [entry('a.ts', ['ui-chat:chat/ChatFlow.tsx'], 'verbatim')]
  const result = compareIdentities(entries, [recordFile('a.ts', ['ui-chat:chat/ChatFlow.tsx'], 'partial')])
  assert.equal(result.changed.length, 1)
  assert.deepEqual(result.changed[0].reasons, ['kind'])
  assert.equal(result.changed[0].recordedKind, 'partial')
})

test('compareIdentities 仅来源路径变化也必须报告', () => {
  const entries = [entry('a.ts', ['ui-chat:chat/ChatFlow.tsx'])]
  const result = compareIdentities(entries, [recordFile('a.ts', ['ui-chat:chat/ChatView.tsx'])])
  assert.equal(result.changed.length, 1)
  assert.deepEqual(result.changed[0].reasons, ['sources'])
})

test('compareIdentities 增加来源也必须报告', () => {
  const entries = [entry('a.ts', ['ui-chat:chat/ChatFlow.tsx', 'ui-chat:chat/flow-motion.ts'], 'partial')]
  const result = compareIdentities(entries, [recordFile('a.ts', ['ui-chat:chat/ChatFlow.tsx'], 'partial')])
  assert.equal(result.changed.length, 1)
  assert.deepEqual(result.changed[0].reasons, ['sources'])
})

test('compareIdentities 删除来源也必须报告', () => {
  const entries = [entry('a.ts', ['ui-chat:chat/ChatFlow.tsx'], 'partial')]
  const result = compareIdentities(entries, [
    recordFile('a.ts', ['ui-chat:chat/ChatFlow.tsx', 'ui-chat:chat/flow-motion.ts'], 'partial'),
  ])
  assert.equal(result.changed.length, 1)
  assert.deepEqual(result.changed[0].reasons, ['sources'])
})

test('compareIdentities 来源顺序变化不算漂移（来源是集合）', () => {
  const sources = ['ui-chat:chat/MessageItem.module.css', 'ui-chat:chat/MessageIconActions.module.css']
  const entries = [entry('a.css', sources, 'partial')]
  const result = compareIdentities(entries, [recordFile('a.css', [...sources].reverse(), 'partial')])
  assert.deepEqual(result.changed, [])
})

test('compareIdentities 清单新增本地文件报告未记录', () => {
  const result = compareIdentities([entry('new.ts', ['ui-chat:chat/ChatFlow.tsx'])], [])
  assert.deepEqual(result.notRecorded, ['new.ts'])
  assert.deepEqual(result.changed, [])
})

test('compareIdentities 记录里的孤儿条目报告 orphaned', () => {
  const result = compareIdentities([], [recordFile('gone.ts', ['ui-chat:chat/ChatFlow.tsx'])])
  assert.deepEqual(result.orphaned, ['gone.ts'])
})

test('compareIdentities 记录来源缺少冒号时受控报告', () => {
  const entries = [entry('a.ts', ['ui-chat:chat/ChatFlow.tsx'])]
  const result = compareIdentities(entries, [recordFile('a.ts', ['ui-chatchat/ChatFlow.tsx'])])
  assert.equal(result.changed.length, 1)
  assert.equal(result.invalidSources.length, 1)
  assert.equal(result.invalidSources[0].local, 'a.ts')
  assert.match(result.invalidSources[0].reason, /来源格式错误/)
})

test('compareIdentities 清单来源非法时直接抛错（清单是编程错误）', () => {
  assert.throws(
    () => compareIdentities([entry('a.ts', ['ui-chatchat/ChatFlow.tsx'])], []),
    /来源格式错误/,
  )
})

test('compareIdentities 记录行缺少 sources 时按空来源报告', () => {
  const result = compareIdentities([entry('a.ts', ['ui-chat:chat/ChatFlow.tsx'])], [{ local: 'a.ts', kind: 'verbatim' }])
  assert.equal(result.changed.length, 1)
  assert.deepEqual(result.changed[0].reasons, ['sources'])
  assert.deepEqual(result.changed[0].recordedSources, [])
})

test('compareIdentities 记录里重复的 local 行必须报告而不是静默折叠', () => {
  const entries = [entry('a.ts', ['ui-chat:chat/ChatFlow.tsx'])]
  const result = compareIdentities(entries, [
    recordFile('a.ts', ['ui-chat:chat/ChatFlow.tsx']),
    recordFile('a.ts', ['ui-chat:chat/ChatView.tsx']),
  ])
  assert.deepEqual(result.duplicates, [{ side: 'record', local: 'a.ts' }])
  // 重复行本身已让身份不可信；比较以第一行为准，不再叠加 changed 噪声。
  assert.deepEqual(result.changed, [])
})

test('compareIdentities 完全相同的重复记录行也算重复', () => {
  const entries = [entry('a.ts', ['ui-chat:chat/ChatFlow.tsx'])]
  const row = recordFile('a.ts', ['ui-chat:chat/ChatFlow.tsx'])
  const result = compareIdentities(entries, [row, row])
  assert.deepEqual(result.duplicates, [{ side: 'record', local: 'a.ts' }])
  assert.deepEqual(result.changed, [])
})

test('compareIdentities 清单里重复的 local 条目必须报告', () => {
  const entries = [
    entry('a.ts', ['ui-chat:chat/ChatFlow.tsx']),
    entry('a.ts', ['ui-chat:chat/ChatFlow.tsx']),
  ]
  const result = compareIdentities(entries, [recordFile('a.ts', ['ui-chat:chat/ChatFlow.tsx'])])
  assert.deepEqual(result.duplicates, [{ side: 'manifest', local: 'a.ts' }])
})

test('countIdentityIssues 同一个 local 只计一次', () => {
  const identity = {
    notRecorded: ['a.ts'],
    orphaned: [],
    changed: [{ local: 'a.ts' }],
    invalidSources: [{ local: 'a.ts', source: 'x', reason: 'y' }],
    duplicates: [{ side: 'record', local: 'a.ts' }],
  }
  assert.equal(countIdentityIssues(identity), 1,
    '同一个 local 同时命中未记录/身份不一致/非法来源/重复时只应计一次')
  assert.equal(countIdentityIssues({
    notRecorded: ['a.ts', 'b.ts'],
    orphaned: ['c.ts'],
    changed: [],
    invalidSources: [],
    duplicates: [],
  }), 3)
  assert.equal(countIdentityIssues({}), 0)
})

// ── compareRecordPackages：记录包完整性 ─────────────────────────────────

test('compareRecordPackages 完整一致时没有任何差异', () => {
  const result = compareRecordPackages(PACKAGES, PACKAGES, name => PACKAGES[name].version)
  assert.deepEqual(result.missing, [])
  assert.deepEqual(result.orphaned, [])
  assert.deepEqual(result.unreadable, [])
  assert.deepEqual(result.mismatched, [])
  assert.deepEqual(result.stale, [])
})

test('compareRecordPackages 记录缺包必须报告', () => {
  const recordPackages = { ...PACKAGES }
  delete recordPackages['@deepseek-ai/dsh-client-ui-tool']
  const result = compareRecordPackages(recordPackages, PACKAGES, name => PACKAGES[name].version)
  assert.deepEqual(result.missing, ['@deepseek-ai/dsh-client-ui-tool'])
})

test('compareRecordPackages 记录孤儿包必须报告', () => {
  const recordPackages = {
    ...PACKAGES,
    '@deepseek-ai/dsh-client-ui-ghost': { version: '0.2.2-rc.1', recorded: '0.2.2-rc.1', sourceRoot: 'packages/client/ui-ghost/src' },
  }
  const result = compareRecordPackages(recordPackages, PACKAGES, name => PACKAGES[name]?.version ?? null)
  assert.deepEqual(result.orphaned, ['@deepseek-ai/dsh-client-ui-ghost'])
})

test('compareRecordPackages live 不可读必须报告而不是静默跳过', () => {
  const result = compareRecordPackages(PACKAGES, PACKAGES, name => name === '@deepseek-ai/dsh-client-ui-chat' ? null : PACKAGES[name].version)
  assert.deepEqual(result.unreadable, [{ name: '@deepseek-ai/dsh-client-ui-chat', reason: '包版本不可读' }])
})

test('compareRecordPackages live 版本错配必须报告', () => {
  const result = compareRecordPackages(PACKAGES, PACKAGES, name => name === '@deepseek-ai/dsh-client-ui-chat' ? '0.2.2-rc.3' : PACKAGES[name].version)
  assert.deepEqual(result.mismatched, [{
    name: '@deepseek-ai/dsh-client-ui-chat',
    recorded: PACKAGES['@deepseek-ai/dsh-client-ui-chat'].version,
    live: '0.2.2-rc.3',
  }])
})

test('compareRecordPackages 记录版本与 sourceRoot 过期必须报告', () => {
  const recordPackages = {
    ...PACKAGES,
    '@deepseek-ai/dsh-client-ui-chat': {
      version: PACKAGES['@deepseek-ai/dsh-client-ui-chat'].version,
      recorded: '0.2.1-rc.3',
      sourceRoot: 'packages/client/wrong-root',
    },
  }
  const result = compareRecordPackages(recordPackages, PACKAGES, name => PACKAGES[name].version)
  assert.equal(result.stale.length, 1)
  assert.equal(result.stale[0].name, '@deepseek-ai/dsh-client-ui-chat')
  assert.deepEqual(result.stale[0].fields, ['recorded', 'sourceRoot'])
})
