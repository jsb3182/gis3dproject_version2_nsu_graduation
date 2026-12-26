import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reactive, nextTick } from 'vue'
import { BASE, simulate } from '../src/atlas/simulation.js'
import { validateSnapshot, hourlySummary, observedScenario, validateHour } from '../src/atlas/hourly.js'
import { hourlyOrigin, localOrigin, useHourly } from '../src/atlas/useHourly.js'

const x='가가10a10a', y='가가10a10b', z='가가10b10b'
const codes=new Set([x,y,z])
const date='2024-02-29'
const snapshot=(hours={},unit='grid')=>({version:1,timezone:'Asia/Seoul',
  state:Object.keys(hours).length ? 'available' : 'unconfigured',unit,source:'기관 검증',stamps:Object.keys(hours).sort(),hours})
test('시각과 명세가 일치하는 자료만 지도에 전달한다',()=>{
  const catalog={codes}
  const valid=snapshot({[date+'T00']:{[x]:0}})
  assert.equal(validateSnapshot(valid,catalog),valid)
  for (const patch of [{state:'unavailable'},{unit:'city'},{stamps:[]},{source:''},{version:2}]) {
    assert.throws(()=>validateSnapshot({...valid,...patch},catalog))
  }
  for(const stamp of ['2025-02-29T12',date+' 03',date+'T24']) {
    assert.throws(()=>validateSnapshot(snapshot({[stamp]:{[x]:0}}),catalog))
  }
})
test('공개 API의 시간과 코드, 시간대와 카운트도 재검증한다',()=>{
  const stamp=date+'T09'
  const row={stamp,timezone:'Asia/Seoul',counts:{[x]:0}}
  assert.equal(validateHour(row,stamp,codes)[x],0)
  for(const item of [{stamp:date+'T08'},{timezone:'UTC'},{counts:{}},{counts:{unknown:5}},{counts:{[x]:-1}}]) {
    assert.throws(()=>validateHour({...row,...item},stamp,codes))
  }
  const host='https://shelter-atlas-jsb3182.web.app'
  assert.ok(hourlyOrigin(host))
  assert.ok(!localOrigin(host))
  for (const bad of [host+'/',host+'.test',host.replace('https','http'),'https://other.web.app']) assert.ok(!hourlyOrigin(bad))
  assert.ok(hourlyOrigin('http://127.0.0.1:5397'))
  assert.ok(!hourlyOrigin('http://127.0.0.1:5397.example.org'))
})

const site={id:'s',lon:127.123,lat:36.81,capacity:5,name:'검증용',region:'34011'}
const path=['s',300,[[127.12,36.81],[127.121,36.811],[site.lon,site.lat]]]
const points=[{lon:127.12,lat:36.81,code:x,paths:[path]},{lon:127.11,lat:36.81,code:y,paths:[]}]
test('경로와 정원은 실제 격자별 입력에만 적용되고 가상 후보, 주간 가중치, 직선 대체는 쓰지 않는다',()=>{
  for (const strategy of ['capacity','huff']) {
    const cfg={...BASE,demand:99999,candidates:true,closed:'s',week:12,strategy}
    const r=observedScenario(points,{[x]:7,[y]:4},[site],cfg)
    assert.deepEqual([r.total,r.assigned,r.road,r.unreachable,r.unassigned],[11,5,5,4,6])
    assert.equal(r.arrivals.at(-1),5)
    assert.equal(r.tracks.length,1)
    assert.equal(r.index,null)
    assert.equal(r.mobility,null)
    assert.deepEqual(r.additions,[])
    assert.equal(observedScenario(points,{[x]:7},[site],{...cfg,speed:2,minutes:5}).assigned,0)
  }
  assert.equal(observedScenario(points,{[z]:1},[site],BASE),null)
  assert.equal(observedScenario(points,{[x]:0},[site],BASE).total,0)
  for(const observations of [null,[0],[-1,1],Array(2),[1.5,1]]) {
    assert.throws(()=>simulate({cells:points,roads:[[path],[]]},[site],{observations}))
  }
  assert.throws(()=>simulate({cells:points},[site],{observations:[1,1]}))
  assert.throws(()=>simulate({cells:points,roads:[[['s',1,[]]],[]]},[site],{observations:[1,1]}))
})

function fixture() {
  const a=reactive({shelters:[site],config:{...BASE},minute:0,phase:5,showMovements:true})
  const row=(code,name,cells=[0,1],sites=['s'])=>({code,name,cells,sites,area:1})
  const grid={version:1,size:500,crs:'EPSG:5179',codes:{34011:[x,y],34012:[z]},regions:{
    34011:{grid:points.map(p=>[p.lon,p.lat]),facilities:{s:[site.lon,site.lat]},excluded:0,rows:[
      row('44131','동남구'),row('44131123','예시읍'),row('4413112301','예시읍 가리',[0]),
      row('4413112302','예시읍 나리',[1],[])]},
    34012:{grid:[[127,36.8]],facilities:{},excluded:0,rows:[
      row('44133','서북구',[0],[]),row('44133123','예시동',[0],[])]}
  }}
  const roads={version:1,access:250,regions:{34011:points.map(p=>[p.lon,p.lat,p.paths]),34012:[[127,36.8,[]]]}}
  return {a,data:{grid,roads,latest:snapshot()}}
}
test('API 집계가 생기면 최신 시간으로 이동하고 관측 격자만 배정한다',async()=>{
  const {a,data}=fixture(), requests=[]
  const h=useHourly(a,async name=>{requests.push(name);return data[name]})
  await h.load()
  assert.equal(h.status,'ready')
  assert.equal(h.points.length,3)
  assert.equal(h.connected,1)
  assert.ok(h.example.track)
  assert.equal(h.result,null)
  assert.equal(h.layer.meta.title,'10분 내 도로 연결률')
  assert.equal(h.access.sum.single,1)
  h.preview=true
  assert.ok(h.running)
  h.progress=100
  assert.deepEqual(h.movements,[{lon:site.lon,lat:site.lat}])
  h.speed=3
  await nextTick()
  assert.ok(!h.preview && !h.running)
  assert.equal(h.movements.length,0)
  data.latest=snapshot({[date+'T09']:{[x]:7,[y]:4},[date+'T14']:{[x]:16,[z]:0}})
  await h.refresh()
  assert.equal(h.hour,'14')
  h.hour='09'
  assert.equal(h.hour,'09')
  assert.equal(h.layer.peak,16)
  assert.equal(h.layer.hot.reduce((n,p)=>n+p.heatWeight,0),11)
  assert.equal(h.result.cells.length,2)
  assert.equal(h.movements.length,1)
  assert.equal(h.tracks.length,1)
  assert.ok(h.movements[0].progress>0 && h.movements[0].progress<1)
  assert.equal(h.observedPoints.length,3)
  assert.equal(h.series[0].total,null)
  const summary=hourlySummary(h.frame,h.day,date)
  assert.match(summary,/09,44133123,서북구,예시동,1,0,\r\n/)
  assert.match(summary,/14,44133123,서북구,예시동,1,1,0/)
  h.selected='4413112302'
  assert.equal(h.result.unreachable,4)
  h.hour='14'
  assert.equal(h.result,null)
  h.gu='34012'
  await nextTick()
  assert.equal(h.selected,'')
  assert.equal(h.result.total,0)
  assert.equal(h.series[14].n,1)
  assert.equal(h.layer.hot.length,0)
  data.latest=snapshot()
  await h.refresh()
  assert.deepEqual(requests,['grid','roads','latest','latest','latest'])
  assert.deepEqual(h.dates,[])
  assert.equal(h.result,null)
  assert.equal(h.cells.length,0)
  assert.equal(h.tracks.length,0)
  assert.equal(h.movements.length,0)
})

test('새 시각을 따라가되 직접 선택한 과거 시각은 유지하고 조회 실패 시 재생을 중지한다',async()=>{
  const {a,data}=fixture()
  data.latest=snapshot({[date+'T08']:{[x]:1},[date+'T09']:{[x]:2}})
  const h=useHourly(a,async name=>data[name])
  await h.load()
  assert.equal(h.hour,'09')
  const first=h.result
  await h.refresh()
  assert.equal(first,h.result)
  data.latest=snapshot({...data.latest.hours,'2024-03-01T10':{[x]:7}})
  await h.refresh()
  assert.equal(h.hour,'10')
  h.selectDate(date)
  h.hour='08'
  data.latest=snapshot({...data.latest.hours,'2024-03-01T11':{[x]:4}})
  await h.refresh()
  assert.equal(h.date,date)
  assert.equal(h.result.total,1)
  data.latest=undefined
  await h.refresh()
  assert.equal(h.state,'unavailable')
  assert.equal(h.result,null)
  assert.equal(h.tracks.length,0)
})

test('리별 합계만 있으면 구역 색상과 통계만 제공하고 임의로 격자를 배분하지 않는다',async()=>{
  const {a,data}=fixture()
  data.latest=snapshot({[date+'T01']:{4413112301:8,44133123:0}},'area')
  const h=useHourly(a,async name=>data[name])
  await h.load()
  assert.equal(h.areaOnly,true)
  assert.equal(h.series[1].total,8)
  assert.equal(h.series[1].n,2)
  assert.equal(h.result,null)
  assert.equal(h.layer.metric,'area')
  assert.equal(h.layer.areas.find(r=>r.code==='4413112302').value,null)
  assert.equal(h.layer.areas.find(r=>r.code==='44133123').value,0)
  assert.equal(h.tracks.length,0)
  assert.match(hourlySummary(h.frame,h.day,h.date,true),/예시동,0/)
  h.selected='4413112302'
  assert.equal(h.series[1].total,null)
})

test('경로 좌표나 격자 코드가 잘못되면 임의로 연결하지 않는다',async()=>{
  for (const change of [
    d=>{d.roads.regions[34011][0][0]+=1},d=>{d.grid.codes[34012][0]=x},
    d=>{d.roads.regions[34011][0][2]=[['s',10,[]]]}
  ]) {
    const {a,data}=fixture()
    change(data)
    const h=useHourly(a,async name=>data[name])
    await h.load()
    assert.equal(h.status,'error')
    assert.equal(h.result,null)
  }
})

test('원본 격자 수는 선택 범위에 맞추고 인구가 없으면 인원 배정은 비운다',async()=>{
  const {a,data}=fixture()
  const subgrid={size:100,perCell:25,count:75}
  data.latest={...snapshot(),subgrid,sourceSize:null,unit:null,incomplete:0}
  const h=useHourly(a,async name=>data[name])
  await h.load()
  assert.equal(h.subcellCount,75)
  assert.equal(h.result,null)
  assert.equal(h.fineSource,false)
  h.gu='34011'
  assert.equal(h.subcellCount,50)
  h.selected='4413112301'
  assert.equal(h.subcellCount,25)
  data.latest={...snapshot({[date+'T09']:{[x]:7}}),sourceSize:100,subgrid,incomplete:2}
  await h.refresh()
  assert.equal(h.fineSource,true)
  assert.equal(h.incomplete,2)
  assert.equal(h.result.total,7)
  data.latest.subgrid={...subgrid,count:74}
  await h.refresh()
  assert.equal(h.state,'unavailable')
  assert.equal(h.subcellCount,null)
  assert.equal(h.result,null)
})
