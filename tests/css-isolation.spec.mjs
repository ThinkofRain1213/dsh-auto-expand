/**
 * 跨插件 CSS Modules 隔离门禁（`scripts/verify-css-isolation.mjs`）的受控夹具。
 *
 * 这个门禁的失效方式很隐蔽：同级目录里**没有可比较的插件**时，旧实现打印
 * `SKIP` 然后以 0 退出 —— 脚本什么都没验证，CI 却是绿的。同类问题还有：
 * sibling 的 `package.json` / 产物不可读时被 `continue` 静默跳过，`compared`
 * 依旧是 0，门禁照样「通过」。
 *
 * 现在的契约：
 *  - `compared === 0`（没有 sibling，或全部 skip）是 **inconclusive 非零**；
 *  - 受控 I/O 失败必须变成带原因的 SKIP/失败项，不得抛 ENOENT/EISDIR 堆栈；
 *  - 真正比较过时，撞名必须失败、无交集必须通过。
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { verifyCssIsolation } from '../scripts/verify-css-isolation.mjs'

/** 本文件创建的临时目录，测试结束后统一清理。 */
const tempDirs = []

/**
 * 建一个临时目录。
 * @param {string} prefix - 目录名前缀。
 * @returns {string} 绝对路径。
 */
function makeTempDir(prefix) {
  const directory = mkdtempSync(join(tmpdir(), `dsh-css-isolation-${prefix}-`))
  tempDirs.push(directory)
  return directory
}

/**
 * 写一个文件（自动建父目录）。
 * @param {string} root - 根目录。
 * @param {string} relativePath - 相对路径。
 * @param {string} content - 文件内容。
 */
function write(root, relativePath, content) {
  const absolute = join(root, relativePath)
  mkdirSync(dirname(absolute), { recursive: true })
  writeFileSync(absolute, content, 'utf8')
}

/**
 * 建一个插件目录。
 * @param {string} pluginRoot - 插件根。
 * @param {string} name - 包名。
 * @param {string[]} classes - 产物里的类名（`hash_local`）。
 */
function makePlugin(pluginRoot, name, classes) {
  write(pluginRoot, 'package.json', `${JSON.stringify({ name, version: '0.0.0' })}\n`)
  const css = classes.map(className => `.${className}{color:red}`).join('')
  write(pluginRoot, 'lib/client.js', `const css = ${JSON.stringify(css)};\n`)
}

/**
 * 建一个「本插件 + 可选兄弟插件」的夹具。
 * @param {(parent: string) => void} [siblings] - 追加兄弟插件的回调。
 * @returns {{ parent: string, selfRoot: string }} 目录。
 */
function makeFixture(siblings) {
  const parent = makeTempDir('parent')
  const selfRoot = join(parent, 'self')
  makePlugin(selfRoot, 'dsh-auto-expand', ['abc12X_foo'])
  if (siblings !== undefined) siblings(parent)
  return { parent, selfRoot }
}

/** 静默日志；测试只关心返回值。 */
const quiet = () => {}

after(() => {
  for (const directory of tempDirs) rmSync(directory, { recursive: true, force: true })
})

test('没有同级插件时以 compared=0 非零退出（inconclusive）', () => {
  const { parent, selfRoot } = makeFixture()
  const result = verifyCssIsolation({ parent, selfRoot, log: quiet })
  assert.equal(result.compared, 0)
  assert.equal(result.code, 1, '没有对照物时「通过」是假象，必须非零')
  assert.ok(result.failures.some(label => /compared=0|没有实际比较/.test(label)),
    `失败项必须说明 compared=0：${JSON.stringify(result.failures)}`)
})

test('全部 sibling 都被 skip 时同样非零退出', () => {
  const { parent, selfRoot } = makeFixture(root => {
    makePlugin(join(root, 'other'), 'dsh-other', [])
  })
  const result = verifyCssIsolation({ parent, selfRoot, log: quiet })
  assert.equal(result.compared, 0)
  assert.equal(result.code, 1, '全部 skip 等价于没有验证，必须非零')
  assert.ok(result.skipped.some(item => /没有 CSS Module 类名/.test(item.reason)),
    'skip 必须带原因')
})

test('真正比较且无交集时通过', () => {
  const { parent, selfRoot } = makeFixture(root => {
    makePlugin(join(root, 'other'), 'dsh-other', ['zzz99Q_bar'])
  })
  const result = verifyCssIsolation({ parent, selfRoot, log: quiet })
  assert.equal(result.compared, 1, '必须真的比较了一个 sibling')
  assert.deepEqual(result.failures, [])
  assert.equal(result.code, 0)
})

test('类名交集必须失败并列出撞名', () => {
  const { parent, selfRoot } = makeFixture(root => {
    makePlugin(join(root, 'other'), 'dsh-other', ['abc12X_foo'])
  })
  const result = verifyCssIsolation({ parent, selfRoot, log: quiet })
  assert.equal(result.compared, 1)
  assert.equal(result.code, 1)
  assert.ok(result.failures.some(label => label.includes('dsh-other')),
    `失败项必须点名撞名的插件：${JSON.stringify(result.failures)}`)
})

test('本插件产物缺失时受控退出码 2', () => {
  const { parent, selfRoot } = makeFixture()
  rmSync(join(selfRoot, 'lib', 'client.js'))
  let result
  assert.doesNotThrow(() => {
    result = verifyCssIsolation({ parent, selfRoot, log: quiet })
  }, '缺少构建产物不得抛 ENOENT')
  assert.equal(result.code, 2, '无法运行与「验证失败」必须用不同退出码区分')
})

test('本插件 package.json 损坏时受控退出码 2', () => {
  const { parent, selfRoot } = makeFixture()
  write(selfRoot, 'package.json', '{ "name": ')
  let result
  assert.doesNotThrow(() => {
    result = verifyCssIsolation({ parent, selfRoot, log: quiet })
  })
  assert.equal(result.code, 2)
})

test('兄弟产物不可读时受控 skip 而非 EISDIR 堆栈', () => {
  const { parent, selfRoot } = makeFixture(root => {
    const other = join(root, 'broken')
    write(other, 'package.json', `${JSON.stringify({ name: 'dsh-broken' })}\n`)
    // 目录放在 client.js 的位置：existsSync 为真，readFileSync 抛 EISDIR。
    mkdirSync(join(other, 'lib', 'client.js'), { recursive: true })
  })
  let result
  assert.doesNotThrow(() => {
    result = verifyCssIsolation({ parent, selfRoot, log: quiet })
  }, '不受控 I/O 必须给受控诊断')
  assert.equal(result.code, 1)
  assert.ok(result.skipped.some(item => /无法读取/.test(item.reason)),
    `skip 必须保留 I/O 原因：${JSON.stringify(result.skipped)}`)
})

test('兄弟 package.json 不可解析时受控 skip', () => {
  const { parent, selfRoot } = makeFixture(root => {
    const other = join(root, 'broken-json')
    write(other, 'package.json', '{ "name": ')
    write(other, 'lib/client.js', 'const css = ".abc12X_foo{}";\n')
  })
  const result = verifyCssIsolation({ parent, selfRoot, log: quiet })
  assert.equal(result.code, 1)
  assert.ok(result.skipped.some(item => /package\.json/.test(item.reason)))
})

test('未构建的 sibling 必须记录 skip 原因（而不是静默 continue）', () => {
  // 旧实现 `if (!existsSync(lib/client.js)) continue`：一个已安装但没构建的
  // 插件会让 compared 静默保持 0，诊断只有「没有对照物」，看不出是「没构建」。
  const { parent, selfRoot } = makeFixture(root => {
    const other = join(root, 'unbuilt')
    write(other, 'package.json', `${JSON.stringify({ name: 'dsh-unbuilt' })}\n`)
  })
  const result = verifyCssIsolation({ parent, selfRoot, log: quiet })
  assert.equal(result.compared, 0)
  assert.equal(result.code, 1)
  assert.ok(result.skipped.some(item => /未构建/.test(item.reason) && /dsh-unbuilt/.test(item.reason)),
    `未构建的 sibling 必须被记录：${JSON.stringify(result.skipped)}`)
})

test('多样式表常量（css$4）必须全部读到', () => {
  const { parent, selfRoot } = makeFixture(root => {
    const other = join(root, 'multi')
    write(other, 'package.json', `${JSON.stringify({ name: 'dsh-multi' })}\n`)
    write(other, 'lib/client.js', [
      'const css = ".aaa111_alpha{}";',
      'const css$4 = ".bbb222_beta{}";',
    ].join('\n'))
  })
  const result = verifyCssIsolation({ parent, selfRoot, log: quiet })
  assert.equal(result.compared, 1)
  assert.equal(result.selfClasses, 1)
  assert.equal(result.code, 0)
})

test('rc.4：从 meta.stylesheets 的 text 字面量读取类名', () => {
  const { parent, selfRoot } = makeFixture(root => {
    const other = join(root, 'meta-style')
    write(other, 'package.json', `${JSON.stringify({ name: 'dsh-meta-style' })}\n`)
    write(other, 'lib/client.js', [
      "window.__ModuleLoader__.load({ id: 'dsh-meta-style', factory: () => ({}),",
      "  meta: () => ({ stylesheets: { 'src/client/a.module.css': { text: () => \".zzz99Q_bar{color:red}\" } } }) });",
    ].join('\n'))
  })
  const result = verifyCssIsolation({ parent, selfRoot, log: quiet })
  assert.equal(result.compared, 1, '必须从 meta().stylesheets 读到 sibling 的类名')
  assert.equal(result.code, 0)
})
