import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const base = process.env.PAGES_BASE || '/'
const html = readFileSync('dist/index.html', 'utf8')
for (const [, path] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
  assert.ok(path.startsWith(base) && existsSync(join('dist', path.slice(base.length))), path)
}
for (const path of ['cesium/index.js', 'cesium/Workers', 'cesium/Widgets/widgets.css',
  'data/shelters.json', 'data/simulation.json']) {
  assert.ok(existsSync(join('dist', path)), path)
}
let total = 0
for (const path of readdirSync('dist', {recursive: true})) {
  const file = join('dist', path)
  const info = statSync(file)
  if (!info.isFile()) continue
  total += info.size
  assert.doesNotMatch(path, /(?:^|[\\/])(?:\.env|node_modules|\.git)|\.(?:py|log|sql|csv|xlsx|zip|pem|map)$/i)
  if (path.startsWith('assets') && path.endsWith('.js')) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /eyJ[a-zA-Z0-9_-]{18,}\.|jdbc:postgresql|serviceKey=|localhost:808/)
  }
}
assert.ok(total < 100 * 1024 * 1024)
console.log('배포 폴더 검증 완료', (total / 1048576).toFixed(1), 'MiB')
