import {dataBase, STORAGE, HOST} from '../src/atlas/endpoints.js'
import {mapType, releaseUrl, syncFile} from '../scripts/map-storage.mjs'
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

test('공개 지도와 GeoServer WMTS는 같은 Supabase 버전을 사용하고 이전 웹 주소도 연결한다',()=>{
  const url=releaseUrl(hosting)
  const env={VITE_ATLAS_DATA_URL:url,ATLAS_HOSTING_ORIGIN:HOST}
  assert.equal(current,HOST)
  assert.equal(url,dataBase(env))
  assert.equal(dataBase({BASE_URL:'/dev/'}),'/dev/data/')
  const xml=describeTiles([126,36,127,37],[],'/',env)
  assert.ok(xml.includes(url+'WMTSCapabilities.xml'))
  assert.ok(xml.includes(url+'network/{TileMatrix}/{TileCol}/{TileRow}.png'))
  assert.ok(!xml.includes(HOST))
  for(const value of ['',STORAGE,STORAGE+'v1/../',STORAGE+'v0/',url+'?key',url.replace('.co/', '.co.other/')]) {
    assert.throws(()=>dataBase({VITE_ATLAS_DATA_URL:value}))
  }
  assert.throws(()=>releaseUrl({...hosting,ignore:[]}))
})

test('공개 자료는 정의된 JSON과 WMTS 파일로 한정한다',()=>{
  assert.equal(mapType('shelters.json'),'application/json')
  assert.equal(mapType('network/4/13/6.png'),'image/png')
  assert.equal(mapType('WMTSCapabilities.xml'),'application/xml')
  for(const file of ['../cheonan.json','index.html','local.zip','token.json','network/1/2/3.js','config.toml','hours.json']) {
    assert.throws(()=>mapType(file))
  }
})

test('Storage에 없는 파일만 쓰고 공개본의 출처, 형식과 내용을 모두 대조한다',async()=>{
  const url = releaseUrl(hosting)
  const entry={name:'cheonan.json',type:'application/json',bytes:Buffer.from('{}')}
  let uploads=0
  const store={
    exists:async()=>({data:uploads>0}),
    upload:async(path,bytes,options)=>{
      assert.equal(STORAGE+path,url+entry.name)
      assert.equal(bytes,entry.bytes)
      assert.equal(options.upsert,false)
      uploads++
      return {error:null}
    }
  }
  const get=async(path,options)=>{
    assert.equal(path,url+entry.name)
    assert.deepEqual(options.headers,{Origin:HOST})
    return new Response('{}',{headers:{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'}})
  }
  await syncFile(store,url,entry,get)
  await syncFile(store,url,entry,get)
  await assert.rejects(syncFile(store,url,{...entry,bytes:Buffer.from('[]')},get),/불일치/)
  await assert.rejects(syncFile(null,url,entry,async()=>new Response('{}')),/CORS/)
  await assert.rejects(syncFile(null,url,entry,async()=>new Response('{}',{headers:{'Access-Control-Allow-Origin':'*'}})),/cheonan/)
  assert.equal(uploads,1)
})

test('WMTS의 일반 텍스트 응답도 원문에 일치해야 하며 다른 자료에는 허용하지 않는다',async()=>{
  const url=releaseUrl(hosting)
  const xml='<Capabilities version="1.0.0"/>'
  const get=async()=>new Response(xml,{headers:{'Content-Type':'text/plain; charset=utf-8','Access-Control-Allow-Origin':'*'}})
  const entry={name:'WMTSCapabilities.xml',type:'application/xml',bytes:Buffer.from(xml)}
  await syncFile(null,url,entry,get)
  await assert.rejects(syncFile(null,url,{...entry,bytes:Buffer.from('다른 문서')},get),/불일치/)
  await assert.rejects(syncFile(null,url,{...entry,name:'simulation.json',type:'application/json'},get),/simulation/)
})
