import test from 'node:test'
import assert from 'node:assert/strict'
import {cityRouter,crowding,intersects} from '../src/atlas/cityRouter.js'
import {computeCity,presets} from '../src/atlas/cityEngine.js'
import {findPlan,addedWalkSeconds,representativePlans} from '../src/atlas/cityPlans.js'
import {cityFrame,tripsFor} from '../src/atlas/cityPlayback.js'
import {cityCSV,cityReportHTML} from '../src/atlas/cityReport.js'

// 좌표 단위는 백만분의 일 도, 링크의 순방향·역방향 비용 단위는 cm.
const xy=(x,y=0)=>({lon:127+x/1e6,lat:36+y/1e6})
const cell=(node,x,people,older,code='동')=>({node,...xy(x),people,older,code,access:0})
const site=(node,x,capacity,id)=>({node,...xy(x),capacity,id,name:'시설'+id,access:0})
const near=(value,expected)=>assert.ok(Math.abs(value-expected)<1e-6,`${value} ≠ ${expected}`)
const square={
  nodes:[0,0,2000,0,0,1000,2000,1000],
  links:[0,1,18000,18000,0, 0,2,11200,11200,0, 2,3,18000,18000,0, 1,3,11200,11200,0],
  controls:[],
}

test('화재 반경이 도로 중간만 지날 때도 양방향을 막고 우회 경로의 좌표와 도착 시각을 다시 계산한다',()=>{
  const fire={...xy(1000),radius:30}
  assert.ok(intersects(xy(0),xy(2000),fire))
  assert.ok(!intersects(xy(0),xy(0),fire))
  assert.ok(intersects(xy(1000),xy(1000),fire))
  const start=cell(0,0,5,0), router=cityRouter(square,{...presets,fire})
  assert.equal(router.blocked,1)
  router.search(start,0,'clear')
  near(router.dist[1],180*.9)
  router.search(start,0)
  const route=router.path(1)
  assert.deepEqual(route.points,[[127,36],[127,36.001],[127.002,36.001],[127.002,36]])
  route.times.forEach((t,i)=>near(t,[0,112,292,404][i]*.9))
  router.search(cell(1,2000,2,1),1)
  near(router.dist[0],404/.85)
  assert.deepEqual(router.path(0).points,route.points.slice().reverse())
  // 출발점과 도로 사이의 연결선이 차단되어도 이전 탐색의 도착점을 재사용하지 않는다.
  assert.deepEqual(router.search({...start,...xy(1000),access:90},0),[])
  assert.throws(()=>router.path(1),/도달/)
})

test('진입 비용과 경사 방향, 계단, 신호·횡단 대기, 혼잡을 연령별로 계산하고 평지 비교에서 제거한다',()=>{
  const data={nodes:[0,0,1000,0,2000,0],controls:[[1,1],[2,2]],links:[0,1,10000,14000,0,1,2,10000,18000,1]}
  const router=cityRouter(data,{...presets,delay:20,crowd:50,minutes:20})
  const start={...cell(0,-100,500,100),access:10}
  assert.equal(crowding({...start,people:1500},{crowd:50}),1.5)
  for(const [age,speed] of [[0,4/3.6],[1,.85]]) {
    router.search(start,age)
    near(router.dist[1],(10+100)*1.25/speed+5)
    near(router.dist[2],(10+100+100*1.25)*1.25/speed+5+20)
    router.search(start,age,'flat')
    near(router.dist[2],.0021*89100*.9)
  }
  router.search(cell(2,2000,0,0),0)
  near(router.dist[0],(180*1.25+140)*.9+5)
})

const fixture=()=>({
  nodes:[0,0,1000,0,2000,0,3000,0, 10000,0,15000,0, 20000,0,21000,0],
  links:[0,1,10000,10000,0,1,2,10000,10000,0,2,3,10000,10000,0,4,5,45000,45000,0,6,7,9000,9000,0],
  controls:[],candidates:[],
  areas:{동:{people:12,older:5,name:'가동'},리:{people:19,older:6,name:'나리'},결측:{people:null,older:null}},
  cells:[cell(0,0,12,5),cell(4,10000,9,2,'리'),cell(-1,18000,4,2,'리'),cell(6,20000,6,2,'리')],
  sites:[site(3,3000,4,'A'),site(5,15000,50,'B'),site(7,21000,10,'C')],
})

function invariant(r) {
  for(const plan of r.plans) {
    assert.equal(r.before.served+plan.gain,plan.served)
    assert.equal(plan.areas.reduce((n,a)=>n+a.served,0),plan.served)
    assert.equal(plan.areas.reduce((n,a)=>n+a.servedOlder,0),plan.older)
    assert.equal(plan.pins.reduce((n,p)=>n+p.assigned,0),plan.gain)
    for(const a of plan.areas) {
      assert.ok(a.servedOlder<=a.served && a.servedOlder<=(a.older??0))
      assert.equal(a.served+Object.values(a.reasons).reduce((s,n)=>s+n,0),a.people??0)
    }
    for(const trip of [...r.beforeTrips,...plan.flows]) {
      const route=r.tracks[trip.path]
      assert.equal(route.site,trip.site)
      assert.equal(route.coords.length,route.times.length)
      assert.equal(route.times.at(-1),trip.time)
      assert.ok(route.times.every((t,i)=>i===0 || t>=route.times[i-1]))
      assert.ok(trip.time<=r.settings.minutes*60)
    }
  }
}

test('폐쇄한 시설과 시간 초과, 고령 보행 지연, 정원 부족, 미연결의 다섯 원인을 구역별로 한 번만 집계한다',()=>{
  const data=fixture()
  const r=computeCity(data,{minutes:5,closedId:'C'})
  assert.equal(r.before.served,4)
  assert.equal(r.before.older,0)
  assert.equal(r.eligible,0)
  const row=code=>r.plans[0].areas.find(a=>a.code===code)
  assert.deepEqual(row('동').reasons,{network:0,time:0,capacity:3,slow:5,hazard:0})
  assert.deepEqual(row('리').reasons,{network:4,time:9,capacity:0,slow:0,hazard:6})
  assert.equal(row('결측').people,null)
  invariant(r)
  const open=computeCity(data,{minutes:5})
  assert.equal(open.before.served,10)
  assert.equal(open.before.older,2)
  invariant(open)
})

test('가까운 대피소 정원을 채우고 남은 인원을 다음 시설에 배정한 뒤 폐쇄 시 같은 이름의 다른 시설을 유지한다',()=>{
  const data=fixture()
  data.sites.push({...site(2,2000,5,'D'),name:'시설A'})
  const r=computeCity(data,{minutes:10})
  assert.equal(r.before.areas['동'],9)
  assert.equal(r.beforeTrips.find(t=>t.site===-4).n,5)
  assert.equal(r.beforeTrips.filter(t=>t.site===-1).reduce((n,t)=>n+t.n,0),4)
  invariant(r)
  const closed=computeCity(data,{closedId:'A',closed:'시설A'})
  assert.equal(closed.before.areas['동'],5)
  assert.ok(!closed.beforeTrips.some(t=>t.site===-1))
  invariant(closed)
})

test('수동 후보와 자동 대안은 같은 정원과 토지 조건을 쓰고 후보 반경 밖·화재 차단 후보를 배제한다',()=>{
  const data=fixture()
  data.candidates=[
    {id:1,...xy(1000),code:'동',land:{status:'review'}},
    {id:2,...xy(2000),code:'동',land:{status:'exclude'}},
    {id:4,...xy(10000),code:'리',land:{status:'priority'}},
  ]
  const options={count:1,capacity:3,minutes:5,manual:xy(2000)}
  const result=computeCity(data,options)
  const manual=result.plans.find(p=>p.id==='manual')
  assert.deepEqual(manual.ids,[1])
  assert.equal(manual.gain,3)
  assert.equal(manual.pins[0].assigned,3)
  invariant(result)
  const unfiltered=computeCity(data,{...options,land:'all'})
  assert.deepEqual(unfiltered.plans.find(p=>p.id==='manual').ids,[2])
  invariant(unfiltered)
  const restricted=computeCity(data,{...options,manual:null,land:'priority'})
  assert.ok(restricted.plans.every(p=>p.ids.length===1 && p.ids[0]===4))
  invariant(restricted)
  assert.throws(()=>computeCity(data,{...options,manual:xy(30000)}),/400m/)
  assert.throws(()=>computeCity(data,{...options,fire:{...xy(1000),radius:25}}),/400m/)
})

test('기본안과 고령층 대안을 구분하고 지도 재생과 보고서에도 선택한 배정·좌표·시드를 사용한다',()=>{
  const data={...fixture(),sites:[],cells:[cell(0,0,12,1),cell(4,10000,9,6,'리')]}
  data.areas.동.older=1
  data.areas.리.people=9
  data.candidates=[{id:1,...xy(1000),code:'동',land:{status:'review'}},
    {id:4,...xy(10000),code:'리',land:{status:'priority'}}]
  const r=computeCity(data,{count:1,seed:0})
  assert.equal(r.plans.length,6)
  const [base,other]=representativePlans(r)
  assert.deepEqual(base.ids,[1])
  assert.deepEqual(other.ids,[4])
  assert.equal(findPlan(r,'pareto-1'),other)
  assert.equal(other.older,6)
  assert.equal(other.areas.find(a=>a.code==='리').served,9)
  near(addedWalkSeconds(base,10),base.flows.reduce((s,t)=>s+t.n*t.time,0)/base.gain)
  assert.equal(addedWalkSeconds({gain:0,saved:0},10),null)
  for(const p of [base,other]) {
    assert.equal(cityFrame(tripsFor(r,p,'',true),600,true).total,p.older)
    assert.equal(cityFrame(tripsFor(r,p,'',false),600,true).total,p.served)
    for(const flow of p.flows) assert.equal(r.tracks[flow.path].site,p.ids[0])
  }
  const report=cityReportHTML(r,other.id)
  assert.match(report,/선택 · NSGA-II 대안 1/)
  assert.match(report,/127\.010000/)
  assert.match(report,/난수 시드<\/dt><dd>0/)
  assert.match(cityCSV(r,other.id),/"NSGA-II 대안 1".*"0","4"/)
  assert.throws(()=>cityCSV(r,'pareto-7'),/선택/)
})

test('빈 후보는 대안을 만들지 않으며 잘못된 난수 시드를 32비트로 임의 변환하지 않는다',()=>{
  const r=computeCity(fixture(),{seed:4294967295})
  assert.deepEqual(representativePlans(r),[])
  assert.equal(findPlan(r,'nsga'),r.plans[0])
  for(const seed of [-1,1.2,4294967296,'']) assert.throws(()=>computeCity(fixture(),{seed}),/시드/)
})
