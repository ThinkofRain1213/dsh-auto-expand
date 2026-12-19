/**
 * 克隆清单的自检。
 *
 * 漂移检测的价值完全取决于清单是否完整：**新增克隆文件却忘了登记**时，
 * `pnpm drift` 会静默漏掉它，比没有漂移检测更危险（给人虚假的安全感）。
 *
 * 断言分五组：
 *  1. 清单里的每个 `local` 都真实存在（改名/删除后清单必须同步）；
 *  2. 源码里每个声明了「克隆自」的文件都在清单里；
 *  3. 每个条目的 `sources` 都是合法、可解析的来源，`kind` 只有两种；
 *  4. 清单引用的每个包短名都在 PACKAGES 里声明了版本与源码根；
 *  5. 插件实际依赖的五个包都有来源登记，`slot-declarations.ts` 不得漏登记。
 *
 * 注意：这里**不再**硬编码「至少 15 个声明文件」这类阈值，也不再把包短名
 * 写死成 `ui-chat` / `ui-conversation` 两个——那两者都会让检测在清单扩张时
 * 空转。防漏登记由明确的代表性文件断言承担。
 */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'
import {
  ENTRIES, PACKAGES, PACKAGE_ALIASES, normalizeSource, resolveSource,
} from '../scripts/upstream-manifest.mjs'
import { PROJECT_ROOT, resolveCheckout } from '../scripts/upstream-io.mjs'

/** 插件实际依赖、必须有来源登记的包短名。 */
const REQUIRED_PACKAGES = [
  'ui-tool', 'ui-slots', 'ui-settings', 'ui-plugin-manager', 'ui-primitives',
  // `LocaleService.register(ns, dicts)` 的真实声明在 locale 包；漏登记时
  // 上游改签名不会进入漂移检测。
  'locale',
]

/** 必须在扫描结果里出现的代表性克隆文件（防止检测逻辑空转）。 */
const REPRESENTATIVE_CLONES = [
  'src/client/assistant/AutoAssistantMarkdown.tsx',
  'src/client/flow/AutoFlow.tsx',
  'src/client/flow/flow-utils.ts',
  'src/client/contract/chat-contract.ts',
  'src/client/contract/slot-declarations.ts',
]

/**
 * 把平台路径转成正斜杠。
 * @param path - 平台路径。
 * @returns 正斜杠路径。
 */
function toPosix(path) {
  return sep === '/' ? path : path.split(sep).join('/')
}

/**
 * 递归收集目录下的源码与样式文件。
 * @param directory - 起始目录。
 * @param out - 收集结果的数组。
 */
function collectSources(directory, out) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const absolute = join(directory, entry.name)
    if (entry.isDirectory()) {
      collectSources(absolute, out)
      continue
    }
    if (!/\.(?:ts|tsx|css)$/.test(entry.name)) continue
    out.push(toPosix(relative(PROJECT_ROOT, absolute)))
  }
}

/**
 * 读取文件头 16 行（出处固定写在文件头部）。
 * @param file - 相对项目根的路径。
 * @returns 头部文本。
 */
function readHead(file) {
  return readFileSync(join(PROJECT_ROOT, file), 'utf8').split('\n').slice(0, 16).join('\n')
}

/**
 * 判断文件头是否声明了克隆出处。
 * @param head - 头部文本。
 * @returns 是否声明。
 */
function declaresClone(head) {
  return head.includes('克隆自') || /上游：@deepseek-ai\//.test(head)
}

test('清单里的每个本地文件都存在', () => {
  const missing = ENTRIES
    .filter(entry => !existsSync(join(PROJECT_ROOT, entry.local)))
    .map(entry => entry.local)
  assert.deepEqual(missing, [], `以下清单条目指向不存在的文件：\n${missing.join('\n')}`)
})

test('每个克隆文件都已在清单里登记', () => {
  const files = []
  collectSources(join(PROJECT_ROOT, 'src', 'client'), files)
  const registered = new Set(ENTRIES.map(entry => entry.local))

  const declared = new Set()
  for (const file of files) {
    if (declaresClone(readHead(file))) declared.add(file)
  }

  const unregistered = [...declared].filter(file => !registered.has(file))
  assert.deepEqual(unregistered, [],
    `以下文件声明了克隆出处但未在 scripts/upstream-manifest.mjs 登记，\n`
    + `漂移检测会漏掉它们：\n${unregistered.join('\n')}`)

  // 防空转：扫描结果必须覆盖代表性克隆文件（而不是硬编码一个总数阈值）。
  for (const file of REPRESENTATIVE_CLONES) {
    assert.ok(declared.has(file),
      `扫描没有识别到 ${file} 的克隆出处；检测逻辑可能已失效（注释写法变了？）`)
  }
})

test('清单里每个条目都有至少一个合法的上游来源', () => {
  const locals = new Set()
  for (const entry of ENTRIES) {
    assert.ok(!locals.has(entry.local), `清单里出现重复的本地文件：${entry.local}`)
    locals.add(entry.local)
    assert.ok(Array.isArray(entry.sources) && entry.sources.length > 0,
      `${entry.local} 没有上游来源`)
    assert.ok(entry.kind === 'verbatim' || entry.kind === 'partial',
      `${entry.local} 的 kind 必须是 verbatim 或 partial，实际 ${entry.kind}`)
    const normalized = entry.sources.map(source => normalizeSource(source).source)
    assert.equal(new Set(normalized).size, normalized.length,
      `${entry.local} 的来源存在重复：${normalized.join(', ')}`)
    for (const source of normalized) {
      assert.match(source, /^[a-z][a-z0-9-]*:.+$/, `${entry.local} 的来源格式错误：${source}`)
    }
  }
})

test('清单引用的包都在 PACKAGES 里声明了版本与源码根', () => {
  const aliases = new Set(Object.keys(PACKAGE_ALIASES))
  for (const entry of ENTRIES) {
    for (const source of entry.sources) {
      const { alias, package: name } = normalizeSource(source)
      assert.ok(aliases.has(alias), `${entry.local} 引用了未知的包短名：${alias}`)
      assert.ok(Object.hasOwn(PACKAGES, name), `${entry.local} 引用的包未在 PACKAGES 声明：${name}`)
    }
  }
  for (const [alias, name] of Object.entries(PACKAGE_ALIASES)) {
    assert.ok(Object.hasOwn(PACKAGES, name), `别名 ${alias} 指向未声明的包：${name}`)
  }
  for (const [name, info] of Object.entries(PACKAGES)) {
    assert.match(name, /^@deepseek-ai\//, `包名不合法：${name}`)
    assert.match(info.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, `${name} 的版本号不合法：${info.version}`)
    assert.match(info.sourceRoot, /^packages\/(?:client|extensions)\/[a-z-]+\/src(?:\/client)?$/,
      `${name} 的 sourceRoot 不合法：${info.sourceRoot}`)
    assert.ok(Object.values(PACKAGE_ALIASES).includes(name), `${name} 没有对应的包短名`)
  }
})

test('插件实际依赖的官方包都有来源登记', () => {
  const referenced = new Set(ENTRIES.flatMap(entry => entry.sources.map(source => normalizeSource(source).alias)))
  for (const alias of REQUIRED_PACKAGES) {
    assert.ok(Object.hasOwn(PACKAGE_ALIASES, alias), `PACKAGE_ALIASES 缺少 ${alias}`)
    assert.ok(referenced.has(alias),
      `没有任何清单条目引用 ${alias}；该包的漂移不会进入检测`)
  }
})

test('slot-declarations.ts 已登记为 ui-plugin-manager 的部分来源', () => {
  const declared = ENTRIES.find(entry => entry.local === 'src/client/contract/slot-declarations.ts')
  assert.ok(declared !== undefined,
    'src/client/contract/slot-declarations.ts 是 ui-plugin-manager 槽位声明的最小重实现，必须登记')
  assert.equal(declared.kind, 'partial')
  const sources = new Set(declared.sources.map(source => normalizeSource(source).source))
  assert.ok(sources.has('ui-plugin-manager:slot-contract.ts'),
    `slot-declarations.ts 必须以 ui-plugin-manager:slot-contract.ts 为来源，实际：${[...sources].join(', ')}`)
})

test('client-services.d.ts 只登记真实镜像的上游来源', () => {
  const entry = ENTRIES.find(item => item.local === 'src/client/contract/client-services.d.ts')
  assert.ok(entry !== undefined, 'client-services.d.ts 必须登记来源')
  assert.equal(entry.kind, 'partial')
  const sources = new Set(entry.sources.map(source => normalizeSource(source).source))
  assert.deepEqual([...sources].sort(), [
    // `ConfigFormSnapshot` / `ConfigForm` 声明在 config-form-types.ts。
    'locale:index.ts',
    // `ConfigForms` 服务声明在 config-form.ts。
    'ui-settings:config-form-types.ts',
    'ui-settings:config-form.ts',
  ])
  // 本文件没有镜像 slot-contract.ts 的任何类型（槽位契约由
  // slot-declarations.ts 另行登记），多记会让该上游文件的变化误报。
  assert.ok(!sources.has('ui-plugin-manager:slot-contract.ts'),
    'client-services.d.ts 没有镜像 slot-contract.ts 的任何类型，不得登记该来源')
})

test('AutoToolCallTree.tsx 的来源与真实 props 消费一致', () => {
  const entry = ENTRIES.find(item => item.local === 'src/client/tool/AutoToolCallTree.tsx')
  assert.ok(entry !== undefined, 'AutoToolCallTree.tsx 必须登记来源')
  assert.equal(entry.kind, 'partial')
  const sources = new Set(entry.sources.map(source => normalizeSource(source).source))
  // 渲染包裹：官方 `ToolCallTree` 原样渲染在包裹层里（memo 依赖、node 透传）。
  assert.ok(sources.has('ui-tool:tool/ToolCallTree.tsx'))
  // `ToolTreeProps`（`node` / `inspectCall` / `useDisclosure` 的字段名）声明在
  // ui-tool 的 contract/slots.ts；只读 props 的包裹层同样依赖这份形状。
  assert.ok(sources.has('ui-tool:contract/slots.ts'),
    `AutoToolCallTree.tsx 依赖 ToolTreeProps 的字段形状，实际来源：${[...sources].join(', ')}`)
})

test('locale 来源在上游快照里确实声明 LocaleService.register', t => {
  const checkout = resolveCheckout([])
  if (checkout === null) {
    t.skip('找不到上游 checkout（DSH_SOURCE_CHECKOUT 未设置且无同级 checkout）')
    return
  }
  const resolved = resolveSource('locale:index.ts', checkout)
  assert.ok(existsSync(resolved.path), `locale 来源不存在：${resolved.path}`)
  const text = readFileSync(resolved.path, 'utf8')
  assert.match(text, /export class LocaleRuntime/, 'locale 服务实现应声明 LocaleRuntime')
  assert.match(text, /register\(ns: string, localeOrDicts: string \| Record<string, LocaleDict>, dict\?: LocaleDict\)/,
    'LocaleRuntime.register(ns, dicts) 重载应存在于该来源')
})

test('清单本地路径必须是项目内相对路径', () => {
  for (const entry of ENTRIES) {
    assert.ok(!entry.local.startsWith('/') && !/^[A-Za-z]:/.test(entry.local),
      `清单本地路径必须是相对路径：${entry.local}`)
    assert.ok(!entry.local.split('/').includes('..'), `清单本地路径不得包含 ..：${entry.local}`)
    assert.ok(!entry.local.includes('\\'), `清单本地路径必须使用正斜杠：${entry.local}`)
  }
})
