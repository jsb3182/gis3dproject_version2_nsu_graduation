// 공개 v5 순서에 맞는 500m 용도별 집계와 반올림한 주간 예측 결과만 v6에 추가한다.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {activityBase,validateActivity} from '../src/atlas/cityActivity.js'
import {decodeCity} from '../src/atlas/cityData.js'
import {openBucket,syncFile} from './map-storage.mjs'

const mode=process.argv[2]
assert.ok(['check','publish','verify'].includes(mode))
const read=(name,expected)=>{
  const bytes=readFileSync(new URL('../../../.tmp/atlas-city/'+name+'.json',import.meta.url))
  assert.equal(createHash('sha256').update(bytes).digest('hex'),expected,name+' 지문 불일치')
  return JSON.parse(bytes)
}
const city=await decodeCity(read('city','62f1a218fa9d3cefaa69e4bb31209bea6752b636cd7d545239ed10833f55551e'))
const counts=read('activity','b5c5ab9873fae226c26156b07013276ae44b90f17128d266325207f670fe899d')
const forecast=read('forecast','02cd94bc88cbb6b1a21ef0b17f54f92a36f402cdbc57e1900ed9b958dddeb3a5')
const study=validateActivity(city,{...counts,forecast})
const bytes=Buffer.from(JSON.stringify(study))
assert.ok(bytes.length<64000)
assert.doesNotMatch(bytes.toString(),/ufid|bldrgst|pnu|필지번호|주소|secret|token|password|@|[A-Za-z]:\\/i)
if(mode!=='check') {
  const store=mode==='publish'?await openBucket(readFileSync(0,'utf8').trim()):null
  await syncFile(store,activityBase,{name:'activity.json',type:'application/json',bytes})
}
console.log(mode,activityBase,bytes.length,'bytes',forecast.last,forecast.weeks,'주')
