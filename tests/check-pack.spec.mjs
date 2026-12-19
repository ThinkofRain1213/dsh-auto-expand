/**
 * 发布产物自检（`scripts/check-pack.mjs`）的受控夹具测试。
 *
 * 这些用例守的是「门禁真的会失败」而不是「脚本能跑完」：
 *
 *  - 缺 `lib/index.js` 时，旧实现先被 `REQUIRED` 记一条、随后在
 *    `statSync(lib/index.js)` 上抛 ENOENT —— 聚合检查变成崩溃，前面的失败项
 *    也不会打印。现在必须把缺失作为**多条失败项**聚合返回。
 *  - `exports` 的 target 可能是字符串、条件对象、嵌套条件、数组 fallback 或
 *    `null`。旧实现只对 `Object.entries(target)` 做一层，`null` 直接
 *    `Object.entries(null)` 抛错；通配 target 的 typo（`./srcc/*`）也不会被
 *    发现，因为旧实现只看 subpath 的静态前缀。
 *  - 平台模块（React / cordis / ui-slots …）必须保持 external。判断要双向：
 *    源码里 value 导入的平台模块必须在产物里出现 `require()`（正向），产物里
 *    不认识的 external 与平台实现符号必须失败（反向）。
 *  - Node 内置模块必须用 `node:module` 的 `builtinModules` 判定：`require("fs")`
 *    与 `require("fs/promises")` 都是浏览器无法加载的，旧实现只认 `node:` 前缀。
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { checkPack } from '../scripts/check-pack.mjs'

/** 本文件创建的临时目录，测试结束后统一清理。 */
const tempDirs = []

/**
 * 建一个临时目录。
 * @param {string} prefix - 目录名前缀。
 * @returns {string} 绝对路径。
 */
function makeTempDir(prefix) {
  const directory = mkdtempSync(join(tmpdir(), `dsh-check-pack-${prefix}-`))
  tempDirs.push(directory)
  return directory
}

/**
 * 写一个文件（自动建父目录）。
 * @param {string} root - 项目根。
 * @param {string} relativePath - 仓库相对路径。
 * @param {string} content - 文件内容。
 */
function write(root, relativePath, content) {
  const absolute = join(root, relativePath)
  mkdirSync(dirname(absolute), { recursive: true })
  writeFileSync(absolute, content, 'utf8')
}

/** 默认客户端产物：平台模块全部 external。 */
const CLIENT_BUNDLE = [
  'window.__ModuleLoader__.load({ id: "dsh-auto-expand", factory: (require) => {',
  'const React = require("react");',
  'const jsx = require("react/jsx-runtime");',
  'const store = require("@deepseek-ai/dsh-client-store");',
  'const primitives = require("@deepseek-ai/dsh-client-ui-primitives/client");',
  'return {};',
  '} });',
].join('\n')

/** 默认客户端源码：value 导入与产物里的 external 一一对应。 */
const CLIENT_SOURCE = [
  "import { createElement } from 'react'",
  "import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'",
  "import { JsonBlock } from '@deepseek-ai/dsh-client-ui-primitives/client'",
  'export const source = [createElement, createSnapshotStore, JsonBlock]',
].join('\n')

/**
 * 建一个能让 `checkPack` 全绿的最小发布包夹具。
 * @returns {string} 夹具根目录。
 */
function makeFixture() {
  const root = makeTempDir('green')
  write(root, 'package.json', `${JSON.stringify({
    name: 'dsh-auto-expand',
    version: '0.0.0',
    files: ['lib', 'src', 'locale/*.json', 'cordis.patch.yml', 'icon.svg', 'README.md'],
    exports: {
      '.': { types: './src/index.ts', default: './lib/index.js' },
      './client': { types: './src/client/index.ts', default: './lib/client.js' },
      './src/*': './src/*',
      './locale/*.json': './locale/*.json',
      './icon': './icon.svg',
      './package.json': './package.json',
    },
  }, null, 2)}\n`)
  write(root, 'lib/index.js', "import z from '@deepseek-ai/schemastery'\nexport default z\n")
  write(root, 'lib/client.js', CLIENT_BUNDLE)
  write(root, 'src/index.ts', 'export {}\n')
  write(root, 'src/client/index.ts', `${CLIENT_SOURCE}\n`)
  write(root, 'src/client/contract/client-services.d.ts', 'export {}\n')
  write(root, 'src/client/contract/slot-declarations.ts', 'export {}\n')
  write(root, 'locale/zh.json', '{"meta":{"title":"标题","description":"描述"}}\n')
  write(root, 'locale/en.json', '{"meta":{"title":"t","description":"d"}}\n')
  write(root, 'cordis.patch.yml', 'name: dsh-auto-expand\n')
  write(root, 'icon.svg', '<svg></svg>\n')
  write(root, 'README.md', '# fixture\n')
  return root
}

/**
 * 读取并改写夹具的 package.json。
 * @param {string} root - 夹具根目录。
 * @param {(manifest: Record<string, unknown>) => void} mutate - 修改函数。
 */
function editManifest(root, mutate) {
  const path = join(root, 'package.json')
  const manifest = JSON.parse(readFileSync(path, 'utf8'))
  mutate(manifest)
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
}

after(() => {
  for (const directory of tempDirs) rmSync(directory, { recursive: true, force: true })
})

test('完整夹具通过（基线）', () => {
  const result = checkPack({ root: makeFixture() })
  assert.deepEqual(result.failures, [])
  assert.ok(result.packed.has('lib/index.js'))
  assert.ok(result.packed.has('lib/client.js'))
})

test('缺 lib/index.js 时聚合失败，不抛 ENOENT', () => {
  const root = makeFixture()
  rmSync(join(root, 'lib', 'index.js'))
  let result
  assert.doesNotThrow(() => {
    result = checkPack({ root })
  }, '缺少产物必须变成失败项，而不是 ENOENT 堆栈')
  const messages = result.failures.join('\n')
  assert.match(messages, /lib\/index\.js/, '必须报告缺失的 Host 产物')
  assert.doesNotMatch(messages, /ENOENT/, '错误信息里不应出现裸 ENOENT')
})

test('通配 exports 的 target typo 必须失败', () => {
  const root = makeFixture()
  editManifest(root, manifest => {
    manifest.exports['./src/*'] = './srcc/*'
  })
  const messages = checkPack({ root }).failures.join('\n')
  assert.match(messages, /srcc/, '通配 target 的静态前缀必须被 files 覆盖')
})

test('null target 受控失败而不是崩溃', () => {
  const root = makeFixture()
  editManifest(root, manifest => {
    manifest.exports['./blocked'] = null
  })
  let result
  assert.doesNotThrow(() => {
    result = checkPack({ root })
  }, 'null target 不得让 Object.entries 抛错')
  assert.match(result.failures.join('\n'), /null/, '必须报告 null target 无法确认文件存在')
})

test('嵌套条件 target 递归校验', () => {
  const root = makeFixture()
  editManifest(root, manifest => {
    manifest.exports['./nested'] = {
      types: { import: './lib/missing-nested.js', default: './lib/index.js' },
    }
  })
  const messages = checkPack({ root }).failures.join('\n')
  assert.match(messages, /missing-nested\.js/, '嵌套条件里的每个 string target 都必须校验')
})

test('数组 fallback 的每个 target 都要校验', () => {
  const root = makeFixture()
  editManifest(root, manifest => {
    manifest.exports['./fallback'] = ['./lib/missing-array.js', './lib/index.js']
  })
  const messages = checkPack({ root }).failures.join('\n')
  assert.match(messages, /missing-array\.js/)
})

test('非字符串/对象/数组的 target 受控失败', () => {
  const root = makeFixture()
  editManifest(root, manifest => {
    manifest.exports['./number'] = 42
  })
  const messages = checkPack({ root }).failures.join('\n')
  assert.match(messages, /42/, '必须报告不受支持的 target 形状')
})

test('源码 value 导入的平台模块被内联时必须失败（正向断言）', () => {
  const root = makeFixture()
  write(root, 'src/client/index.ts', [
    CLIENT_SOURCE,
    "import { SlotCore } from '@deepseek-ai/dsh-client-ui-slots/client'",
    'export const slot = SlotCore',
  ].join('\n'))
  const messages = checkPack({ root }).failures.join('\n')
  assert.match(messages, /@deepseek-ai\/dsh-client-ui-slots/, '必须报告被内联的平台模块')
  assert.match(messages, /内联|external/, '失败信息必须说明平台模块被内联')
})

test('产物里出现平台实现符号时必须失败（反向断言）', () => {
  const root = makeFixture()
  write(root, 'lib/client.js', `${CLIENT_BUNDLE}\nvar SlotCore = class {}\n`)
  const messages = checkPack({ root }).failures.join('\n')
  assert.match(messages, /SlotCore/, '必须报告 ui-slots 的实现被内联')
})

test('产物里出现未声明的 external 必须失败', () => {
  const root = makeFixture()
  write(root, 'lib/client.js', `${CLIENT_BUNDLE}\nrequire('@deepseek-ai/dsh-client-ui-chat/client');\n`)
  const messages = checkPack({ root }).failures.join('\n')
  assert.match(messages, /未知模块|未声明/, '未声明的平台模块清单不能让 external 静默通过')
})

test('bare 与 node: 形式的 Node 内置模块都必须失败', () => {
  const root = makeFixture()
  write(root, 'lib/client.js', [
    CLIENT_BUNDLE,
    "require('fs');",
    "require('fs/promises');",
    "require('node:path');",
  ].join('\n'))
  const messages = checkPack({ root }).failures.join('\n')
  for (const name of ['fs', 'fs/promises', 'path']) {
    assert.match(messages, new RegExp(name.replace('/', '\\/')),
      `必须报告 Node 内置模块 ${name}`)
  }
})

test('React 内部标识出现在代码里时失败', () => {
  const root = makeFixture()
  write(root, 'lib/client.js', `${CLIENT_BUNDLE}\nconst marker = 'react.development';\n`)
  assert.match(checkPack({ root }).failures.join('\n'), /react\.development/)
})

test('注释里提到平台实现符号不算内联（去注释后判定）', () => {
  const root = makeFixture()
  write(root, 'lib/client.js', `${CLIENT_BUNDLE}\n// 为什么必须 external：SlotCore 与 react.development 都是平台实现\n`)
  assert.deepEqual(checkPack({ root }).failures, [],
    '注释解释「为什么 external」不应该让门禁误报')
})

// ── 通配 exports 的捕获 → 替换语义 ─────────────────────────────────────
//
// 旧实现只问「target 的通配能不能匹配到**某个**打包文件」，于是
// `"./src/*": "./lib/*"` 是绿的：`./lib/*` 当然匹配得到 `lib/index.js`。
// 但真实请求 `./src/index.ts` 会被替换成 `./lib/index.ts`，那个文件不存在 ——
// 用户 import 时 404。判据必须是「subpath 捕获到的部分替换进 target 后存在」。

test('通配 exports 必须把 subpath 捕获替换进 target：./src/* → ./lib/* 必须失败', () => {
  const root = makeFixture()
  editManifest(root, manifest => {
    manifest.exports['./src/*'] = './lib/*'
  })
  const messages = checkPack({ root }).failures.join('\n')
  assert.match(messages, /exports\["\.\/src\/\*"\]/,
    '必须以原始通配 subpath 报错，而不是只报 target')
  assert.match(messages, /lib\/index\.ts/,
    '必须指出替换后不存在的具体文件（src/index.ts → lib/index.ts）')
  assert.match(messages, /不存在的文件/)
})

test('同路径通配映射必须通过（捕获替换后文件真实存在）', () => {
  const root = makeFixture()
  const result = checkPack({ root })
  assert.deepEqual(result.failures, [],
    `基线里的 ./src/* 与 ./locale/*.json 都是同路径映射，必须通过：${result.failures.join('\n')}`)
  // 再显式确认：这两条通配 target 各自的替换结果都在打包集合里。
  assert.ok(result.packed.has('src/index.ts'))
  assert.ok(result.packed.has('locale/zh.json'))
})

test('通配 subpath 的嵌套条件 target 递归做捕获替换', () => {
  const root = makeFixture()
  editManifest(root, manifest => {
    manifest.exports['./src/*'] = {
      types: './src/*',
      default: './lib/*',
    }
  })
  const messages = checkPack({ root }).failures.join('\n')
  assert.match(messages, /\.\/src\/\*#default/, '嵌套条件必须标注层级')
  assert.match(messages, /lib\/index\.ts/)
  assert.doesNotMatch(messages, /#types/,
    'types 分支是同路径映射，替换后存在，不得误报')
})

test('通配 subpath 匹配不到任何打包文件时失败（死通配）', () => {
  const root = makeFixture()
  editManifest(root, manifest => {
    manifest.exports['./nothing/*'] = './nothing/*'
  })
  const messages = checkPack({ root }).failures.join('\n')
  assert.match(messages, /匹配不到发布包里的任何文件/,
    '一个请求都匹配不到的通配 subpath 是死规则，必须报告')
})

test('subpath 没有通配符时 target 不允许再出现 *', () => {
  const root = makeFixture()
  editManifest(root, manifest => {
    manifest.exports['./fixed'] = './lib/*'
  })
  const messages = checkPack({ root }).failures.join('\n')
  assert.match(messages, /没有 "\*" 可捕获|通配符/,
    'subpath 无 * 时 target 的 * 无法替换，必须受控失败')
})

// ── 受控 I/O 与 value 导入判定 ─────────────────────────────────────────

test('根 package.json 损坏时聚合失败而不是崩溃', () => {
  const root = makeFixture()
  writeFileSync(join(root, 'package.json'), '{ "name": ', 'utf8')
  let result
  assert.doesNotThrow(() => {
    result = checkPack({ root })
  }, '根清单不可解析必须变成失败项，而不是 JSON 解析堆栈')
  assert.match(result.failures.join('\n'), /无法读取根 package\.json/)
})

test('lib/index.js 不可读时聚合失败（EISDIR 受控）', () => {
  const root = makeFixture()
  rmSync(join(root, 'lib', 'index.js'))
  mkdirSync(join(root, 'lib', 'index.js'), { recursive: true })
  let result
  assert.doesNotThrow(() => {
    result = checkPack({ root })
  }, 'Host 产物不可读必须变成失败项')
  assert.match(result.failures.join('\n'), /无法读取 Host 产物 lib\/index\.js/)
})

test('src/client 不可读时报告源码目录失败', () => {
  const root = makeFixture()
  rmSync(join(root, 'src', 'client'), { recursive: true, force: true })
  writeFileSync(join(root, 'src', 'client'), 'not a directory', 'utf8')
  let result
  assert.doesNotThrow(() => {
    result = checkPack({ root })
  }, '源码目录不可读不得静默返回空 value 导入清单')
  assert.match(result.failures.join('\n'), /无法读取客户端源码目录/,
    '源码目录读取失败必须成为失败项，否则正向断言会空转')
})

test('内联 type 说明符不算 value 导入（不得要求产物里有 require）', () => {
  const root = makeFixture()
  write(root, 'src/client/index.ts', [
    CLIENT_SOURCE,
    "import { type SlotCore, type AutoExpandService } from '@deepseek-ai/dsh-client-ui-slots/client'",
    'export type { SlotCore, AutoExpandService }',
  ].join('\n'))
  assert.deepEqual(checkPack({ root }).failures, [],
    '纯类型导入会被 TypeScript 擦除；要求产物里有 require() 只会逼人往产物里塞假代码')
})

test('混合 type 与 value 说明符仍按 value 导入处理', () => {
  const root = makeFixture()
  write(root, 'src/client/index.ts', [
    CLIENT_SOURCE,
    "import { type SlotCore, createSlot } from '@deepseek-ai/dsh-client-ui-slots/client'",
    'export const slot = createSlot',
  ].join('\n'))
  const messages = checkPack({ root }).failures.join('\n')
  assert.match(messages, /@deepseek-ai\/dsh-client-ui-slots/,
    '只要有一个 value 说明符，整个 import 就是 value 导入')
})

test('只在 node: 前缀下存在的内置模块（Node 26 的 node:test / node:sqlite）必须被识别', () => {
  const root = makeFixture()
  write(root, 'lib/client.js', [
    CLIENT_BUNDLE,
    "require('node:test');",
    "require('node:sqlite');",
  ].join('\n'))
  const messages = checkPack({ root }).failures.join('\n')
  // Node 26 的 builtinModules 里这两项**只带前缀**存在（没有裸 test/sqlite），
  // 旧实现先剥前缀再 includes() 查，于是认不出来、被误报成「外部模块清单漂移」。
  assert.match(messages, /内置模块 "node:test"/)
  assert.match(messages, /内置模块 "node:sqlite"/)
  assert.doesNotMatch(messages, /未声明的模块/,
    '内置模块不应被当成平台模块清单漂移')
})
