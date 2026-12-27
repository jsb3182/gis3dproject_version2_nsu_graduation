// 법정리 도착 집계와 보행시간 지도만 새 버전 경로에 발행한다. 기존 파일은 덮어쓰지 않는다.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {openBucket,syncFile} from './map-storage.mjs'
import {studyRoot,prepareAccess} from '../src/atlas/homes.js'
import {prepareHourly} from '../src/atlas/hourly.js'
import {prepareResidents} from '../src/atlas/residents.js'

const mode=process.argv[2]
assert.ok(['check','publish','verify'].includes(mode))
const entries=[]
function verified(name,hash) {
  const bytes=readFileSync('../../.tmp/atlas-homes/'+name)
  assert.equal(createHash('sha256').update(bytes).digest('hex'),hash)
  assert.doesNotMatch(bytes.toString('utf8'),/B\d{5}|origins|bldrgst_pk|geoidn|pnu|ufid|address|도로명주소|대지위치|@|token|secret|password|[A-Za-z]:\\/i)
  entries.push({name,type:'application/json',bytes})
  return JSON.parse(bytes)
}
// 공개판 v4에 포함되는 두 JSON 파일의 SHA-256 체크섬
const summaryDigest='a477c7650a00e889399f4e862faf3b220347b24059f9dd9622f2b1c0e761efb6'
const walkingDigest='1133dc3ca15038b5b715fc28512bb81604481b7f2c37bc077ac5e54b5a3d03df'
const model=verified('summary.json',summaryDigest)
const data=verified('access.json',walkingDigest)
assert.equal(model.version,4)
assert.equal(model.audit.source,'SHP')
const read=name=>JSON.parse(readFileSync(name+'.json'))
const sites=read('public/data/shelters')
const base='../../supabase/functions/atlas-hourly/assets/'
const catalog=prepareHourly(read(base+'grid'),read(base+'roads'),sites)
const study=prepareResidents(catalog.rows,model,sites)
const access=prepareAccess(study,data)
assert.deepEqual([access.length,study.plans.people.n,study.plans.people.after],[16183,121335,41123])
assert.ok(access.every(h=>!('people' in h) && !('older' in h) && !('units' in h)))
if(mode!=='check') {
  const store=mode==='publish' ? await openBucket(readFileSync(0,'utf8').trim()) : null
  for (const entry of entries) await syncFile(store,studyRoot,entry)
}
console.log(mode,access.length,'동 보행시간 · 법정리 도착 집계',studyRoot)
