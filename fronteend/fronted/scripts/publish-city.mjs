// 허용된 공개 격자·보행망·입지 판정 묶음만 별도 버전으로 발행한다.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {cityBase,decodeCity} from '../src/atlas/cityData.js'
import {openBucket,syncFile} from './map-storage.mjs'

const mode=process.argv[2]
assert.ok(['check','publish','verify'].includes(mode))
const bytes=readFileSync('../../.tmp/atlas-city/city.json')
const digest='62f1a218fa9d3cefaa69e4bb31209bea6752b636cd7d545239ed10833f55551e'
assert.equal(createHash('sha256').update(bytes).digest('hex'),digest)
assert.ok(bytes.length<6*1024*1024)
const data=await decodeCity(JSON.parse(bytes))
assert.doesNotMatch(JSON.stringify(data),/ufid|bldrgst_pk|pnu|필지번호|주소|secret|token|password|@|[A-Za-z]:\\/i)
assert.deepEqual(Object.keys(data).sort(),['areas','attribution','audit','candidates','cells','controls',
  'counts','links','nodes','osm','registration','sites','terrain','version'])
for(const cell of data.cells) assert.deepEqual(Object.keys(cell).sort(),['access','code','lat','lon','node','older','people'])
for(const pin of data.candidates) assert.deepEqual(Object.keys(pin.land).sort(),['parcel','public','publicMeters','school','status','zone'])
assert.equal(data.candidates.filter(c=>c.land.status==='priority').length,488)
if(mode!=='check') {
  const store=mode==='publish' ? await openBucket(readFileSync(0,'utf8').trim()) : null
  await syncFile(store,cityBase,{name:'city.json',type:'application/json',bytes})
}
console.log(mode,cityBase,data.registration,data.cells.length,'개 격자 조각',data.candidates.length,'개 후보')
