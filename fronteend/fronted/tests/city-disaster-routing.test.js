import assert from 'node:assert/strict'
import test from 'node:test'
import {cityRouter} from '../src/atlas/cityRouter.js'
import {computeCity,presets} from '../src/atlas/cityEngine.js'

const xy=(x,y=0)=>({lon:127+x/1e6,lat:36+y/1e6})
const field=patch=>({bounds:[126.9,35.9,127.1,36.1],unsafe:()=>false,segment:()=>false,
  penalty:()=>0,...patch})
const event=(id,mask)=>({id,title:'시험 '+id,field:mask})
const clear=event('clear',null)
const point=(node,x,access=0)=>({node,...xy(x),access})
const line={nodes:[0,0,1000,0],links:[0,1,10000,10000,0],controls:[[1,2]],
  cells:[{...point(0,0),people:40,older:0,code:'가'}],
  areas:{가:{name:'가동',people:40,older:0}},candidates:[],
  sites:[{...point(1,1000),id:'A',name:'기존 시설',capacity:20}]}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} ≠ ${b}`)
const run=(data,events,options={})=>computeCity(data,options,null,null,events)
const crossing=(a,b,x)=>Math.min(a.lon,b.lon)<xy(x).lon&&Math.max(a.lon,b.lon)>xy(x).lon

test('위험권 진입 시각에 따라 양방향 도로·교차로 대기·기존 시설의 폐쇄를 각각 판정한다',()=>{
  const f=field({unsafe:(p,t)=>p.lon===xy(1000).lon&&t>=100})
  const net=cityRouter(line,presets,f)
  assert.equal(net.initialBlocked,0)
  assert.equal(net.blocked,1)
  net.search(line.cells[0],0)
  assert.equal(net.dist[1],Infinity)
  net.search(line.cells[0],0,'clear')
  near(net.dist[1],105)
  const noSignal=cityRouter(line,{...presets,delay:0},f)
  noSignal.search(line.cells[0],0)
  near(noSignal.dist[1],90)
  assert.equal(noSignal.blockedAccess(line.sites[0]),true)
  const early=net.withField(field({segment:(a,b)=>crossing(a,b,500)}))
  assert.equal(early.initialBlocked,1)
  early.search(point(1,1000),0)
  assert.equal(early.dist[0],Infinity)
  near(net.dist[1],105)
})

test('신호와 이동을 나누고 조기 통과는 허용하지만 혼잡 지연 중 위험권이 닿으면 차단한다',()=>{
  const segment=(a,b,start,end)=>crossing(a,b,500)&&(start+end)/2>=60
  const net=cityRouter(line,presets,field({segment}))
  net.search(line.cells[0],0)
  assert.deepEqual(net.path(1).times,[0,90,105])
  const slow=net.withField(field({segment,penalty:()=>1}))
  slow.search(line.cells[0],0)
  assert.equal(slow.dist[1],Infinity)
  assert.equal(slow.bottleneckLinks,1)
  assert.equal(slow.initialBlocked,0)
  assert.equal(slow.blocked,1)
})

test('시설로 연결되는 마지막 구간은 종료 시각까지 검사하고 출발 연결선은 실제 이동 시각에 검사한다',()=>{
  const data={...line,cells:[{...line.cells[0],...point(0,-100,10)}],
    sites:[{...line.sites[0],...point(1,1100,10)}]}
  const mask=(x,t)=>field({segment:(a,b,start,end)=>crossing(a,b,x)&&(start+end)/2>=t})
  const a=run(data,[event('현재',mask(-50,2))])
  assert.equal(a.before.served,0)
  assert.equal(a.disaster.isolated,40)
  assert.deepEqual(a.disaster.excludedIds,[])
  const b=run(data,[event('현재',mask(-50,100))])
  assert.equal(b.before.served,20)
  const c=run(data,[event('현재',mask(1050,590))])
  assert.equal(c.before.served,0)
  assert.deepEqual(c.disaster.excludedIds,['A'])
  assert.equal(c.plans[0].isolated,40)
  assert.equal(c.robust,null)
})

test('혼잡 가산율은 양쪽 접근부와 도로에 모두 적용하며 노출 수요와 경로 단절을 구분한다',()=>{
  const data={...line,cells:[{...line.cells[0],...point(0,-100,10)}],
    sites:[{...line.sites[0],...point(1,1100,10)}]}
  const r=run(data,[event('crowd',field({penalty:()=>1,exposed:(_,t)=>t>=1}))])
  assert.equal(r.disaster.initialExposed,0)
  assert.equal(r.disaster.exposed,40)
  assert.equal(r.disaster.isolated,0)
  assert.equal(r.before.served,20)
  assert.equal(r.blocked,0)
  assert.equal(r.bottleneckLinks,1)
  near(r.tracks[0].extra,108)
  assert.deepEqual(r.tracks[0].times,[0,18,198,213,231])
  assert.equal(r.tracks[0].detour,false)
  assert.equal(r.plans[0].areas[0].reasons.capacity,20)
})

test('위험 범위에 걸치지 않는 도로의 공간 교차 및 가산율 계산은 건너뛴다',()=>{
  const fail=()=>assert.fail('범위 밖의 간선 검사')
  const net=cityRouter(line,presets,field({bounds:[128,37,128.1,37.1],segment:fail,unsafe:fail,penalty:fail}))
  net.search(line.cells[0],0)
  near(net.dist[1],105)
})

test('수동 폐쇄와 재난별 부적합 시설은 동시에 제외하고 신규 후보는 모든 조건에 공통으로 제한한다',()=>{
  const data={...line,
    sites:[...line.sites,{...line.sites[0],id:'B'}],
    candidates:[{id:0,...xy(0),code:'가',land:{status:'review'}},{id:1,...xy(1000),code:'가',land:{status:'review'}}]}
  const a=event('a',field({excluded:p=>p.id==='A'}))
  const b=event('b',field({excluded:p=>p.id===1}))
  const r=run(data,[a,b,clear],{closedId:'B'})
  assert.deepEqual(r.disaster.excludedIds,['A','B'])
  assert.equal(r.disaster.excludedCandidates,1)
  assert.equal(r.disaster.isolated,40)
  for(const p of r.plans) {
    assert.deepEqual(p.ids,[0])
    assert.equal(p.isolated,0)
    assert.equal(p.gain,40)
  }
  assert.deepEqual(r.robust.rows.map(row=>row.before),[0,20,20])
  assert.deepEqual(r.robust.rows.map(row=>row.robust.gain),[40,20,20])
  assert.deepEqual(r.robust.rows.map(row=>row.title),[a.title,b.title,clear.title])
  assert.doesNotThrow(()=>structuredClone(r))
})

test('같은 시설의 다중 재난 성과를 독립적인 단일 조건별 재배정으로 검산한다',()=>{
  const graph={nodes:[0,0,1000,0,10000,0,11000,0],links:[0,1,10000,10000,0,2,3,10000,10000,0],controls:[],
    sites:[],cells:[{...point(0,0),people:80,older:20,code:'가'},{...point(2,10000),people:60,older:25,code:'나'}],
    areas:{가:{people:80,older:20},나:{people:60,older:25}},
    candidates:[{id:1,...xy(1000),code:'가',land:{status:'priority'}},
      {id:3,...xy(11000),code:'나',land:{status:'priority'}}]}
  const cases=[event('지연',field({penalty:(a,b)=>crossing(a,b,10500) ? .5 : 0})),
    event('단절',field({segment:(a,b)=>crossing(a,b,500)})),clear]
  const r=run(graph,cases,{count:1})
  assert.deepEqual(r.plans.find(p=>p.id==='nsga').ids,[1])
  assert.deepEqual(r.plans.find(p=>p.id==='robust').ids,[3])
  assert.equal(r.robust.nsga.minGain,0)
  assert.equal(r.robust.robust.minGain,60)
  for(const [i,row] of r.robust.rows.entries()) for(const method of ['nsga','robust']) {
    const ids=r.plans.find(p=>p.id===method).ids
    const candidates=graph.candidates.filter(p=>ids.includes(p.id))
    const one=run({...graph,candidates},[cases[i]],{count:1}).plans[0]
    for(const key of ['gain','saved','served','older']) near(row[method][key],one[key])
  }
})

test('재난 시나리오의 중복과 누락, 잘못된 가산율 및 기존 원형 시나리오와의 혼용을 거절한다',()=>{
  for(const cases of [[],[clear,clear],[event('a',{})],[event('a',field({penalty:()=>4}))],
    [event('a',field({bounds:[128,38,127,37]}))]]) assert.throws(()=>run(line,cases),/재난/)
  assert.throws(()=>run(line,[clear],{fire:{...xy(0),radius:20}}),/재난/)
})
