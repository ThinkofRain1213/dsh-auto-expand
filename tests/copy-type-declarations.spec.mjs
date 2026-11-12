/**
 * 公开声明镜像刷新的回归测试。
 *
 * 背景：`scripts/copy-type-declarations.mjs` 旧实现只在**目标缺失**时复制。
 * 一旦 `lib/types/client/contract/client-services.d.ts` 已经存在（上一次构建
 * 留下的镜像），之后源码再改动也不会被刷新：声明的相对导入仍然能解析，只是
 * 解析到**旧内容**，于是发布包会带着过期的公开类型通过全部门禁。
 *
 * 本文件钉住修复后的契约：
 *  1. 目标存在但内容与源码不同 → 用源码覆盖（陈旧镜像必须刷新）；
 *  2. 内容相同 → 不重写（幂等，`copied` 为空）；
 *  3. 目标缺失 → 按源码创建（既有行为）；
 *  4. 引用的手写声明源码缺失 → 显式失败，不得静默发布悬空导入；
 *  5. 只复制被引用的手写 `.d.ts`，不得复制 `.tsx` 或无关文件。
 *
 * 所有夹具写在 `mkdtemp` 出来的临时目录里，并在 `t.after` 清理——测试不得
 * 改动真实 `lib/` 产物。
 */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

import { copyTypeDeclarations } from '../scripts/copy-type-declarations.mjs'

/** 镜像目标（仓库相对、正斜杠）。 */
const TARGET = 'lib/types/client/contract/client-services.d.ts'

/** 手写声明源码（仓库相对、正斜杠）。 */
const SOURCE = 'src/client/contract/client-services.d.ts'

/** 引用镜像的声明产物（仓库相对、正斜杠）。 */
const REFERENCING = 'lib/types/client/settings.d.ts'

/** 引用镜像的声明产物内容。 */
const REFERENCING_TEXT = "import type { LocaleService } from './contract/client-services.d.ts';\n"
  + 'export type Settings = LocaleService;\n'

/**
 * 写一个仓库相对文件（自动建目录）。
 * @param {string} root - 临时仓库根。
 * @param {string} relativePath - 仓库相对、正斜杠路径。
 * @param {string} content - 文件内容。
 */
function write(root, relativePath, content) {
  const absolute = join(root, relativePath)
  mkdirSync(dirname(absolute), { recursive: true })
  writeFileSync(absolute, content)
}

/**
 * 建立受控临时仓库。
 * @param {import('node:test').TestContext} t - 测试上下文（注册清理）。
 * @param {Record<string, string>} files - 仓库相对路径 → 内容。
 * @returns {string} 临时仓库根。
 */
function fixture(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-copy-type-declarations-'))
  t.after(() => { rmSync(root, { recursive: true, force: true }) })
  for (const [relativePath, content] of Object.entries(files)) write(root, relativePath, content)
  return root
}

/**
 * 读取临时仓库里的文件。
 * @param {string} root - 临时仓库根。
 * @param {string} relativePath - 仓库相对路径。
 * @returns {string} 内容。
 */
function read(root, relativePath) {
  return readFileSync(join(root, relativePath), 'utf8')
}

// ── 陈旧镜像必须刷新（本次修复的 RED 用例）───────────────────────────

test('目标已存在但内容陈旧时，用源码覆盖', (t) => {
  // 旧实现：目标存在 → 导入可解析 → 不在「缺失」清单里 → 永不复制。
  // 于是 lib/types 里发布的是 Stale，而源码早已改成 Fresh。
  const root = fixture(t, {
    [REFERENCING]: REFERENCING_TEXT,
    [TARGET]: 'Stale',
    [SOURCE]: 'Fresh',
  })

  const { copied } = copyTypeDeclarations({ root })

  assert.equal(read(root, TARGET), 'Fresh',
    '已存在的陈旧镜像必须被源码覆盖：否则发布的是旧公开类型')
  assert.deepEqual(copied, [TARGET],
    '刷新也必须计入 copied：构建日志要能看出本次改了哪个声明文件')
})

// ── 内容相同则跳过（幂等）───────────────────────────────────────────

test('内容相同的镜像不重写，且第二次运行仍然为空', (t) => {
  const root = fixture(t, {
    [REFERENCING]: REFERENCING_TEXT,
    [TARGET]: 'Same',
    [SOURCE]: 'Same',
  })

  assert.deepEqual(copyTypeDeclarations({ root }).copied, [],
    '内容一致时必须跳过：无变化的构建不应重写产物')

  // 幂等：第二次运行不得因为「上一次复制过」而产生新的写入。
  assert.deepEqual(copyTypeDeclarations({ root }).copied, [],
    '重复构建必须幂等')
  assert.equal(read(root, TARGET), 'Same')
})

// ── 目标缺失时创建（既有行为）───────────────────────────────────────

test('目标缺失时按源码创建', (t) => {
  const root = fixture(t, {
    [REFERENCING]: REFERENCING_TEXT,
    // 真实构建里镜像目录必然已有其它生成的声明（`contract/chat-nodes.d.ts`
    // 等）；复制缺失镜像不负责创建目录，这里如实反映该前提。
    'lib/types/client/contract/chat-nodes.d.ts': 'export type ChatNode = { id: string };\n',
    [SOURCE]: 'Fresh',
  })

  assert.deepEqual(copyTypeDeclarations({ root }).copied, [TARGET],
    '缺失的镜像必须被复制')
  assert.equal(read(root, TARGET), 'Fresh')
})

// ── 错误处理：源码缺失必须显式失败 ──────────────────────────────────

test('引用的手写声明源码缺失时显式失败', (t) => {
  const root = fixture(t, {
    'lib/types/client/settings.d.ts': "import type { Ghost } from './contract/ghost.d.ts';\n",
  })

  assert.throws(() => copyTypeDeclarations({ root }),
    /ghost\.d\.ts[\s\S]*不存在/,
    '源码缺失必须失败：静默跳过等于把悬空导入留在发布包里')
})

// ── 边界：只复制被引用的手写 .d.ts ──────────────────────────────────

test('只复制被引用的手写 .d.ts，不复制 .tsx 或无关文件', (t) => {
  const root = fixture(t, {
    [REFERENCING]: REFERENCING_TEXT,
    [TARGET]: 'Stale',
    [SOURCE]: 'Fresh',
    // 与镜像同目录、同名的 `.tsx` 不是声明源码：绝不能拿来冒充 `.d.ts`。
    'src/client/contract/client-services.tsx': 'export const stale = 1\n',
    'src/client/contract/unrelated.tsx': 'export const unrelated = 1\n',
    'src/client/unrelated.tsx': 'export const other = 1\n',
  })

  copyTypeDeclarations({ root })

  assert.equal(read(root, TARGET), 'Fresh')
  assert.equal(existsSync(join(root, 'lib/types/client/contract/client-services.tsx')), false,
    '不得复制被引用镜像的 .tsx 同名文件')
  assert.equal(existsSync(join(root, 'lib/types/client/contract/unrelated.tsx')), false,
    '不得复制同目录无关的 .tsx')
  assert.equal(existsSync(join(root, 'lib/types/client/unrelated.tsx')), false,
    '不得复制声明图之外的 .tsx')
  assert.equal(existsSync(join(root, 'lib/types/client/contract/unrelated.d.ts')), false,
    '不得凭 .tsx 生成 .d.ts 镜像')
})

test('镜像源码只有 .tsx 时不得冒充 .d.ts 源', (t) => {
  // 目标缺失、`.d.ts` 源码缺失，只有同名 `.tsx`：必须失败而不是复制 `.tsx`。
  const root = fixture(t, {
    'lib/types/client/settings.d.ts': "import type { X } from './contract/client-services.d.ts';\n",
    'src/client/contract/client-services.tsx': 'export const stale = 1\n',
  })

  assert.throws(() => copyTypeDeclarations({ root }),
    /client-services\.d\.ts[\s\S]*不存在/,
    '.tsx 不是声明源码：必须显式失败')
})
