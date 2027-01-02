import test from 'node:test'
import assert from 'node:assert/strict'
import {optimizeCity} from '../src/atlas/cityOptimize.js'

const points=n=>Array.from({length:n},(_,id)=>({id,lon:127+id*.01,lat:36.8}))
const value=([gain,older,equity,saved])=>({gain,older,equity,saved,coverage:gain,median:10000-saved})

test('네 목표 기준으로 지배된 해와 동점 중복을 빼고 선호 기본안을 첫 항목으로 유지한다',()=>{
  const values=[[90,20,1,30],[90,20,1,30],[70,50,1,20],[80,10,5,10],[50,10,1,90],[80,20,1,30]]
  const evaluate=([id])=>({...value(values[id]),coverage:id*500,median:100-id})
  const candidates=points(values.length)
  for(const priority of [0,100]) {
    const [r]=optimizeCity({candidates,count:1,evaluate,priority})
    const {total,options}=r.frontier
    assert.equal(total,4)
    assert.deepEqual(options.map(x=>x.key).sort(),['0','2','3','4'])
    assert.deepEqual(r.ids,[priority===0?0:2])
    assert.deepEqual(options[0].ids,r.ids)
    assert.notEqual(options[0].ids,r.ids)
    for(const item of options) {
      const [gain,older,equity,saved]=values[item.ids[0]]
      assert.deepEqual(item,{key:item.ids.join(','),ids:item.ids,gain,older,equity,saved})
    }
  }
})

test('목표별 최댓값을 보존하며 여섯 안으로 줄이고 원본 후보 순서가 바뀌어도 같은 결과를 낸다',()=>{
  const candidates=points(15)
  const evaluate=([id])=>value([100-id,id,id===5?12:0,id===7?16000:0])
  const run=rows=>optimizeCity({candidates:rows,count:1,evaluate})[0].frontier
  const f=run(candidates)
  assert.equal(f.total,15)
  assert.equal(f.options.length,6)
  const keys=new Set(f.options.map(x=>x.key))
  assert.equal(keys.size,6)
  for(const id of ['0','14','5','7']) assert.ok(keys.has(id))
  assert.deepEqual(run([...candidates].reverse()),f)
})

test('차이가 없는 목표는 거리 계산에서 제외하고 양 극단 사이에 고르게 분포한 안을 선택한다',()=>{
  const evaluate=([id])=>value([100-id,id,0,0])
  const [{frontier}]=optimizeCity({candidates:points(17),count:1,evaluate})
  assert.equal(frontier.total,17)
  assert.deepEqual(frontier.options.map(x=>x.key),['0','16','8','4','12','2'])
})

test('단독 사전 평가를 제외한 조합만 제시하고 여섯 방법의 기존 선택과 평가 횟수를 바꾸지 않는다',()=>{
  const candidates=points(8).map((p,i)=>({...p,id:(i+1)*7}))
  let calls=0
  const evaluate=ids=>{
    calls++
    const n=ids.reduce((s,id)=>s+id,0)
    return {...value([400-n,n,n%4,(n%17)*600]),median:10000-n,coverage:n}
  }
  const results=optimizeCity({candidates,count:3,evaluate})
  assert.equal(calls,results.reduce((n,x)=>n+x.tests,0))
  assert.deepEqual(results.map(r=>[r.id,r.tests,r.ids]),[
    ['nsga',64,[7,14,21]],['ga',64,[7,14,21]],['greedy',21,[7,14,21]],
    ['random',1,[42,49,56]],['median',21,[42,49,56]],['mclp',21,[42,49,56]],
  ])
  assert.ok(results.slice(1).every(r=>!('frontier' in r)))
  const {total,options}=results[0].frontier
  // 서로 다른 세 수의 합은 7×6에서 7×21까지이며 합이 같으면 네 지표도 같다.
  assert.equal(total,16)
  assert.equal(options[0].key,'7,14,21')
  assert.ok(options.every(o=>o.ids.length===3 && o.key===o.ids.join(',')))
})

test('유효 후보가 없으면 빈 목록을, 이격 조건 때문에 개수가 줄어들면 실제 개수의 해만 제공한다',()=>{
  const evaluate=()=>value([0,0,0,0])
  const [empty]=optimizeCity({candidates:[],count:3,evaluate})
  assert.deepEqual(empty.frontier,{total:0,options:[]})
  const candidates=points(4).map(p=>({...p,lon:127}))
  const [one]=optimizeCity({candidates,count:3,evaluate})
  assert.deepEqual(one.frontier,{total:1,options:[{key:'0',ids:[0],gain:0,older:0,equity:0,saved:0}]})
})
