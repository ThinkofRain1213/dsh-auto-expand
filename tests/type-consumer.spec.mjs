/**
 * 公开 declarations 与干净消费者（Release Task 6）。
 *
 * 这一组测试守的是**发布出去的声明**，不是源码：
 *
 *  - `package.json` 的 `types` / `exports` 必须指向生成的 `lib/types/**`。
 *    指向 `src/**` 时，消费者会拿到带 `.ts` 扩展名的相对导入（TS5097）与
 *    `*.module.css`（TS2307）—— 本地 `pnpm typecheck` 因为
 *    `allowImportingTsExtensions` + 通配声明而全绿，缺陷只在真实消费者那里
 *    爆发。
 *  - 两个声明入口必须存在，并且 `lib/types/**` 里每一个 `.d.ts` 都由
 *    `pnpm build:types` 生成（`verify:release` 另行断言 tracked 精确）。
 *  - 干净消费者（`skipLibCheck:false`，只用包名导入）必须 exit 0。
 *  - 官方 `PluginConfigViewProps` 必须是**真实类型导入**，不能再用空接口
 *    镜像：镜像与官方声明合并时类型不同，`skipLibCheck:false` 下 TS2717。
 *  - 声明图引用的每个外部包都必须在 `dependencies` / `peerDependencies` 里；
 *    只出现在 `devDependencies` 时真实消费者装不上。
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import ts from 'typescript'
import {
  CONSUMER_DIR,
  DECLARATION_ENTRIES,
  ROOT,
  danglingRelativeImports,
  declarationFiles,
  externalSpecifiersOf,
  isOwnDiagnostic,
  runCleanConsumer,
  runFullDeclarations,
  runOfficialCompat,
  undeclaredTypeDependencies,
  upstreamNoiseDevDependencies,
} from '../scripts/check-type-consumer.mjs'

/** 根清单。 */
const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

/** 读取一个仓库相对文件。 */
function read(relativePath) {
  return readFileSync(join(ROOT, relativePath), 'utf8')
}

// ── 发布清单：types / exports 指向产物 ────────────────────────────────

test('package.json 的 types 指向生成的声明产物，而不是 src', () => {
  assert.equal(manifest.types, './lib/types/index.d.ts',
    'types 必须指向 lib/types/index.d.ts：指向 src 会让消费者编译源码（TS5097/TS2307）')
  assert.equal(manifest.exports?.['.']?.types, './lib/types/index.d.ts')
  assert.equal(manifest.exports?.['./client']?.types, './lib/types/client/index.d.ts')
  for (const [subpath, target] of [['.', manifest.types], ['./client', manifest.exports?.['./client']?.types]]) {
    assert.doesNotMatch(String(target), /(?:^|\/)src\//,
      `exports["${subpath}"].types 不得指向 src：${target}`)
  }
})

test('两个声明入口都存在', () => {
  for (const entry of DECLARATION_ENTRIES) {
    assert.ok(existsSync(join(ROOT, entry)), `缺少声明入口 ${entry} —— 请先 pnpm build:types`)
  }
})

test('build:types 是 tsc -p tsconfig.types.json，并接入正常 build', () => {
  assert.equal(manifest.scripts?.['build:types'], 'tsc -p tsconfig.types.json',
    'build:types 必须就是 tsc -p tsconfig.types.json（brief 的固定接口）')
  const build = manifest.scripts?.build ?? ''
  assert.match(build, /build:types/,
    'build 必须包含 build:types：否则未来任何一次 pnpm build 都会漏掉声明产物')
})

test('tsconfig.types.json 用 brief 指定的四个选项', () => {
  // tsconfig 是 JSONC（允许注释），不能用 JSON.parse。
  const { config, error } = ts.readConfigFile(join(ROOT, 'tsconfig.types.json'), ts.sys.readFile)
  assert.equal(error, undefined, `tsconfig.types.json 不可解析：${error?.message}`)
  assert.equal(config.compilerOptions?.noEmit, false)
  assert.equal(config.compilerOptions?.emitDeclarationOnly, true)
  assert.equal(config.compilerOptions?.declarationDir, 'lib/types')
  assert.equal(config.compilerOptions?.rewriteRelativeImportExtensions, true)
})

// ── 干净消费者 ────────────────────────────────────────────────────────

test('干净消费者（skipLibCheck:false）编译通过', () => {
  const result = runCleanConsumer()
  assert.equal(result.code, 0,
    `干净消费者必须 exit 0。实际诊断：\n${result.output}`)
  assert.deepEqual(result.diagnostics, [],
    `干净消费者不得有任何诊断：\n${result.output}`)
})

test('干净消费者的 tsconfig 不继承仓库设置', () => {
  const config = JSON.parse(read('tests/fixtures/type-consumer/tsconfig.json'))
  assert.equal(config.extends, undefined, '消费者不得 extends 仓库 tsconfig（那会带进 allowImportingTsExtensions）')
  assert.equal(config.compilerOptions.skipLibCheck, false,
    'skipLibCheck 必须为 false：true 会静默跳过 TS2717 这类声明合并错误')
  assert.equal(config.compilerOptions.allowImportingTsExtensions, undefined,
    '消费者不会打开 allowImportingTsExtensions：打开就等于允许发布 src 相对导入')
})

// ── 官方声明兼容性 ────────────────────────────────────────────────────

test('官方声明合并不得产生 TS2717（真实类型而不是空镜像）', () => {
  const result = runOfficialCompat()
  const conflicts = result.diagnostics.filter(diagnostic => diagnostic.code === 'TS2717')
  assert.deepEqual(conflicts, [],
    'SlotMap 的两处 plugins.bundle.config 声明类型必须相同：空接口镜像会报 TS2717')
  assert.deepEqual(result.own, [],
    `本仓库文件不得在官方声明程序里产生任何诊断：\n${result.output}`)
  // 上游诊断只记录、不判失败，但它们必须真的都在 `node_modules/**`：
  // 夹具（tests/fixtures/type-consumer/**）一旦被错分到上游，夹具里的真实
  // 类型错误就会静默消失。这里逐条钉死归属。
  for (const diagnostic of result.upstream) {
    assert.match(diagnostic.file ?? '', /node_modules/,
      `上游诊断必须位于 node_modules（夹具/本仓库文件不得被算作上游）：\n${result.output}`)
  }
  assert.equal(result.own.length + result.upstream.length, result.diagnostics.length,
    '每条诊断都必须被明确归类为本仓库或上游')
})

test('slot-declarations.ts 从官方包导入 PluginConfigViewProps，不再本地镜像', () => {
  const source = read('src/client/contract/slot-declarations.ts')
  assert.match(source,
    /import\s+type\s*\{[^}]*\bPluginConfigViewProps\b[^}]*\}\s*from\s*['"]@deepseek-ai\/dsh-client-ui-plugin-manager\/client['"]/,
    '必须从官方 @deepseek-ai/dsh-client-ui-plugin-manager/client 做 type-only 导入')
  assert.doesNotMatch(source, /export\s+interface\s+PluginConfigViewProps\b/,
    '不得再声明本地 PluginConfigViewProps 镜像（空接口与官方类型不同，skipLibCheck:false 下 TS2717）')
  // 槽位增强本身必须保留：kind/scope/owner 三件套逐字一致。
  assert.match(source,
    /'plugins\.bundle\.config':\s*\{\s*kind:\s*'keyed'\s*;?\s*scope:\s*'root'\s*;?\s*owner:\s*PluginConfigViewProps\s*;?\s*\}/s,
    'plugins.bundle.config 的 SlotMap 增强必须保留原样（kind: keyed、scope: root、owner: PluginConfigViewProps）')
})

// ── 依赖契约 ──────────────────────────────────────────────────────────

test('可达声明图引用的外部包都在 dependencies / peerDependencies 里', () => {
  const { checked, missing } = undeclaredTypeDependencies()
  assert.deepEqual(checked, ['@deepseek-ai/cordis', '@deepseek-ai/schemastery'],
    '两个公开入口的可达声明图应当只需要 cordis 与 schemastery；新增外部引用必须同步 peer/dependency')
  assert.deepEqual(missing, [],
    `这些包只被声明图引用却没有声明为 dependency/peer：${missing.join(', ')}`
    + '（只放 devDependencies 时真实消费者装不上）')
})

test('声明产物里没有悬空的相对导入', () => {
  // `tsc` 不会把手写的 `.d.ts` 输入（src/client/contract/client-services.d.ts）
  // 复制到 declarationDir，于是 settings.d.ts 会留下一个指向不存在文件的导入。
  // 它目前不可达，但「发布自洽」不能靠「恰好没人 import」成立。
  const dangling = danglingRelativeImports()
  assert.deepEqual(dangling, [],
    `声明产物存在无法解析的相对导入：${JSON.stringify(dangling)}`
    + '（pnpm build 应当运行 scripts/copy-type-declarations.mjs 补齐）')
})

test('官方 plugin-manager 同时是 devDependency 与 peer（>=0.2.2-rc.1 <0.2.3）', () => {
  const name = '@deepseek-ai/dsh-client-ui-plugin-manager'
  assert.equal(manifest.devDependencies?.[name], '0.2.2-rc.2',
    '构建与夹具需要精确的官方版本')
  assert.equal(manifest.peerDependencies?.[name], '>=0.2.2-rc.1 <0.2.3',
    '运行时由 shell 提供：peer 范围必须与 dsh.client.inject 的其他客户端包一致')
  assert.ok((manifest.dsh?.client?.inject ?? []).includes(name),
    'dsh.client.inject 必须包含它（否则插件加载顺序无法保证）')
})

test('lib/types 下每个 .d.ts 都由构建生成（无遗留手写声明）', () => {
  const files = declarationFiles()
  assert.ok(files.length > 0, 'lib/types 必须包含声明产物')
  for (const entry of DECLARATION_ENTRIES) {
    assert.ok(files.includes(entry), `声明入口 ${entry} 必须出现在 lib/types 产物清单里`)
  }
  // 声明产物不应包含 sourcemap（会额外产生大量入库文件）。
  assert.ok(!files.some(file => file.endsWith('.d.ts.map')),
    '不生成 declarationMap：产物只需 .d.ts')
})

// ── 依赖收缩：仅用于压住上游声明噪音的三个包 ──────────────────────────
//
// 这三个包曾经为了让官方 `ui-plugin-manager` 的声明图「看起来能解析」而装进
// devDependencies。它们不是本仓库任何声明、构建或门禁的真实依赖：
//
//  - `pnpm typecheck` 的 `skipLibCheck: true` 本来就会跳过 `.d.ts` 里的
//    TS2307，装上它们是把上游噪音「请进」依赖清单；
//  - 真实消费者只装 `dependencies` + `peerDependencies`，devDependencies
//    根本不跟随，所以它们不改善任何发布保证。
//
// 因此这里同时钉死三件事：package.json 不再声明、锁文件 importer 不再解析、
// 夹具与门禁不再引用。移除后干净消费者必须仍为 0 诊断、官方兼容程序必须仍为
// 0 本仓库诊断 / 0 TS2717 —— 否则「移除」只是把真实门禁弄红。

test('三个上游声明噪音包不得作为 devDependency 存在', () => {
  assert.deepEqual(upstreamNoiseDevDependencies(), [],
    '这些包只为压掉上游声明噪音而存在，不服务任何消费者/构建/兼容门禁')
  for (const name of ['@deepseek-ai/dsh-api-remotes', '@deepseek-ai/dsh-client-ui-layout',
    '@deepseek-ai/dsh-client-ui-settings']) {
    assert.equal(manifest.devDependencies?.[name], undefined,
      `${name} 不得出现在 devDependencies`)
  }
})

test('三个上游声明噪音包没有留在 pnpm-lock 的 importer 里', () => {
  const lock = read('pnpm-lock.yaml')
  for (const name of ['@deepseek-ai/dsh-api-remotes', '@deepseek-ai/dsh-client-ui-layout',
    '@deepseek-ai/dsh-client-ui-settings']) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // importer 的键固定缩进 6 空格（`importers:\n  .:\n    devDependencies:` 之下）。
    // 只匹配**直接声明**；作为其它包的传递解析结果（`packages:` 段）允许保留。
    assert.doesNotMatch(lock, new RegExp(`^ {6}'?${escaped}'?:$`, 'm'),
      `${name} 不得作为直接 devDependency 留在锁文件 importer 里`)
  }
})

test('夹具与门禁不再引用这三个包（移除不是靠别处兜底）', () => {
  const sources = [
    read('tests/fixtures/type-consumer/index.ts'),
    read('tests/fixtures/type-consumer/official-compat.ts'),
    read('tests/fixtures/type-consumer/tsconfig.json'),
    read('tests/fixtures/type-consumer/tsconfig.official.json'),
    read('tests/fixtures/type-consumer/tsconfig.declarations.json'),
  ]
  const forbidden = new Set(['@deepseek-ai/dsh-api-remotes', '@deepseek-ai/dsh-client-ui-layout',
    '@deepseek-ai/dsh-client-ui-settings'])
  for (const source of sources) {
    for (const specifier of externalSpecifiersOf(source)) {
      assert.ok(!forbidden.has(specifier),
        `夹具不得 import ${specifier}：那是上游声明噪音，不是本插件的公开类型面`)
    }
  }
})

// ── 完整声明清单（49 个 .d.ts，而不是两个入口）───────────────────────

test('完整声明清单程序：53 个 .d.ts 零本仓库诊断、零 TS2717', () => {
  const files = declarationFiles()
  // 两个公开入口之外，`lib/types/**` 里的每个声明都会被 `files: ["lib"]`
  // 原样发布。只编译两个入口会让「发布出去的其它声明坏了」无人发现。
  assert.equal(files.length, 53,
    `lib/types 的声明清单数量变化：实际 ${files.length} 个。新增/删除声明时请同步本断言`)
  const result = runFullDeclarations()
  assert.deepEqual(result.own, [],
    `完整声明清单里不得有任何本仓库文件的诊断：\n${result.output}`)
  const conflicts = result.diagnostics.filter(diagnostic => diagnostic.code === 'TS2717')
  assert.deepEqual(conflicts, [],
    `完整声明清单不得产生 TS2717（SlotMap 增强回归）：\n${result.output}`)
  for (const diagnostic of result.upstream) {
    assert.match(diagnostic.file ?? '', /node_modules/,
      `完整声明清单的上游诊断必须位于 node_modules：\n${result.output}`)
  }
})

// ── 显式失败：不可读的声明目录不能退化成「空清单」───────────────────

test('declarationFiles 在声明目录缺失时显式失败', () => {
  // 曾经 `catch { return }` 把「目录不存在」变成空数组：调用方看到的是
  // 「没有声明产物」而不是「构建没跑」，断言于是可能静默通过。
  assert.throws(() => declarationFiles(CONSUMER_DIR),
    /lib[\\/]types/,
    '声明目录不可读时必须抛出带路径的错误，而不是返回空清单')
})

test('夹具里的诊断归类为本仓库（own），只有 node_modules 算上游', () => {
  assert.equal(isOwnDiagnostic({ file: 'tests/fixtures/type-consumer/index.ts' }), true,
    '夹具里的类型错误必须算本仓库：否则坏掉的夹具会被当成可忽略的上游噪音')
  assert.equal(isOwnDiagnostic({ file: 'lib/types/index.d.ts' }), true)
  assert.equal(isOwnDiagnostic({ file: 'src/client/index.ts' }), true)
  assert.equal(isOwnDiagnostic({ file: 'node_modules/@deepseek-ai/x/index.d.ts' }), false)
  assert.equal(isOwnDiagnostic({ file: null }), true, '无法定位的诊断必须 fail closed')
})
