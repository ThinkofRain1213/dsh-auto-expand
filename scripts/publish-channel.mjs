/**
 * 发布通道判定。
 *
 * `npm publish` 的 `--tag latest` 会让「本次发布的版本」成为 registry 的
 * `dist-tags.latest`。这个标签是**包级共享状态**：一旦回退，所有
 * `npm install <pkg>` 的用户都会 downgrade。旧工作流只按发布 tag 加并发锁，
 * 两个不同版本的运行因此可以同时读到同一个旧 latest，各自「看起来是更新版本」，
 * 后完成的那次把 latest 写回旧版本。
 *
 * 这里把「什么版本允许走 latest 通道」收成一个纯函数，工作流在**任何**
 * publish 之前调用它：
 *
 *  - 只允许**稳定版**（无预发布标识）；
 *  - 且必须**严格新于** registry 当前的 `dist-tags.latest`
 *    （复用 `scripts/semver.mjs` 的 `compareVersions`，不另写一套 semver）；
 *  - 空 latest 表示该包**从未发布**，允许稳定版首发；
 *  - 同版本不是「严格更新」，由既有幂等跳过路径处理（工作流先查
 *    `npm view <name>@<version>`，已存在则 `skip=true`，不会走到本门禁）；
 *  - 无法判断时必须**失败**（非法版本、非法 latest 一律拒绝），不能静默放行。
 *
 * 用法（工作流）：
 *
 *   set +e
 *   LATEST_JSON="$(npm view "$NAME" dist-tags.latest --json 2>"$STDERR_FILE")"
 *   STATUS=$?
 *   set -e
 *   # E404 => 从未发布，LATEST 置空；其它失败必须终止（不能当成首发）。
 *   TAG="$(node scripts/publish-channel.mjs "$VERSION" "$LATEST")"
 *
 * 退出码：0 = 打印 `latest`；1 = 拒绝（原因写 stderr）。
 */
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compareVersions, parseVersion } from './semver.mjs'

/**
 * 判断本文件是否作为入口被执行（`node scripts/publish-channel.mjs`）。
 *
 * `import.meta.main` 只在较新的 Node 上存在，而 `engines.node` 允许
 * `^22.19.0 || >=24.0.0`：在 22.19 与 24.0 上它恒为 `undefined`，脚本会
 * 「什么都不做然后 exit 0」——发布通道于是假绿。因此必须有 `process.argv[1]`
 * 回退。
 * @param {object} [meta] - 形如 `import.meta` 的对象（测试可注入）。
 * @param {string[]} [argv] - 形如 `process.argv` 的数组（测试可注入）。
 * @returns {boolean} 是否直接运行。
 */
export function isMain(meta = import.meta, argv = process.argv) {
  if (typeof meta.main === 'boolean') return meta.main
  const entry = argv[1]
  if (entry === undefined) return false
  return resolve(entry) === resolve(fileURLToPath(import.meta.url))
}

/**
 * 校验版本可以走 npm 的 latest 通道。
 *
 * 预发布版本一律拒绝——即使包从未发布过：`--tag latest` 会让预发布版本
 * 直接成为所有用户的默认安装版本。
 * @param {string} version - 待发布版本（`package.json` 的 `version`）。
 * @param {string | undefined} currentLatest - registry 的 `dist-tags.latest`；
 *   从未发布过（E404）时传空串或 `undefined`。
 * @returns {'latest'} 允许发布时返回通道名。
 * @throws {Error} 版本非法、预发布、或不是严格更新时抛出（门禁必须失败）。
 */
export function assertPublishChannel(version, currentLatest) {
  // 非法版本直接抛 `版本号格式非法`，与 semver 门禁同一套判据。
  const parsed = parseVersion(version)
  if (parsed.prerelease.length > 0) {
    throw new Error(
      `拒绝发布预发布版本 ${version}：latest 通道只允许稳定版`
      + '（预发布会被所有 npm install 当作默认版本安装）',
    )
  }

  // registry 可能输出尾随空白；空串表示「从未发布」。
  const latest = typeof currentLatest === 'string' ? currentLatest.trim() : ''
  if (latest === '') {
    // 首发：允许稳定版。latest 不存在时没有可回退的版本。
    return 'latest'
  }

  // 非法 latest 必须失败：判断不了「是否更新」时不能发布。
  const order = compareVersions(version, latest)
  if (order <= 0) {
    throw new Error(
      `版本 ${version} 不是严格新于 registry 的 latest ${latest}：`
      + 'latest 通道只能前进（同版本由幂等跳过处理）',
    )
  }
  return 'latest'
}

if (isMain()) {
  const [, , version, latest] = process.argv
  try {
    // `process.argv` 少一个参数时 `latest` 是 `undefined`，与「库调用里
    // 显式传 undefined 表示从未发布」无法区分。CLI 必须要求两个参数都在：
    // 首发要传**显式空串** `''`，否则一次漏参的调用会被静默当成首发放行。
    if (process.argv.length < 4) {
      throw new Error('用法：node scripts/publish-channel.mjs <version> <latest>（首发传空串 \'\'）')
    }
    const tag = assertPublishChannel(version, latest)
    process.stdout.write(`${tag}\n`)
  } catch (error) {
    console.error(`❌ 发布通道拒绝：${error.message}`)
    process.exitCode = 1
  }
}
