import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describeTiles } from './wmts.mjs'

const base = process.env.PAGES_BASE || '/'
const html = readFileSync('dist/index.html', 'utf8')
for (const [, path] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
  assert.ok(path.startsWith(base) && existsSync(join('dist', path.slice(base.length))), path)
}
for (const path of ['cesium/index.js', 'cesium/Workers', 'cesium/Widgets/widgets.css',
  'data/shelters.json', 'data/simulation.json', 'data/road-routes.json']) {
  assert.ok(existsSync(join('dist', path)), path)
}
if (process.env.ATLAS_REQUIRE_BOUNDARIES==='1') {
  assert.ok(readFileSync('dist/data/cheonan.json').equals(readFileSync('public/data/cheonan.json')),
    '검증된 천안시 주제도 자료가 배포본과 일치하지 않습니다.')
}
const net = JSON.parse(readFileSync('src/atlas/map/network.json', 'utf8'))
const simulation = readFileSync('dist/data/simulation.json', 'utf8').replaceAll('\r\n', '\n')
assert.equal(createHash('sha256').update(simulation).digest('hex'), net.source, '모의실험 자료와 GeoServer 타일의 버전이 다릅니다.')
const png = Buffer.from('89504e470d0a1a0a', 'hex')
const [west,south,east,north] = net.extent
const matrices = []
let checked = 0
for (let z = net.minZoom; z <= net.maxZoom; z++) {
  const x = lon => Math.floor((lon + 180) / 360 * 2 ** z)
  const y = lat => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z)
  const minCol = x(west), maxCol = x(east), minRow = y(north), maxRow = y(south)
  matrices.push({z,minCol,maxCol,minRow,maxRow})
  for (let col = minCol; col <= maxCol; col++) {
    for (let row = minRow; row <= maxRow; row++) {
      const path = join('dist/data/network', String(z), String(col), row + '.png')
      const tile = readFileSync(path)
      assert.ok(tile.subarray(0,8).equals(png) && tile.readUInt32BE(16) === 256 && tile.readUInt32BE(20) === 256, path)
      checked++
    }
  }
}
assert.equal(checked, net.count)
writeFileSync('dist/data/WMTSCapabilities.xml', describeTiles(net.extent, matrices, base, process.env))
console.log('GeoServer 타일 검증 완료', checked, '개')
let total = 0
for (const path of readdirSync('dist', {recursive: true})) {
  const file = join('dist', path)
  const info = statSync(file)
  if (!info.isFile()) continue
  total += info.size
  assert.doesNotMatch(path, /(?:^|[\\/])(?:\.env|node_modules|\.git|\.temp|\.branches|\.tmp|private[\\/])|\.(?:py|log|sql|csv|xlsx|zip|pem|map|dpapi|key|p12|pfx|dump)$/i)
  if (/\.(?:m?js|json|html|xml|css)$/i.test(path)) {
    const content = readFileSync(file, 'utf8')
    if (/eyJ[\w-]{8,}\.[\w-]+\.[\w-]+|sb_secret_[\w-]{10,}|sbp_[\w-]{20,}|(?:xkeysib|xsmtpsib)-[\w-]{12,}|-----BEGIN [A-Z0-9 ]*PRIVATE KEY/.test(content)) {
      throw new Error('배포 파일에서 토큰 또는 비밀 키를 발견했습니다. ' + path)
    }
  }
  if (path.startsWith('assets') && path.endsWith('.js')) {
    const content = readFileSync(file, 'utf8')
    if (/jdbc:postgresql|serviceKey=|localhost:808|api\.vworld\.kr\/req\/wmts|[A-F0-9]{8}(?:-[A-F0-9]{4}){3}-[A-F0-9]{12}/.test(content)) {
      throw new Error('배포할 수 없는 서버 설정을 발견했습니다. ' + path)
    }
  }
}
assert.ok(total < 100 * 1024 * 1024)
console.log('배포 폴더 검증 완료', (total / 1048576).toFixed(1), 'MiB')
