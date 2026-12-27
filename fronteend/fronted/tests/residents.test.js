import test from 'node:test'
import assert from 'node:assert/strict'
import {choices, prepareResidents, residentMap, residentsCsv} from '../src/atlas/residents.js'
import {comparisonFrame, comparisonRoutes} from '../src/atlas/siting.js'

function fixture() {
  const xy=[127.1,36.8], end=[127.101,36.8]
  const rows=[1,2,3,4].map(i=>({code:'441310000'+i,district:'동남구',name:'검토리'+i,
    points:[{code:'c'+i,lon:xy[0],lat:xy[1]}]}))
  const areas=Object.fromEntries(rows.map((r,i)=>[r.code,i===3 ? {people:null,older:null} : {people:100,older:20}]))
  const route=(i,n,id)=>['c'+i,n,id,100,xy,[xy,end]]
  const plan={pins:rows.slice(0,3).map((r,i)=>({code:r.code,id:i+1,xy:end})),
    routes:[route(1,50,1),route(2,75,2),route(3,75,3)],scores:[200,40,3,10200000]}
  const model={version:1,speed:4,minutes:10,access:100,clearance:300,registration:'2026-11-30',size:75,bound:200,
    areas,population:{c1:100,c2:100,c3:100,c4:null},before:[route(1,50,'s')],frontier:[plan.scores],
    plans:Object.fromEntries(Object.keys(choices).map(k=>[k,structuredClone(plan)]))}
  const sites=[{id:'s',lon:end[0],lat:end[1],capacity:50}]
  return {model,load:()=>prepareResidents(rows,model,sites)}
}

test('정원에 따라 나눈 같은 격자의 인원을 합산하고 설치 전·후에 같은 시계를 쓴다',()=>{
  const study=fixture().load(), p=study.plans.people
  assert.deepEqual([p.covered,p.n,p.before,p.after,p.older,p.fair],[3,300,50,250,40,3])
  const paths=comparisonRoutes(p,p)
  assert.equal(comparisonFrame(paths,89,true).current,0)
  const old=comparisonFrame(paths,90,false)
  assert.deepEqual([old.previous,old.current],[50,250])
  assert.equal(old.movements.filter(m=>m.status==='waiting').length,3)
  const one=comparisonFrame(comparisonRoutes(p,p,2),600,true)
  assert.deepEqual([one.previous,one.current,one.movements[0].people],[0,75,75])
})

test('히트맵 강도 기준을 고정하고 주민등록 자료 누락은 0명과 구분한다',()=>{
  const study=fixture().load(),p=study.plans.older
  const before=residentMap(study,p,false,true), after=residentMap(study,p,true,true)
  assert.equal(before.peak,after.peak)
  assert.equal(before.hot.length,3)
  assert.equal(after.hot.length,2)
  assert.equal(after.hot[0].heatWeight,5)
  assert.equal(p.areas[3].people,null)
  const csv=residentsCsv(study).trim().split('\r\n')
  assert.equal(csv.length,5)
  assert.match(csv.at(-1),/"2026-11-30","",""/)
})

test('정원 초과·인구 중복·잘못된 경로·급조된 목적함수와 누락된 원본을 거부한다',()=>{
  for(const alter of [
    m=>m.before[0][1]++,
    m=>m.plans.people.routes[0][1]++,
    m=>m.plans.people.routes[1][1]++,
    m=>m.plans.people.routes[0][3]=700,
    m=>m.plans.older.pins[0].xy=[127.3,36.8],
    m=>m.plans.balanced.scores[2]=0,
    m=>m.population.c4=0,
    m=>delete m.population.c1,
    m=>m.areas['4413100002'].people++
  ]) {
    const {model,load}=fixture()
    alter(model)
    assert.throws(load)
  }
})
