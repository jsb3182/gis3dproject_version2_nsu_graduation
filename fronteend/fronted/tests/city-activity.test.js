import test from 'node:test'
import assert from 'node:assert/strict'
import {activityScenarios,activitySummary,validateActivity,remainingPoints,weights,modelNames} from '../src/atlas/cityActivity.js'

const cells=[{code:'44131101',node:0,people:190,older:90},{code:'44131102',node:2,people:14,older:4},
  {code:'44131102',node:-1,people:6,older:6},{code:'44133101',node:1,people:500,older:0}]
const areas={'44131101':{people:190},'44131102':{people:20},'44133101':{people:500},'44131000':{people:null}}
const base={cells,areas}
const series=['동남구','서북구'].flatMap(gu=>['유입','유출'].map(flow=>({gu,flow,selected:'ridge',predicted:1000,
  trend:Array(12).fill(100),index:100,models:Object.keys(modelNames).map(id=>({id,wape:2,mae:20,predicted:1000}))})))
const data={version:1,city:'v5',date:'2026-12-09',counts:{edu:[0,2,1,1],work:[1,2,0,1],retail:[0,1,2,1]},
  audit:Object.fromEntries(['edu','retail','work'].map(k=>[k,{ledger:6,matched:5,used:4}])),
  forecast:{version:1,source:'통신 모바일 인구이동량 통계',weeks:205,series,last:'2026.12.1주차',next:'2026.12.2주차',
    validation:{start:'2026.01.1주차',end:'2026.11.4주차',weeks:48}}}
test('활동 집계에서 원본 필드, 잘못된 주차·모델·격자 대응을 거절한다',()=>{
  assert.equal(validateActivity(base,data),data)
  for(const change of [d=>d.raw=1,d=>d.counts.edu.pop(),d=>d.audit.work.used=0,d=>d.forecast.last=d.forecast.next,
    d=>d.forecast.series[0].models[3].wape=4,d=>d.forecast.series[1].flow='유입',d=>d.forecast.series[0].trend[0]=NaN]) {
    const copy=structuredClone(data)
    change(copy)
    assert.throws(()=>validateActivity(base,copy))
  }
})
test('두 구 각각의 인구와 고령자 위치를 보존하고 결측을 유지한다',()=>{
  const original=structuredClone(base)
  for(const weight of Object.keys(weights)) for(const percent of [5,10]) for(const connected of [false,true]) {
    const scenarios=activityScenarios(base,data,{percent,weight,connected})
    assert.equal(scenarios.length,5)
    for(const s of scenarios) {
      assert.equal(s.cells[3].people,500)
      assert.deepEqual(s.cells.map(c=>c.older),[90,4,6,0])
      assert.equal(s.areas['44131101'].people+s.areas['44131102'].people,210)
      assert.equal(s.areas['44131000'].people,null)
      assert.equal(s.areas['44131102'].people,s.cells[1].people+s.cells[2].people)
      if(connected) assert.equal(s.cells[2].people,6)
    }
  }
  assert.deepEqual(base,original)
  assert.throws(()=>activityScenarios(base,data,{percent:150}))
  assert.throws(()=>activityScenarios(base,data,{activity:'observed'}))
})
test('주간 관외 이동량을 대피 수요로 환산하지 않는다',()=>{
  const copy=structuredClone(data)
  copy.forecast.series[0].predicted=99000
  const get=d=>activityScenarios(base,d,{activity:'edu',percent:10})
  assert.deepEqual(get(copy),get(data))
  const s=activitySummary(base,data,get(data)[1])
  assert.equal(s.net,10)
  assert.equal(s.assigned,61)
  assert.equal(s.unlinked,10)
})
test('미도착에는 이동 중과 미배정을 포함하고, 설치 전후와 고령 필터를 적용한다',()=>{
  const r={activity:{points:[{people:9,older:3}]},beforeTrips:[{key:0,n:4,time:20}]}
  const p={flows:[{key:1,n:2,time:40}]}
  const at=(t,post=true,seniors=false)=>remainingPoints(r,p,t,post,seniors)[0].people
  assert.deepEqual([at(10),at(20),at(40,false),at(40),at(40,true,true)],[9,5,5,3,1])
  assert.equal(r.activity.points[0].people,9)
})
