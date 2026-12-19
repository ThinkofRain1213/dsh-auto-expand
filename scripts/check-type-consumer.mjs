/**
 * 干净消费者类型检查。
 *
 * ## 为什么需要这一层
 *
 * `pnpm typecheck` 用仓库自己的 `tsconfig.json`：`skipLibCheck: true`、
 * `allowImportingTsExtensions: true`、并且带 `src/client/css-modules.d.ts`
 * 的通配声明。这三条都是**仓库内部的便利设置**，任何真实消费者都不会打开。
 * 于是「`types` 指向 `src/`」这类发布缺陷在本地永远绿：
 *
 *  - 相对导入带 `.ts`/`.tsx` 扩展名 → 消费者侧 TS5097；
 *  - `import css from './x.module.css'` → 消费者侧 TS2307；
 *  - `skipLibCheck: false` 时 `SlotMap` 的两处增强若类型不同 → TS2717。
 *
 * 本脚本因此跑**三个独立程序**（都由 `tests/type-consumer.spec.mjs` 断言）：
 *
 *  1. `tsconfig.json` —— 干净消费者：只用包名导入 `dsh-auto-expand` 与
 *     `dsh-auto-expand/client`，`skipLibCheck: false`，**必须 exit 0**；
 *  2. `tsconfig.official.json` —— 官方声明兼容性：同时加载官方
 *     `ui-plugin-manager` 的真实声明与本仓库的 `SlotMap` 增强，**必须没有
 *     TS2717**，且**任何诊断都不得来自本仓库文件**；
 *  3. `tsconfig.declarations.json` —— 完整声明清单：`lib/types/**` 下每一个
 *     `.d.ts` 都是根（两个公开入口之外的声明同样会被 `files: ["lib"]` 发布），
 *     **本仓库诊断必须为零、TS2717 必须为零**。
 *
 * 第 2、3 个程序允许上游诊断：官方发布声明引用了大量未随包发布的
 * devDependency（详见 `tests/fixtures/type-consumer/official-compat.ts`
 * 顶部注释）。把这些包装进 devDependencies 只会让「真实消费者仍然红」的
 * 假绿通过，因此这里只记录、不判失败；脚本同时断言这些包**没有**被重新装回
 * `devDependencies`（{@link UPSTREAM_NOISE_DEV_DEPENDENCIES}）。
 *
 * 夹具留在仓库内是刻意的：TypeScript 的**包自引用**（self-name resolution）
 * 会让 `import 'dsh-auto-expand'` 命中仓库根 `package.json` 的
 * `types`/`exports`，因此这里验证的正是**发布清单本身**，而不是另一份
 * 手工维护的路径映射。
 *
 * 用法：
 *   pnpm verify:types
 *   node --import ./scripts/ts-transform.mjs --test tests/type-consumer.spec.mjs
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 项目根目录（本文件在 `scripts/` 下）。 */
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** 消费者夹具目录。 */
export const CONSUMER_DIR = join(ROOT, 'tests', 'fixtures', 'type-consumer')

/** 本包名（自引用解析用）。 */
export const PACKAGE_NAME = 'dsh-auto-expand'

/** TypeScript 编译器入口（用 devDependency 里那一份，不依赖 PATH）。 */
export const TSC_ENTRY = join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')

/**
 * 必须存在的两个声明入口。
 *
 * 与 `package.json` 的 `types` / `exports` 一一对应：少任何一个，消费者侧都会
 * 退化成「类型不存在」或「去解析 src」。
 */
export const DECLARATION_ENTRIES = [
  'lib/types/index.d.ts',
  'lib/types/client/index.d.ts',
]

/** 类型声明产物的根目录（仓库相对、正斜杠）。 */
export const TYPES_ROOT = 'lib/types'

/** 把路径分隔符统一成 `/`。 */
export function toPosix(path) {
  return sep === '/' ? path : path.split(sep).join('/')
}

/**
 * 解析 `tsc` 的一行诊断。
 *
 * 两种形状都要认：
 *  - `path(line,col): error TS1234: message`
 *  - `error TS1234: message`（没有文件位置，例如配置错误）
 * @param {string} line - 一行输出。
 * @returns {{ file: string | null, line: number | null, column: number | null, code: string, message: string } | null} 诊断；非诊断行返回 null。
 */
export function parseDiagnostic(line) {
  const located = /^(.*?)\((\d+),(\d+)\): error (TS\d+): (.*)$/.exec(line)
  if (located !== null) {
    return {
      file: located[1],
      line: Number(located[2]),
      column: Number(located[3]),
      code: located[4],
      message: located[5],
    }
  }
  const bare = /^error (TS\d+): (.*)$/.exec(line)
  if (bare !== null) {
    return { file: null, line: null, column: null, code: bare[1], message: bare[2] }
  }
  return null
}

/**
 * 解析完整的 `tsc` 输出。
 * @param {string} output - 标准输出（`--pretty false`）。
 * @returns {NonNullable<ReturnType<typeof parseDiagnostic>>[]} 诊断列表。
 */
export function parseDiagnostics(output) {
  return output
    .split(/\r?\n/)
    .map(line => parseDiagnostic(line.trim()))
    .filter(diagnostic => diagnostic !== null)
}

/**
 * 一个诊断是否来自本仓库自己的文件。
 *
 * 上游（`node_modules/**`）允许出现声明打包缺陷；本仓库文件（`src/**`、
 * `lib/types/**`）出现的任何诊断都是真缺陷。无法定位的诊断按「本仓库」处理
 * （fail closed）。
 * @param {{ file: string | null }} diagnostic - 诊断。
 * @returns {boolean} 来自本仓库（或无法定位）时为真。
 */
export function isOwnDiagnostic(diagnostic) {
  if (diagnostic.file === null) return true
  const absolute = resolve(ROOT, diagnostic.file)
  // 夹具（`tests/fixtures/type-consumer/**`）也是「本仓库文件」：把夹具里的
  // 真实类型错误错分到上游，等于给坏掉的夹具发免死金牌。只有 `node_modules/**`
  // 才是上游。
  const own = [join(ROOT, 'src'), join(ROOT, TYPES_ROOT), CONSUMER_DIR]
  return own.some(directory => absolute === directory || absolute.startsWith(directory + sep))
}

/**
 * 运行一次 `tsc -p`。
 * @param {string} configName - 夹具目录下的 tsconfig 文件名。
 * @returns {{ code: number, output: string, diagnostics: ReturnType<typeof parseDiagnostics>, own: ReturnType<typeof parseDiagnostics>, upstream: ReturnType<typeof parseDiagnostics> }} 结果。
 */
export function runTsc(configName) {
  const result = spawnSync(process.execPath, [
    TSC_ENTRY,
    '--project', join(CONSUMER_DIR, configName),
    '--pretty', 'false',
  ], { cwd: ROOT, encoding: 'utf8' })
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
  const diagnostics = parseDiagnostics(output)
  return {
    code: result.status ?? 1,
    output,
    diagnostics,
    own: diagnostics.filter(diagnostic => isOwnDiagnostic(diagnostic)),
    upstream: diagnostics.filter(diagnostic => !isOwnDiagnostic(diagnostic)),
  }
}

/**
 * 干净消费者：只用包名导入本包两个公开入口。
 * @returns {ReturnType<typeof runTsc>} 结果；`code === 0` 才是通过。
 */
export function runCleanConsumer() {
  return runTsc('tsconfig.json')
}

/**
 * 官方声明兼容性：同时加载官方声明与本仓库的 `SlotMap` 增强。
 *
 * 上游诊断（官方声明引用了未发布的 devDependency）只记录；判据是
 * **没有 TS2717**，且**没有本仓库文件的诊断**。
 * @returns {ReturnType<typeof runTsc>} 结果。
 */
export function runOfficialCompat() {
  return runTsc('tsconfig.official.json')
}

/**
 * 完整声明清单程序：`lib/types/**` 下每一个 `.d.ts`，`skipLibCheck:false`。
 *
 * 两个公开入口只覆盖 `exports` 暴露的子树；`files: ["lib"]` 会把整棵
 * `lib/types/**` 原样发布，所以两个入口之外（`settings*.d.ts`、`flow/*.d.ts` …）
 * 的声明同样必须自洽。这个程序把它们**全部**作为根加载：
 *
 *  - 本仓库文件的诊断必须为零；
 *  - TS2717 必须为零；
 *  - 上游（`node_modules/**`）诊断只记录。
 * @returns {ReturnType<typeof runTsc>} 结果。
 */
export function runFullDeclarations() {
  return runTsc('tsconfig.declarations.json')
}

/**
 * 仅用于压住上游声明噪音、但不服务任何消费者/构建/兼容门禁的 devDependency。
 *
 * 官方 `ui-plugin-manager` 的声明引用了几个未随包发布的包。装进 devDependencies
 * 能让 `skipLibCheck:false` 的兼容程序少几条 TS2307，但那只是把上游噪音请进
 * 依赖清单：`pnpm typecheck` 有 `skipLibCheck:true`，真实消费者又只装
 * `dependencies` + `peerDependencies`。它们必须保持移除状态。
 */
export const UPSTREAM_NOISE_DEV_DEPENDENCIES = [
  '@deepseek-ai/dsh-api-remotes',
  '@deepseek-ai/dsh-client-ui-layout',
  '@deepseek-ai/dsh-client-ui-settings',
]

/**
 * 上述包里仍然出现在 `devDependencies` 的部分。
 * @param {string} [root] - 项目根（测试可指向受控夹具）。
 * @returns {string[]} 仍然存在的包名（按声明顺序）。
 */
export function upstreamNoiseDevDependencies(root = ROOT) {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const devDependencies = manifest.devDependencies ?? {}
  return UPSTREAM_NOISE_DEV_DEPENDENCIES.filter(name => devDependencies[name] !== undefined)
}

/**
 * 递归列出 `lib/types` 下所有 `.d.ts`。
 *
 * 读取失败**向上抛**：`catch { return }` 会把「构建没跑 / 目录被删」退化成
 * 空数组，调用方看到的是「没有声明产物」而不是「读取失败」，断言可能静默
 * 通过（或给出误导性的空清单）。
 * @param {string} [root] - 项目根。
 * @returns {string[]} 仓库相对、正斜杠、按字典序。
 */
export function declarationFiles(root = ROOT) {
  /** @type {string[]} */
  const files = []
  /**
   * 递归。
   * @param {string} directory - 绝对目录。
   */
  const walk = (directory) => {
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch (error) {
      throw new Error(`无法读取声明目录 ${toPosix(relative(root, directory)) || directory}：${error.message}`,
        { cause: error })
    }
    for (const entry of entries) {
      const absolute = join(directory, entry.name)
      if (entry.isDirectory()) walk(absolute)
      else if (entry.isFile() && entry.name.endsWith('.d.ts')) files.push(toPosix(relative(root, absolute)))
    }
  }
  walk(join(root, TYPES_ROOT))
  return files.sort()
}

/** 声明文件里所有 `from '…'` / `import '…'` / `import('…')` / `require('…')` 的说明符。 */
const SPECIFIER_PATTERNS = [
  /\bfrom\s*['"]([^'"]+)['"]/g,
  /\bimport\s*['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
]

/**
 * 从一个声明文件里取出全部**外部**模块说明符。
 * @param {string} source - 文件原文。
 * @returns {Set<string>} 外部说明符（跳过相对路径与 `node:` 内置）。
 */
export function externalSpecifiersOf(source) {
  /** @type {Set<string>} */
  const specifiers = new Set()
  for (const pattern of SPECIFIER_PATTERNS) {
    for (const match of source.matchAll(pattern)) {
      const specifier = match[1]
      if (specifier.startsWith('.')) continue
      if (specifier.startsWith('node:')) continue
      specifiers.add(specifier)
    }
  }
  return specifiers
}

/**
 * 从一个声明文件里取出全部**相对**说明符。
 * @param {string} source - 文件原文。
 * @returns {string[]} 相对说明符。
 */
export function relativeSpecifiersOf(source) {
  /** @type {string[]} */
  const specifiers = []
  for (const pattern of SPECIFIER_PATTERNS) {
    for (const match of source.matchAll(pattern)) {
      if (match[1].startsWith('.')) specifiers.push(match[1])
    }
  }
  return specifiers
}

/**
 * 说明符在声明产物里对应的落盘文件。
 *
 * `.ts` / `.tsx` 说明符按 TypeScript 的声明文件解析规则落到 `.d.ts`。
 * @param {string} directory - 声明文件所在目录（绝对）。
 * @param {string} specifier - 相对说明符。
 * @returns {string | null} 存在的绝对路径；不存在时返回 null。
 */
function resolveRelativeDeclaration(directory, specifier) {
  const base = resolve(directory, specifier)
  const candidates = [base]
  if (/\.tsx?$/.test(base)) candidates.push(base.replace(/\.tsx?$/, '.d.ts'))
  else candidates.push(`${base}.d.ts`)
  return candidates.find(candidate => existsSync(candidate)) ?? null
}

/**
 * 从两个公开声明入口出发，遍历可达声明图。
 * @param {string} [root] - 项目根。
 * @returns {{ files: string[], external: string[] }} 可达的仓库相对文件与外部包名（均按字典序）。
 */
export function reachableDeclarationGraph(root = ROOT) {
  /** @type {Set<string>} */
  const visited = new Set()
  /** @type {Set<string>} */
  const external = new Set()
  /** @type {string[]} */
  const queue = DECLARATION_ENTRIES.map(entry => join(root, entry))
  while (queue.length > 0) {
    const absolute = queue.shift()
    if (absolute === undefined) break
    const relativePath = toPosix(relative(root, absolute))
    if (visited.has(relativePath)) continue
    let source
    try {
      source = readFileSync(absolute, 'utf8')
    } catch {
      continue
    }
    visited.add(relativePath)
    for (const specifier of externalSpecifiersOf(source)) external.add(packageNameOf(specifier))
    for (const specifier of relativeSpecifiersOf(source)) {
      const resolved = resolveRelativeDeclaration(dirname(absolute), specifier)
      if (resolved !== null) queue.push(resolved)
    }
  }
  return { files: [...visited].sort(), external: [...external].sort() }
}

/**
 * 说明符对应的 npm 包名（`@scope/name/sub` → `@scope/name`）。
 * @param {string} specifier - 模块说明符。
 * @returns {string} 包名。
 */
export function packageNameOf(specifier) {
  const segments = specifier.split('/')
  return specifier.startsWith('@') ? segments.slice(0, 2).join('/') : segments[0]
}

/**
 * 声明图要求的包是否都在 `dependencies` / `peerDependencies` 里。
 *
 * 只看**可达**声明图（两个公开入口出发）：不可达的 `lib/types/**` 文件虽然
 * 会被发布，但 `exports` 不暴露它们，真实消费者无法 import；把它们的传递依赖
 * （`react`、官方 `/client` 声明图）塞进 peer 只会膨胀依赖而不增加任何保证。
 *
 * 只查 `devDependencies` 会让「本地能装、真实消费者装不上」的缺依赖通过：
 * 用户装的是 `dependencies` + `peerDependencies`，`devDependencies` 不会跟随。
 * @param {{ root?: string }} [options] - `root` 允许测试指向受控夹具。
 * @returns {{ checked: string[], missing: string[] }} 被检查的包与缺失的包（均按字典序）。
 */
export function undeclaredTypeDependencies(options = {}) {
  const root = options.root ?? ROOT
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const declared = new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
  ])
  const { external } = reachableDeclarationGraph(root)
  const checked = external.filter(name => name !== PACKAGE_NAME).sort()
  return { checked, missing: checked.filter(name => !declared.has(name)) }
}

/**
 * 找出声明产物里**无法解析**的相对导入。
 *
 * 手写的 `.d.ts` 输入不会被 `tsc` 复制到 `declarationDir`，于是发布的声明里会
 * 留下指向不存在文件的相对导入。它们目前不可达（`exports` 只暴露两个入口），
 * 但「发布自洽的公开类型声明」不能靠「恰好没人 import」成立。
 * @param {{ root?: string }} [options] - `root` 允许测试指向受控夹具。
 * @returns {{ from: string, specifier: string }[]} 悬空导入。
 */
export function danglingRelativeImports(options = {}) {
  const root = options.root ?? ROOT
  /** @type {{ from: string, specifier: string }[]} */
  const dangling = []
  for (const file of declarationFiles(root)) {
    const absolute = join(root, file)
    const source = readFileSync(absolute, 'utf8')
    for (const specifier of relativeSpecifiersOf(source)) {
      if (resolveRelativeDeclaration(dirname(absolute), specifier) !== null) continue
      dangling.push({ from: file, specifier })
    }
  }
  return dangling
}

/**
 * 判断本文件是否作为入口被执行。
 * @returns {boolean} 是否直接运行。
 */
function isMain() {
  if (typeof import.meta.main === 'boolean') return import.meta.main
  const entry = process.argv[1]
  if (entry === undefined) return false
  return resolve(entry) === resolve(fileURLToPath(import.meta.url))
}

if (isMain()) {
  const clean = runCleanConsumer()
  console.log(`干净消费者（skipLibCheck:false）：${clean.code === 0 ? 'PASS' : 'FAIL'}`)
  if (clean.diagnostics.length > 0) console.log(clean.output)

  const official = runOfficialCompat()
  const conflicts = official.diagnostics.filter(diagnostic => diagnostic.code === 'TS2717')
  console.log(`官方声明兼容性：TS2717 ${conflicts.length} 个，本仓库诊断 ${official.own.length} 个，`
    + `上游诊断 ${official.upstream.length} 个（上游缺陷只记录）`)
  for (const diagnostic of official.own) {
    console.log(`  ${diagnostic.file}(${diagnostic.line},${diagnostic.column}): ${diagnostic.code} ${diagnostic.message}`)
  }
  // 上游诊断只记录（不判失败）：它们是官方发布声明的缺依赖，不是本插件的
  // 公开类型面。打印出来是为了让报告能如实统计，而不是让它们静默消失。
  for (const diagnostic of official.upstream.slice(0, 10)) {
    console.log(`  [上游] ${diagnostic.file}(${diagnostic.line},${diagnostic.column}): `
      + `${diagnostic.code} ${diagnostic.message}`)
  }
  if (official.upstream.length > 10) {
    console.log(`  [上游] 其余 ${official.upstream.length - 10} 条省略`)
  }

  const { checked, missing } = undeclaredTypeDependencies()
  console.log(`可达声明图外部包：${checked.length} 个（${checked.join(', ')}）；`
    + `未声明：${missing.length === 0 ? '无' : missing.join(', ')}`)
  const dangling = danglingRelativeImports()
  console.log(`悬空相对导入：${dangling.length === 0 ? '无' : dangling.map(item => `${item.from} -> ${item.specifier}`).join(', ')}`)

  // 完整声明清单：两个公开入口之外的所有 .d.ts 同样会被 files:["lib"] 发布。
  const full = runFullDeclarations()
  const fullConflicts = full.diagnostics.filter(diagnostic => diagnostic.code === 'TS2717')
  const fullFiles = declarationFiles()
  console.log(`完整声明清单（${fullFiles.length} 个 .d.ts）：TS2717 ${fullConflicts.length} 个，`
    + `本仓库诊断 ${full.own.length} 个，上游诊断 ${full.upstream.length} 个（上游缺陷只记录）`)
  for (const diagnostic of full.own) {
    console.log(`  ${diagnostic.file}(${diagnostic.line},${diagnostic.column}): ${diagnostic.code} ${diagnostic.message}`)
  }

  // 上游声明噪音包必须保持移除：把它们装回来只是让「真实消费者仍然红」的
  // 假绿通过，并且会污染依赖清单。
  const noise = upstreamNoiseDevDependencies()
  console.log(`上游声明噪音包仍在 devDependencies：${noise.length === 0 ? '无' : noise.join(', ')}`)

  const failed = clean.code !== 0 || conflicts.length > 0 || official.own.length > 0
    || missing.length > 0 || dangling.length > 0
    || full.own.length > 0 || fullConflicts.length > 0 || noise.length > 0
  process.exit(failed ? 1 : 0)
}
