/**
 * 上游 checkout 的定位、哈希与记录读写。
 *
 * 被 `record-upstream.mjs` 与 `check-drift.mjs` 共用。刻意保持零依赖
 * （只用 node: 内置模块），这样 `pnpm drift` 在没装依赖的环境也能跑。
 */
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync, readFileSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PACKAGES } from './upstream-manifest.mjs'

/** 项目根目录（本文件在 scripts/ 下）。 */
export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 记录文件的位置。 */
export const RECORD_PATH = join(PROJECT_ROOT, 'spec', 'upstream.json')

/**
 * 定位上游 deepseek-harness checkout。
 *
 * 顺序：`--upstream <path>` → `DSH_SOURCE_CHECKOUT` 环境变量 → 项目同级的
 * `deepseek-harness`。找不到返回 `null`（不是错误：普通用户只装了 DSH 应用，
 * 没有源码 checkout，这时漂移检测应当跳过而不是失败）。
 *
 * **显式指定时不做回退**：`--upstream` 或环境变量指向一个无效目录时直接返回
 * null，而不是悄悄退回默认路径——那样用户会以为检测的是自己指定的 checkout。
 * `--upstream` 缺值（后面没有参数或紧跟另一个选项）是**显式错误**，抛错让
 * 脚本以 exit 2 结束，绝不静默忽略。
 * @param argv - 命令行参数（不含 node 与脚本名）。
 * @returns checkout 根目录，或 null。
 * @throws `--upstream` 缺少路径时抛错。
 */
export function resolveCheckout(argv = []) {
  const args = Array.isArray(argv) ? argv : []
  const flagIndex = args.indexOf('--upstream')
  let explicit
  if (flagIndex !== -1) {
    const value = args[flagIndex + 1]
    if (value === undefined || value === '' || value.startsWith('--')) {
      throw new Error('--upstream 需要一个路径：例如 `--upstream ../deepseek-harness`')
    }
    explicit = resolve(value)
  } else if (process.env.DSH_SOURCE_CHECKOUT !== undefined && process.env.DSH_SOURCE_CHECKOUT !== '') {
    explicit = resolve(process.env.DSH_SOURCE_CHECKOUT)
  }
  if (explicit !== undefined) return isHarnessCheckout(explicit) ? explicit : null

  const fallback = resolve(PROJECT_ROOT, '..', 'deepseek-harness')
  return isHarnessCheckout(fallback) ? fallback : null
}

/**
 * 判断一个目录是不是可用的 harness checkout。
 * @param candidate - 待检查的目录。
 * @returns 是否含有本插件依赖的全部上游源码根。
 */
function isHarnessCheckout(candidate) {
  if (!existsSync(candidate)) return false
  return Object.values(PACKAGES).every(pkg => existsSync(join(candidate, pkg.sourceRoot)))
}

/**
 * 计算文件内容的规范化哈希。
 *
 * **换行必须规范化**：Windows 上 `core.autocrlf` 会把 checkout 的 LF 变成
 * CRLF，直接哈希会让同一份代码在不同机器上得出不同结果，漂移检测就成了
 * 噪声源。
 * @param path - 文件绝对路径。
 * @returns `sha256-<hex>`。
 */
export function hashFile(path) {
  const text = readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
  return `sha256-${createHash('sha256').update(text, 'utf8').digest('hex')}`
}

/**
 * 读取上游某个包的版本号。
 * @param checkout - 上游根目录。
 * @param packageName - 包名。
 * @returns 版本字符串，读不到时返回 null。
 */
export function readPackageVersion(checkout, packageName) {
  const sourceRoot = PACKAGES[packageName]?.sourceRoot
  if (sourceRoot === undefined) return null
  // 从 sourceRoot 向上找第一个带 package.json 的目录，避免写死层级。
  let directory = resolve(checkout, sourceRoot)
  for (let depth = 0; depth < 4; depth += 1) {
    const packageJson = join(directory, 'package.json')
    if (existsSync(packageJson)) {
      try {
        return JSON.parse(readFileSync(packageJson, 'utf8')).version ?? null
      } catch {
        return null
      }
    }
    directory = resolve(directory, '..')
  }
  return null
}

/**
 * 读取已有的记录文件。
 *
 * **missing 与 invalid 必须区分**：
 *  - 文件不存在 → `null`（首次运行，保持既有「先运行 record」契约）；
 *  - 文件存在但截断/坏 JSON/不是对象/不可读 → 抛错（记录已损坏时静默当成
 *    「没有记录」会让漂移检测以 exit 2 跳过，CI 于是永久变绿）。
 * @param recordPath - 记录文件路径（测试注入用）。
 * @returns 记录对象；文件不存在时返回 null。
 * @throws 记录存在但无法解析时抛错。
 */
export function readRecord(recordPath = RECORD_PATH) {
  if (!existsSync(recordPath)) return null
  let text
  try {
    text = readFileSync(recordPath, 'utf8')
  } catch (error) {
    throw new Error(`无法读取上游记录 ${recordPath}：${error.message}`, { cause: error })
  }
  let record
  try {
    record = JSON.parse(text)
  } catch (error) {
    throw new Error(`无法读取上游记录 ${recordPath}：JSON 损坏（${error.message}）`, { cause: error })
  }
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error(`无法读取上游记录 ${recordPath}：记录必须是 JSON 对象`)
  }
  return record
}

/**
 * 原子写入记录文件。
 *
 * 先写同目录临时文件再 `rename`：直接覆盖时进程中途崩溃会留下截断的 JSON，
 * 下一次漂移检测就读不懂自己的记录。失败时删除临时文件并保留旧记录。
 * @param record - 完整记录对象。
 * @throws 写入或替换失败时抛错（旧文件保持不变）。
 */
export function writeRecord(record) {
  const text = `${JSON.stringify(record, null, 2)}\n`
  const tempPath = `${RECORD_PATH}.${process.pid}.${randomUUID()}.tmp`
  try {
    writeFileSync(tempPath, text, 'utf8')
    renameSync(tempPath, RECORD_PATH)
  } catch (error) {
    try {
      if (existsSync(tempPath)) unlinkSync(tempPath)
    } catch {
      // 清理是 best-effort：原始错误更重要。
    }
    throw new Error(`无法写入上游记录 ${RECORD_PATH}：${error.message}`, { cause: error })
  }
}

/**
 * 读取上游 checkout 的 HEAD commit。
 *
 * 用真实 `git rev-parse` 而不是自己解析 `.git/HEAD`：
 *  - linked worktree 的 `.git` 是文件（`gitdir: …`），旧实现直接返回 null；
 *  - packed refs、bare 仓库、`core.worktree` 等布局都只有 git 自己可靠。
 *
 * 取不到时返回 `null`；调用方（record-upstream）必须**失败**而不是回落到
 * 固定的历史 commit。
 * @param checkout - 上游根目录。
 * @returns 短 commit（10 位），读不到时返回 null。
 */
export function readHeadCommit(checkout) {
  if (typeof checkout !== 'string' || checkout === '') return null
  const result = spawnSync('git', ['-C', checkout, 'rev-parse', '--verify', 'HEAD'], {
    encoding: 'utf8',
  })
  if (result.error !== undefined || result.status !== 0) return null
  const head = (result.stdout ?? '').trim()
  return /^[0-9a-f]{40}$/i.test(head) ? head.slice(0, 10) : null
}

/** 供脚本使用的路径拼接（避免各处重复 import node:path）。 */
export { isAbsolute, join, resolve }
