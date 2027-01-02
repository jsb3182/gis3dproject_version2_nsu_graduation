import test from 'node:test'
import assert from 'node:assert/strict'
import {optimizeCity} from '../src/atlas/cityOptimize.js'
import {distance} from '../src/atlas/locations.js'

const candidates=Array.from({length:5},(_,id)=>({id,lon:127+id*.01,lat:36.8,code:'44131'}))
function evaluate(ids) {
  const sum=v=>ids.reduce((n,id)=>n+v[id],0)
  return {
    gain:sum([100,80,55,35,30]),older:sum([0,10,50,15,0]),
    median:10000-sum([100,120,90,40,200]),coverage:sum([101,80,70,180,50]),
    equity:ids.length,saved:sum([300,500,200,150,140]),
  }
}
const run=options=>optimizeCity({candidates,count:2,evaluate,...options})
const picks=results=>Object.fromEntries(results.map(({id,ids})=>[id,ids]))

test('같은 후보에서 가중 배정, 벌점 포함 시간, 정원 무시 도달 범위의 선택이 구별된다',()=>{
  const a=picks(run({count:1})), b=picks(run({count:1,priority:100}))
  assert.deepEqual(Object.keys(a),['nsga','ga','greedy','random','median','mclp'])
  for(const k of ['nsga','ga','greedy']) {
    assert.deepEqual(a[k],[0])
    assert.deepEqual(b[k],[2])
  }
  assert.deepEqual(a.median,[4])
  assert.deepEqual(a.mclp,[3])
  const c=picks(run({priority:80}))
  assert.deepEqual(c.greedy,[1,2])
  assert.deepEqual(c.median,[1,4])
  assert.deepEqual(c.mclp,[0,3])
})

test('유전 탐색은 단독 최고 후보가 속한 탐욕 조합을 개선할 수 있다',()=>{
  const score=ids=>{
    const gain=ids.length===2 && ids.includes(0)?100:evaluate(ids).gain
    return {...evaluate(ids),gain}
  }
  const plans=picks(run({evaluate:score}))
  assert.ok(plans.greedy.includes(0))
  assert.deepEqual(plans.ga,[1,2])
  assert.deepEqual(plans.nsga,[1,2])
})

test('가운데 후보가 양쪽을 막으면 한 구역 안에서도 300m 이상 떨어진 양 끝을 골라 수를 맞춘다',()=>{
  const narrow=[0,-.002,.002,.002].map((dx,id)=>({...candidates[id],lon:127+dx}))
  for(const plan of run({candidates:narrow,count:10})) {
    const [a,b]=plan.ids
    assert.equal(plan.ids.length,2)
    assert.ok(distance(narrow[a],narrow[b])>=300)
  }
  assert.ok(run({candidates:[]}).every(r=>r.ids.length===0 && r.tests===0))
  assert.ok(run({candidates:narrow.slice(1,2)}).every(r=>r.ids.length===1 && r.ids[0]===1))
})

test('후보 순서와 독립적으로 시드를 재현하고 원본을 보존하며 공통 준비와 알고리즘별 실평가를 분리한다',()=>{
  const points=Array.from({length:1500},(_,id)=>Object.freeze({
    id:id*17,lon:127+(id%50)*.004,lat:36.7+Math.floor(id/50)*.004,
  }))
  const source=new Map(points.map(p=>[p.id,p]))
  let calls=0
  const measure=ids=>{
    calls++
    const gain=ids.reduce((n,id)=>n+id%73,0)
    return {gain,older:gain>>1,saved:gain*25,equity:0,coverage:gain+2,median:100000-gain}
  }
  const a=run({candidates:Object.freeze(points),count:10,evaluate:measure})
  assert.equal(a[0].prepTests,1500)
  assert.equal(calls,a[0].prepTests+a.reduce((n,r)=>n+r.tests,0))
  assert.ok(calls<=6500)
  for(const r of a) {
    assert.equal(r.pool,120)
    assert.equal(r.ids.length,10)
    assert.equal(r.prepMs,a[0].prepMs)
    assert.ok(r.ms>=0 && r.tests>=1)
    for(const [i,id] of r.ids.entries()) {
      for(const other of r.ids.slice(0,i)) {
        assert.ok(other<id)
        assert.ok(distance(source.get(id),source.get(other))>=300)
      }
    }
  }
  const b=run({candidates:[...points].reverse(),count:10,evaluate:measure})
  assert.deepEqual(picks(a),picks(b))
  assert.deepEqual(a.map(r=>r.tests),b.map(r=>r.tests))
  assert.notDeepEqual(picks(a).random,picks(run({candidates:points,count:10,evaluate:measure,seed:7})).random)
})

test('혼동되는 후보 번호와 비정상 입력 및 빠진 평가 축을 거절한다',()=>{
  for(const count of [0,11,1.5]) assert.throws(()=>run({count}),/시설 수/)
  for(const priority of [-1,101,NaN]) assert.throws(()=>run({priority}),/가중치/)
  assert.throws(()=>run({candidates:[...candidates,candidates[0]]}),/중복/)
  assert.throws(()=>run({candidates:[{...candidates[0],lon:NaN}]}),/좌표/)
  assert.throws(()=>run({evaluate:ids=>({...evaluate(ids),median:Infinity})}),/평가값/)
})
