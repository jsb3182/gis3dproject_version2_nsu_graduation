import test from 'node:test'
import assert from 'node:assert/strict'
import {choices, terrainChoices, prepareResidents, residentMap, residentsCsv} from '../src/atlas/residents.js'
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

function timedFixture() {
  const fixtureData=fixture(), {model}=fixtureData
  const ledger={entries:25,main:20,housing:10,highRise:2,residentialArea:1200}
  const years=Object.fromEntries([2020,2021,2022,2023,2024].map(y=>[y,[5,4,1]]))
  const gu={...ledger,years,main:100,entries:105,structural:20}
  for(const area of Object.values(model.areas)) area.ledger={...ledger}
  const xy=[127.1,36.8], line=[xy,[127.1005,36.8],[127.101,36.8]]
  const path=(i,n,id,senior)=>['c'+i,n,id,100,xy,line,senior,
    senior?[0,0,8000,12500,12500]:[0,0,6500,10000,10000],2.5]
  const routes=[path(1,30,1,0),path(1,20,1,1),path(2,65,2,0),path(2,10,2,1),path(3,65,3,0),path(3,10,3,1)]
  const plan={pins:model.plans.people.pins,routes,scores:[200,40,3,9900000,6667]}
  Object.assign(model,{version:2,ledgerMonth:'2026-11',speeds:[4/3.6,.85],districts:{44131:gu,44133:structuredClone(gu)},
    olderPopulation:{c1:20,c2:20,c3:20,c4:null},before:[path(1,50,'s',0)],frontier:[plan.scores],
    plans:Object.fromEntries(Object.keys(terrainChoices).map(k=>[k,structuredClone(plan)]))})
  return fixtureData
}

test('연령별 시간과 구간별 오르막 지연으로 2D·3D 위치와 도착 인원을 맞춘다',()=>{
  const study=timedFixture().load(), p=study.plans.fire
  const paths=comparisonRoutes(p,p)
  const seniors=paths.filter(s=>s.senior)
  assert.deepEqual([study.history.events,p.exposure,p.oldTotal,p.older],[50,66.67,60,40])
  const at50=comparisonFrame(paths,50,true)
  assert.ok(at50.movements[0].lon<127.1005)
  assert.ok(at50.movements.find(m=>m.senior).lon<at50.movements[0].lon)
  assert.equal(comparisonFrame(paths,100,true).current,210)
  assert.equal(comparisonFrame(seniors,124,true).current,0)
  assert.equal(comparisonFrame(seniors,125,true).current,40)
  assert.equal(comparisonFrame(paths,125,true).current,250)
  assert.equal(comparisonFrame(paths,125,false).previous,50)
  assert.match(residentsCsv(study),/화재 이력 65세 이상 증가/)
})

test('고령층 초과 배정, 시간 역행, 구별 합계 불일치와 잘못된 가중치를 거부한다',()=>{
  for(const alter of [
    m=>m.plans.people.routes[2][6]=1,
    m=>m.plans.older.routes[1][7][2]=12600,
    m=>m.plans.balanced.routes[1][7].pop(),
    m=>m.plans.equity.routes[0][7][4]=60100,
    m=>m.olderPopulation.c1=0,
    m=>m.areas['4413100001'].ledger.main=70,
    m=>m.districts['44133'].years[2024][1]--,
    m=>m.plans.fire.scores[4]++,
    m=>m.speeds[1]=1
  ]) {
    const {model,load}=timedFixture()
    alter(model)
    assert.throws(load)
  }
})
