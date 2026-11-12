/**
 * 把声明图里**只以 `.d.ts` 形式存在**的源码文件补进 `lib/types/`。
 *
 * ## 为什么需要这一步
 *
 * `tsc` 的 declaration 产物只包含从 `.ts`/`.tsx` **生成**的 `.d.ts`：手写的
 * `.d.ts` 输入（本仓库的 `src/client/contract/client-services.d.ts`）不会被
 * 复制到 `declarationDir`。于是发布的 `lib/types/client/settings.d.ts` 里会留下
 *
 *     import type { … } from './contract/client-services.d.ts';
 *
 * 一个指向不存在文件的相对导入。
 *
 * 目前它**不可达**（`exports` 只暴露 `.` 与 `./client` 两个入口），所以干净
 * 消费者仍然是绿的；但「发布自洽的公开类型声明」不能靠「恰好没人 import」
 * 成立：任何人用 `skipLibCheck:false` 打开 `lib/types` 下的文件，都会拿到
 * 一条无法解析的导入。
 *
 * ## 为什么是复制而不是改源码
 *
 * 这些 `.d.ts` 文件同时是**漂移记录的输入**（`spec/upstream.json` 的
 * `local` 路径）与 `files` 里的源码（`./src/*` 导出）。把它们改名成 `.ts`
 * 会同时破坏 drift 与发布清单。复制一份到 `lib/types` 是纯构建期动作，
 * 不改动任何权威文件。
 *
 * ## 边界
 *
 * 只处理**相对**说明符；外部包（`@deepseek-ai/*`、`react` …）由消费者自己
 * 安装，绝不能复制进产物。找不到源码时**失败**而不是静默跳过：静默跳过等于
 * 把悬空导入留在发布包里。
 *
 * ## 为什么必须按内容刷新
 *
 * 镜像一旦存在（上一次构建留下的 `lib/types`），「目标存在」就不再是
 * 「与源码一致」的证明：源码改动后相对导入仍然能解析，只是解析到**旧字节**，
 * 于是发布包带着过期的公开类型通过全部门禁。因此目标存在时要比较内容：
 * 不同就覆盖，相同才跳过（幂等）。
 *
 * 用法（由 `pnpm build` 在 `build:types` 之后调用）：
 *   node scripts/copy-type-declarations.mjs
 */
import { copyFileSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 项目根目录（本文件在 `scripts/` 下）。 */
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** 声明产物目录（仓库相对）。 */
export const TYPES_ROOT = 'lib/types'

/** 源码目录（仓库相对）。 */
export const SOURCE_ROOT = 'src'

/**
 * 列出 `lib/types` 下全部 `.d.ts`（仓库相对、正斜杠）。
 * @param {string} root - 项目根。
 * @returns {string[]} 声明文件。
 */
function declarationFiles(root) {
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
    } catch {
      return
    }
    for (const entry of entries) {
      const absolute = join(directory, entry.name)
      if (entry.isDirectory()) walk(absolute)
      else if (entry.isFile() && entry.name.endsWith('.d.ts')) files.push(absolute)
    }
  }
  walk(join(root, TYPES_ROOT))
  return files
}

/**
 * 说明符在声明产物里可能对应的落盘路径。
 *
 * `.ts` / `.tsx` 说明符在 `.d.ts` 里按「`.d.ts` 优先」解析（TypeScript 的
 * 声明文件解析规则），所以三种候选都要试。
 * @param {string} directory - 声明文件所在目录。
 * @param {string} specifier - 相对说明符。
 * @returns {string[]} 候选绝对路径（按优先级）。
 */
function candidatesOf(directory, specifier) {
  const base = resolve(directory, specifier)
  const candidates = [base]
  if (/\.tsx?$/.test(base)) candidates.push(base.replace(/\.tsx?$/, '.d.ts'))
  else candidates.push(`${base}.d.ts`)
  return candidates
}

/**
 * 声明产物里每个相对导入对应的手写 `.d.ts` 镜像。
 *
 * 两类都要处理：
 *  - `missing`：目标不存在（`tsc` 不会把手写 `.d.ts` 输入复制到
 *    `declarationDir`）；
 *  - `stale`：目标存在但内容与源码不同——只按「目标是否存在」判断会永远保留
 *    上一次构建的旧字节，发布过期的公开类型。
 *
 * 只有「目标存在 + 源码是 `.d.ts` + 内容不同」才算 `stale`：生成的声明对应
 * 源码是 `.ts`/`.tsx`，其 `.d.ts` 源码路径不存在，因此不会被误复制。
 * @param {string} [root] - 项目根（测试可指向受控夹具）。
 * @returns {{ from: string, specifier: string, source: string, target: string, status: 'missing' | 'stale' }[]} 需要处理的镜像项（`source` / `target` 为绝对路径）。
 */
export function declarationMirrors(root = ROOT) {
  const typesRoot = join(root, TYPES_ROOT)
  /** @type {{ from: string, specifier: string, source: string, target: string, status: 'missing' | 'stale' }[]} */
  const mirrors = []
  for (const file of declarationFiles(root)) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(/(?:from\s*|import\s*\(\s*|\bimport\s+)['"](\.[^'"]+)['"]/g)) {
      const specifier = match[1]
      const candidates = candidatesOf(dirname(file), specifier)
      const existing = candidates.find(candidate => existsSync(candidate))
      if (existing !== undefined) {
        // 目标已存在：只有手写 `.d.ts` 镜像才需要按内容刷新。越界（`../` 逃出
        // lib/types）的说明符不参与，避免把源码目录之外的路径当镜像。
        const mirror = relative(typesRoot, existing)
        if (mirror === '' || mirror.startsWith('..') || isAbsolute(mirror)) continue
        const sourcePath = join(root, SOURCE_ROOT, mirror)
        if (!sourcePath.endsWith('.d.ts') || !existsSync(sourcePath)) continue
        if (readFileSync(sourcePath).equals(readFileSync(existing))) continue
        mirrors.push({
          from: relative(root, file).split('\\').join('/'),
          specifier,
          source: sourcePath,
          target: existing,
          status: 'stale',
        })
        continue
      }
      // 声明产物镜像 `src` 的目录结构（rootDir 推断为 src），因此源码路径可由
      // 「相对 lib/types 的路径」直接还原。
      const target = candidates[0]
      const sourcePath = join(root, SOURCE_ROOT, relative(typesRoot, target))
      mirrors.push({
        from: relative(root, file).split('\\').join('/'),
        specifier,
        source: sourcePath,
        target,
        status: 'missing',
      })
    }
  }
  return mirrors
}

/**
 * 找出声明产物里无法解析的相对导入，并映射回源码文件。
 * @param {string} [root] - 项目根。
 * @returns {{ from: string, specifier: string, source: string, target: string }[]} 缺失的手写声明（仓库相对路径）。
 */
export function missingDeclarationImports(root = ROOT) {
  return declarationMirrors(root)
    .filter(item => item.status === 'missing')
    .map(({ from, specifier, source, target }) => ({ from, specifier, source, target }))
}

/**
 * 复制缺失的 `.d.ts` 源码文件，并刷新与源码不一致的陈旧镜像。
 * @param {{ root?: string }} [options] - `root` 允许测试指向受控夹具。
 * @returns {{ copied: string[] }} 已复制/刷新的仓库相对路径（内容相同则跳过）。
 */
export function copyTypeDeclarations(options = {}) {
  const root = options.root ?? ROOT
  const copied = []
  for (const item of declarationMirrors(root)) {
    if (!existsSync(item.source)) {
      throw new Error(
        `${item.from} 引用了 ${item.specifier}，但源码 ${relative(root, item.source).split('\\').join('/')} 不存在。`
        + ' 声明产物会留下无法解析的导入，构建必须失败而不是发布半张类型图。',
      )
    }
    copyFileSync(item.source, item.target)
    copied.push(relative(root, item.target).split('\\').join('/'))
  }
  return { copied }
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
  try {
    const { copied } = copyTypeDeclarations()
    if (copied.length === 0) console.log('✔ 声明图里没有只以 .d.ts 形式存在的源码，无需复制')
    for (const file of copied) console.log(`✔ 复制手写声明：${file}`)
  } catch (error) {
    console.error(`❌ ${error.message}`)
    process.exit(1)
  }
}
