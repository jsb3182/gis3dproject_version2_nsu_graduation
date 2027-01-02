// 검토한 환경 격자·기상 사례·지진옥외대피장소만 v7의 한 파일로 발행한다.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {disasterBase,decodeDisaster} from '../src/atlas/disasterData.js'
import {STORAGE} from '../src/atlas/endpoints.js'
import {openBucket,syncFile} from './map-storage.mjs'

const mode=process.argv[2]
assert.ok(['check','publish','verify'].includes(mode))
assert.equal(disasterBase,STORAGE+'v7/')
function read(name,expected) {
  const bytes=readFileSync(new URL('../../../.tmp/atlas-city/'+name+'.json',import.meta.url))
  assert.equal(createHash('sha256').update(bytes).digest('hex'),expected,name+' 지문 불일치')
  return JSON.parse(bytes)
}
const terrain=read('terrain-all','4941db63dcd45a17f8b2151b854ae983c75c573e1cbbc9f1fcc035f9acbd832b')
const weather=read('weather','8adbdc5a9bff79f63a031eed6b91411a34c78e911a0b11388fd65a730dd5c6d7')
const outdoor=read('outdoor','64a7d1b3a1d2df3533d0c8fead6514c93b0f231847f3c533d4cb36d152eadba1')

// 합치기 전 원본 필드를 확인해 같은 이름의 필드가 덮어써지지 않게 한다.
function fields(row,allowed) {
  assert.deepEqual(Object.keys(row).sort(),allowed.sort())
}
fields(terrain,['version','bounds','width','height','dem','water','forest','buildings','heightClass'])
fields(weather,['mild','rain','dry'])
for(const row of Object.values(weather)) fields(row,['rain','time','wind','direction','humidity'])
fields(outdoor,['source','url','updated','sites'])
for(const site of outdoor.sites) {
  fields(site,['name','lon','lat','type','area'])
  assert.match(site.name,/^[가-힣 ()]+$/u)
  assert.ok(['학교운동장','공원','공설(종합)운동장','체육시설(옥외)'].includes(site.type))
}
assert.equal(new Set(outdoor.sites.map(s=>s.lon+','+s.lat)).size,70)
assert.doesNotMatch(JSON.stringify({weather,outdoor}),/ufid|bldrgst|pnu|필지번호|주소|전화번호|secret|token|password|@|[A-Za-z]:\\/i)

const bundle={...terrain,weather,outdoor}
const decoded=decodeDisaster(bundle)
assert.equal(decoded.buildings.reduce((a,b)=>a+b,0),146278)
const bytes=Buffer.from(JSON.stringify(bundle))
assert.ok(bytes.length<1300000)
if(mode!=='check') {
  const store=mode==='publish'?await openBucket(readFileSync(0,'utf8').trim()):null
  await syncFile(store,disasterBase,{name:'terrain.json',type:'application/json',bytes})
}
console.log(mode,disasterBase+'terrain.json',bytes.length,'bytes',decoded.dem.length,'칸',outdoor.sites.length,'곳')
