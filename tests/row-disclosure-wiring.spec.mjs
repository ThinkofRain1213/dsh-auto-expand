/** 两类生产行必须共用带登记能力的手动意图 hook，且保留原自动判据。 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

function read(path) {
  return readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
}

test('思考行使用 useRegisteredAutoDisclosure 包裹原 autoOpenFor 判据', () => {
  const source = read('src/client/assistant/AutoReasoningRow.tsx')
  assert.match(source, /import\s*\{\s*useRegisteredAutoDisclosure\s*\}\s*from\s*['"]\.\.\/manual-row-registry\.ts['"]/)
  assert.match(source, /useRegisteredAutoDisclosure\(\s*autoOpenFor\(\s*\{/)
  assert.doesNotMatch(source, /\buseAutoDisclosure\s*\(/)
})

test('工具行使用 useRegisteredAutoDisclosure 包裹原 toolRowAutoOpen 判据', () => {
  const source = read('src/client/tool/use-tool-disclosure.ts')
  assert.match(source, /import\s*\{\s*useRegisteredAutoDisclosure\s*\}\s*from\s*['"]\.\.\/manual-row-registry\.ts['"]/)
  assert.match(source, /useRegisteredAutoDisclosure\(\s*toolRowAutoOpen\(\s*\{/)
  assert.doesNotMatch(source, /\buseAutoDisclosure\s*\(/)
})
