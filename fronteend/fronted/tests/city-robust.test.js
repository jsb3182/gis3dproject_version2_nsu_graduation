import test from 'node:test'
import assert from 'node:assert/strict'
import {computeCity} from '../src/atlas/cityEngine.js'

const point=node=>({lon:127+[0,2000,10000,12000,13000][node]/1e6,lat:36})
const roads={
  nodes:[0,0,2000,0,10000,0,12000,0,13000,0],
  links:[0,1,19000,19000,0,2,3,19000,19000,0,3,4,9000,9000,0],controls:[],
  sites:[{...point(4),node:4,access:0,id:'기존',capacity:20}],
  candidates:[{...point(1),id:1,code:'동',land:{status:'review'}},
    {...point(3),id:3,code:'리',land:{status:'priority'}}],
}
function demand(id,a) {
  const cells=[{...point(0),node:0,access:0,code:'동',people:a,older:30},
    {...point(2),node:2,access:0,code:'리',people:1000-a,older:40},
    {...point(1),node:-1,access:0,code:'리',people:11,older:5}]
  const areas={동:{people:a,older:30},리:{people:1011-a,older:45},결측:{people:null,older:null}}
  return {id,cells,areas}
}
const demands=()=>[demand('home',600),demand('edu',450),demand('retail',250),demand('work',100),demand('mixed',350)]
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} ≠ ${b}`)

function checkFixed(graph,input,options,result) {
  for(const [i,row] of result.robust.rows.entries()) {
    const s=input[i]
    assert.equal(row.id,s.id)
    for(const id of ['nsga','robust']) {
      const selected=result.plans.find(p=>p.id===id)
      const candidates=graph.candidates.filter(p=>selected.ids.includes(p.id))
      const r=computeCity({...graph,...s,candidates},options)
      const p=r.plans[0]
      const metric=row[id]
      assert.equal(row.before,r.before.served)
      for(const key of ['gain','served','older','saved']) near(metric[key],p[key])
      assert.equal(metric.olderGain,p.older-r.before.older)
      const sum=p.areas.reduce((n,a)=>a.people ? n+a.people*(1-a.served/a.people)**2 : n,0)
      near(metric.worstRate,Math.sqrt(sum/r.people))
    }
  }
}

test('고정한 두 입지를 5개 조건에 각각 재배정하고 미연결 인구를 포함해 인구가중 RMS를 계산한다',()=>{
  const s=demands(), graph={...roads,...s[0]}, options={count:1,capacity:1000}
  const copy=structuredClone(s)
  const base=computeCity(graph,options)
  const result=computeCity(graph,options,null,s)
  assert.deepEqual(result.plans.slice(0,6).map(p=>p.ids),base.plans.map(p=>p.ids))
  assert.deepEqual(result.plans[0].ids,[1])
  const robust=result.plans.find(p=>p.id==='robust')
  assert.deepEqual(robust.ids,[3])
  assert.equal(robust.gain,380)
  assert.equal(result.robust.nsga.minGain,100)
  assert.equal(result.robust.robust.minGain,380)
  assert.equal(result.robust.robust.minServed,400)
  assert.equal(result.robust.robust.minOlderGain,40)
  assert.equal(result.robust.robust.maxWorstRate,Math.max(...result.robust.rows.map(row=>row.robust.worstRate)))
  assert.ok(result.robust.robust.maxWorstRate<result.robust.nsga.maxWorstRate)
  assert.ok(robust.flows.every(t=>result.tracks[t.path].site===3))
  checkFixed(graph,s,options,result)
  assert.deepEqual(s,copy)
})

test('혼잡 배율이 바뀌는 출발지와 초기 수요가 0인 연령층의 도달 시간을 다시 탐색한다',()=>{
  const s=demands()
  s[3]=demand('work',30)
  const graph={...roads,...s[3]}
  for(const options of [{minutes:5,crowd:100,count:2},{minutes:5,count:2},
    {minutes:10,count:2,closedId:'기존',fire:{...point(1),radius:20}}]) {
    const result=computeCity(graph,options,null,s)
    checkFixed(graph,s,options,result)
  }
})

test('활성 수요의 AI안과 수동 후보는 유지하고 하위 조건만으로 추가 후보를 생성하지 않는다',()=>{
  const s=demands(),graph={...roads,...s[2]},options={manual:point(1)}
  const result=computeCity(graph,options,{areas:{}},s)
  assert.deepEqual(result.plans.slice(6).map(p=>p.id),['ai','robust','manual'])
  const empty=computeCity({...graph,candidates:[]},{},null,s)
  assert.equal(empty.robust.robust.minGain,0)
  assert.deepEqual(empty.robust.robust,empty.robust.nsga)
})

test('서로 다른 망·위치·인구 합계, 누락·중복한 조건을 거부한다',()=>{
  const graph={...roads,...demands()[0]}
  for(const edit of [s=>s.pop(),s=>{s[1].id='work'},s=>s[1].cells.reverse(),
    s=>s[1].cells[0].older++,s=>s[1].areas.동.people++,s=>{s[1]=demand('edu',10)},
    s=>{s[1].cells[0].people++;s[1].areas.동.people++},s=>{s[0]=demand('home',300)}]) {
    const s=demands()
    edit(s)
    assert.throws(()=>computeCity(graph,{},null,s),/활동 조건/)
  }
})
