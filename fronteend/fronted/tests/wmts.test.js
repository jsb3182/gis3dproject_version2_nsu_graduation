import test from 'node:test'
import assert from 'node:assert/strict'
import {describeTiles} from '../scripts/wmts.mjs'

const bounds = [126.93,36.7,127.34,36.94]
const levels = [{z:10,minRow:398,maxRow:399,minCol:873,maxCol:874}]

test('공개 WMTS는 배포 경로와 검증한 타일 범위만 안내한다', () => {
  const xml = describeTiles(bounds,levels,'/sample/',{PAGES_BASE:'/sample/',GITHUB_REPOSITORY_OWNER:'owner'})
  assert.ok(xml.includes('https://owner.github.io/sample/data/network/{TileMatrix}/{TileCol}/{TileRow}.png'))
  assert.ok(xml.includes('<TileMatrix>10</TileMatrix>'))
  assert.ok(xml.includes('<MinTileRow>398</MinTileRow><MaxTileRow>399</MaxTileRow>'))
  assert.ok(xml.includes('<MinTileCol>873</MinTileCol><MaxTileCol>874</MaxTileCol>'))
  assert.ok(xml.includes('<MatrixWidth>1024</MatrixWidth><MatrixHeight>1024</MatrixHeight>'))
  assert.ok(!xml.includes('127.0.0.1'))
  assert.throws(() => describeTiles(bounds,levels,'/bad"/>/',{}))
})
test('로컬 회원 서버 WMTS는 같은 PC의 전용 포트를 사용한다', () => {
  const xml = describeTiles(bounds,levels,'/',{VITE_ATLAS_SPRING:'same-origin'})
  assert.ok(xml.includes('http://127.0.0.1:8092/data/WMTSCapabilities.xml'))
  assert.ok(!xml.includes('github.io'))
})
