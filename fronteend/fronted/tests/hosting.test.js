import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {atlasOrigin} from '../../../supabase/functions/_shared/atlas-origin.mjs'
import {siteOrigin} from '../scripts/site-origin.mjs'
import {describeTiles} from '../scripts/wmts.mjs'

const hosting = JSON.parse(readFileSync(new URL('../firebase.json',import.meta.url))).hosting
const current = `https://${hosting.site}.web.app`
const old = 'https://jsb3182.github.io'
const origin = (from,extra=current)=>atlasOrigin(new Request('https://api.invalid',
  {headers:from ? {Origin:from} : {}}),old,extra)

test('지도 함수는 설정한 두 출처만 구별하고 임의 요청과 비슷한 도메인을 거부한다',()=>{
  assert.equal(origin(current),current)
  assert.equal(origin(old),old)
  assert.equal(origin(current,''),undefined)
  assert.equal(origin(old,''),old)
  for(const from of ['', 'null', '*', current+'/', current+':123', current+'.test',
    current.replace('https:', 'http:'), 'https://test.web.app', current+'@other.example']) {
    assert.equal(origin(from),undefined)
  }
  for(const from of ['null','*','http://test.web.app',current+'/']) assert.equal(origin(from,from),undefined)
})

test('직접 배포는 dist만 공개하고, WMTS·출처 검사는 실제 기본 주소를 쓴다',()=>{
  assert.equal(hosting.public,'dist')
  const env = {ATLAS_HOSTING_ORIGIN:current, PAGES_BASE:'/'}
  assert.equal(siteOrigin(env),current)
  const xml = describeTiles([126,36,127,37],[],'/',env)
  assert.ok(xml.includes(current+'/data/network/{TileMatrix}/{TileCol}/{TileRow}.png'))
  assert.ok(xml.includes(current+'/data/WMTSCapabilities.xml'))
  assert.doesNotMatch(xml,/github\.io|localhost|127\.0\.0\.1/)
  for(const bad of ['','http://test.web.app',current+'/',current+'.test',current+'?x',current+'">']) {
    assert.throws(()=>siteOrigin({ATLAS_HOSTING_ORIGIN:bad}))
  }
})

test('배포 직후에는 HTML을 다시 검증하고 파일명에 해시가 붙은 에셋만 장기 캐시한다',()=>{
  const policy=path=>hosting.headers.find(rule=>rule.source===path)?.headers.find(h=>h.key==='Cache-Control')?.value
  for (const path of ['/','/index.html']) assert.match(policy(path),/^no-cache, max-age=0, must-revalidate$/)
  assert.match(policy('/data/**'),/max-age=0, must-revalidate/)
  assert.match(policy('/assets/**'),/immutable/)
})
