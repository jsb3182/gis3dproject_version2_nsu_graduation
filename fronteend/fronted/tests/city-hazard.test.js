import assert from 'node:assert/strict'
import test from 'node:test'
import {cityRouter,intersects} from '../src/atlas/cityRouter.js'
import {hazardRadius,validateHazard} from '../src/atlas/cityHazard.js'
import {computeCity} from '../src/atlas/cityEngine.js'

const xy=(x,y=0)=>({lon:127+x/1e6,lat:36+y/1e6})
const origin=(node=0,x=0)=>({...xy(x),node,people:500,access:0})
const hazard={...xy(1000,-350),radius:20,growth:15,delay:0,kind:'fire'}
const base={minutes:5,crowd:0,delay:15}
const line={nodes:[0,0,2000,0],links:[0,1,18000,18000,0],controls:[]}
const square={
  nodes:[...line.nodes,0,600,2000,600],
  links:[...line.links,0,2,6800,6800,0,2,3,18000,18000,0,3,1,6800,6800,0],
  controls:[],
}
const near=(value,target)=>assert.ok(Math.abs(value-target)<1e-6,`${value} ≠ ${target}`)

test('시간별 반경은 최초 반경을 유지하다 지정한 초부터 분당 거리만큼 커진다',()=>{
  const flood={...hazard,kind:'flood',delay:60,growth:7.5}
  for(const valid of [undefined,null,{...xy(0),radius:20},flood,
    {...hazard,radius:1000,growth:200,delay:1200}]) validateHazard(valid)
  assert.equal(hazardRadius(null,12),0)
  assert.equal(hazardRadius({...xy(0),radius:20},600),20)
  assert.equal(hazardRadius(flood,0),20)
  assert.equal(hazardRadius(flood,60),20)
  assert.equal(hazardRadius(flood,90),23.75)
  for(const patch of [{radius:0},{radius:1001},{growth:-1},{growth:201},{growth:NaN},
    {growth:'20'},{delay:-1},{delay:1201},{delay:1.1},{kind:'typhoon'},{lat:91},{lon:Infinity}])
    assert.throws(()=>validateHazard({...hazard,...patch}))
})

test('고정 반경과 마감 뒤 확산은 같은 차단과 우회를 재현한다',()=>{
  const fire={...xy(1000),radius:30}
  const route=zone=>{
    const r=cityRouter(square,{...base,fire:zone})
    assert.equal(r.initialBlocked,1)
    assert.equal(r.blocked,1)
    r.search(origin(),0)
    assert.deepEqual(r.path(1).nodes,[0,2,3,1])
    return r.path(1)
  }
  const old=route(fire)
  assert.deepEqual(old,route({...fire,growth:0,delay:0,kind:'fire'}))
  assert.deepEqual(old,route({...fire,growth:200,delay:300,kind:'flood'}))
})

test('출발과 도착 지점이 안전해도 이동 중 확산 원에 닿으면 우회하고 먼저 통과하면 직행한다',()=>{
  const delayed={...hazard,delay:70,kind:'flood'}
  assert.equal(intersects(xy(0),xy(2000),hazard,0,162),true)
  assert.equal(intersects(xy(0),xy(2000),delayed,0,162),false)
  for(const fire of [hazard,delayed]) {
    const r=cityRouter(square,{...base,fire})
    assert.equal(r.initialBlocked,0)
    assert.equal(r.blocked,1)
    assert.ok(!r.unsafeDestination(xy(0)) && !r.unsafeDestination(xy(2000)))
    r.search(origin(),0)
    assert.deepEqual(r.path(1).nodes,fire===hazard ? [0,2,3,1] : [0,1])
    near(r.dist[1],fire===hazard ? 284.4 : 162)
    r.search(origin(),0,'clear')
    near(r.dist[1],162)
  }
})

test('지연 시작 전 초기 원을 지나거나 이동 끝에 확산이 더 빠른 경우도 차단한다',()=>{
  const delayed={...xy(100),radius:20,growth:100,delay:90}
  assert.equal(intersects(xy(-500),xy(2000),delayed,0,160),true)
  assert.equal(intersects(xy(0),xy(100),{...hazard,growth:200},0,40),true)
  assert.equal(intersects(xy(0),xy(100),{...hazard,growth:200},0,10),false)
})

test('연령별 보행속도와 출발지 혼잡에 따라 같은 도로가 통과 도중 막힌다',()=>{
  const fire={...hazard,growth:12}
  const r=cityRouter(line,{...base,fire})
  r.search(origin(),0)
  near(r.dist[1],162)
  r.search(origin(),1)
  assert.equal(r.dist[1],Infinity)
  r.search(origin(),1,'clear')
  near(r.dist[1],180/.85)
  const slow=cityRouter(line,{...base,fire,crowd:100})
  slow.search(origin(),0)
  assert.equal(slow.dist[1],Infinity)
  slow.search(origin(),0,'clear')
  near(slow.dist[1],243)
})

test('출발 연결선은 실제 이동 중만, 대피소와 시설 진입로는 마감까지 검사한다',()=>{
  const start={...origin(1),access:180}
  const r=cityRouter(line,{...base,fire:hazard})
  assert.deepEqual(r.search(start,0),[])
  r.search(start,0,'clear')
  near(r.dist[1],162)
  const delayed=cityRouter(line,{...base,fire:{...hazard,delay:70}})
  delayed.search(start,0)
  near(delayed.dist[1],162)
  assert.equal(delayed.unsafeDestination(start),false)
  assert.equal(delayed.blockedAccess(start),true)
  assert.equal(delayed.unsafeDestination(xy(1000,300)),true)
  assert.equal(delayed.blockedAccess(origin(1,2000)),false)
})

test('도로를 무사히 건너도 신호 대기 중 반경에 들어가면 차단하고 대기 위치는 고정한다',()=>{
  const data={nodes:[0,0,1000,0],links:[0,1,10000,10000,0],controls:[[1,2]]}
  const fire={...hazard,...xy(1500)}
  const r=cityRouter(data,{...base,fire})
  r.search(origin(),0)
  assert.equal(r.dist[1],Infinity)
  r.search(origin(),0,'clear')
  near(r.dist[1],105)
  const safe=cityRouter(data,{...base,fire:{...fire,delay:30}})
  safe.search(origin(),0)
  const path=safe.path(1)
  assert.deepEqual(path.nodes,[0,1])
  assert.deepEqual(path.times,[0,90,105])
  assert.deepEqual(path.points[1],path.points[2])
})

test('병목은 겹치는 도로 거리만 가산하며 방향별 경계 시각과 대기 시간은 재생에도 반영한다',()=>{
  const bottleneck={...xy(350),radius:22.275,penalty:100}
  const r=cityRouter({...line,controls:[[1,2]]},{...base,bottleneck})
  assert.equal(r.bottleneckLinks,1)
  assert.equal(r.blocked,0)
  r.search(origin(),0)
  const path=r.path(1)
  assert.deepEqual(path.nodes,[0,1])
  assert.equal(path.points.length,5)
  path.times.forEach((t,i)=>near(t,[0,8.1,89.1,202.5,217.5][i]))
  r.search(origin(1,2000),0)
  r.path(0).times.forEach((t,i)=>near(t,[0,113.4,194.4,202.5][i]))
  r.search(origin(),0,'clear')
  assert.deepEqual(r.path(1).times,[0,177])
})

test('병목 지연으로 경로 선택이 바뀌며 clear는 혼잡·신호·경사를 남기고 병목만 꺼 준다',()=>{
  const bottleneck={...xy(1000),radius:50,penalty:300}
  const r=cityRouter(square,{...base,bottleneck})
  r.search(origin(),0)
  assert.deepEqual(r.path(1).nodes,[0,2,3,1])
  r.search(origin(),0,'clear')
  assert.deepEqual(r.path(1).nodes,[0,1])
  const data={...line,controls:[[0,1]],links:[0,1,18000,15000,1]}
  const slow=cityRouter(data,{...base,bottleneck,crowd:100})
  slow.search(origin(1,2000),0,'clear')
  near(slow.dist[0],150*1.25*1.5*.9+15/4)
})

test('같은 총 지연이라도 병목이 확산 위치 앞에 있을 때와 뒤에 있을 때의 통과 여부가 다르다',()=>{
  const fire={...hazard,growth:12}
  const bottleneck={...xy(350),radius:22.275,penalty:100}
  const r=cityRouter(line,{...base,fire,bottleneck})
  r.search(origin(),0)
  assert.equal(r.dist[1],Infinity)
  r.search(origin(1,2000),0)
  near(r.dist[0],202.5)
  r.search(origin(),0,'clear')
  near(r.dist[1],162)
})

test('설치 마감에 위험한 목적지는 제외하고 같은 목적지의 지연과 실제 우회를 구별한다',()=>{
  const data={
    ...square,areas:{a:{name:'가동',people:500,older:0}},cells:[{...origin(),code:'a',older:0}],
    sites:[{...xy(2000),node:1,access:0,capacity:500,name:'대피소',id:'test'}],candidates:[],
  }
  const close=computeCity(data,{...base,fire:{...hazard,growth:16}})
  assert.equal(close.before.served,0)
  assert.equal(close.plans[0].areas[0].reasons.hazard,500)
  const candidate={...xy(2000),id:1,code:'a',land:{status:'review'}}
  const proposal=computeCity({...data,sites:[],candidates:[candidate]},{...base,fire:{...hazard,growth:16}})
  assert.equal(proposal.eligible,0)
  const detour=computeCity(data,{...base,fire:hazard})
  assert.equal(detour.before.served,500)
  assert.equal(detour.tracks[0].detour,true)
  near(detour.tracks[0].extra,122.4)
  assert.equal(detour.initialBlocked,0)
  assert.equal(detour.blocked,1)
  const slow=computeCity(data,{...base,bottleneck:{...xy(1000),radius:45,penalty:50}})
  assert.equal(slow.tracks[0].detour,false)
  assert.ok(slow.tracks[0].extra>0)
  assert.equal(slow.bottleneckLinks,1)
})
