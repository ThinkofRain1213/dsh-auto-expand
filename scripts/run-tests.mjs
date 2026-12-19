/**
 * 跨 Node 版本运行测试。
 *
 * 为什么需要这一层：测试直接 `import` 源码里的 `.ts` / `.tsx` 文件。
 *
 * - Node 24.22.3 的原生 `--experimental-transform-types` 能处理 `.ts`，但
 *   **不处理 `.tsx`**；新增的行级披露测试会直接导入 TSX 组件，于是报
 *   `ERR_UNKNOWN_FILE_EXTENSION`。
 * - Node 26+ 已移除该标志，内置支持又退化为 strip-only。
 *
 * 因此所有支持的 Node 版本统一交给已有的 `scripts/ts-transform.mjs`：
 * 用 devDependency `typescript` 的 `transpileModule` 做加载期语法转换
 * （JSX 由 ReactJSX 转换），不依赖 Node 版本内置的 TypeScript 能力。
 *
 * 把版本差异收在这一个文件里，`package.json` 的 `test` 脚本就不必关心它。
 *
 * 测试文件按目录自动发现并按名称排序，避免新增测试时漏登记到脚本里
 * （历史上已经发生过两次）。
 */
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 项目根目录（本文件在 scripts/ 下）。 */
const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 测试文件所在的目录。 */
const TEST_DIR = join(PROJECT_ROOT, 'tests')

/** 所有受支持 Node 版本统一使用的加载期 TS/TSX 转换钩子。 */
const FLAGS = ['--import', './scripts/ts-transform.mjs']

/** 自动发现的测试文件，按名称排序保证顺序稳定。 */
const FILES = readdirSync(TEST_DIR)
  .filter(name => name.endsWith('.spec.mjs'))
  .sort()
  .map(name => join('tests', name))

const result = spawnSync(process.execPath, [...FLAGS, '--test', ...FILES], {
  cwd: PROJECT_ROOT,
  stdio: 'inherit',
})

// 子进程被信号终止时 status 为 null，按失败处理。
if (result.error !== undefined) {
  console.error(result.error)
  process.exit(1)
}
process.exit(result.status ?? 1)
