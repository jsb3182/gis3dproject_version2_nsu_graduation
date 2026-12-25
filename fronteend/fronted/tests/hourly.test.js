import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reactive, nextTick } from 'vue'
import { BASE, simulate } from '../src/atlas/simulation.js'
import { HEADER, parseHourlyCSV, hourlySummary, observedScenario, validateHour } from '../src/atlas/hourly.js'
import { hourlyOrigin, useHourly } from '../src/atlas/useHourly.js'

const x='가가10a10a', y='가가10a10b', z='가가10b10b'
const codes=new Set([x,y,z])
const date='2024-02-29'
const csv=rows=>[HEADER,...rows].join('\r\n')
const file=text=>new Blob([text],{type:'text/csv'})

test('UTF-8 BOM, 따옴표, 한 자리 시각과 0명을 읽고 빈 인구는 미관측으로 유지한다',()=>{
  const data=parseHourlyCSV('\uFEFF'+csv([z+',,,',x+','+date+',0,"0"',y+','+date+',00,',x+','+date+',23,9']),codes)
  assert.deepEqual(data,{[date+'T00']:{[x]:0},[date+'T23']:{[x]:9}})
})
test('중복, 날짜·시각, 음수·소수, 다른 격자, 빈 자료와 추가 필드를 거부한다',()=>{
  const first=x+','+date+',0,1'
  for (const rows of [
    [],[z+',,,1'],[z+','+date+',,'],[x+','+date+',00,'],[first,x+','+date+',00,2'],[x+',2023-02-29,0,1'],
    [x+','+date+',24,0'],['기타,'+date+',1,1'],[first+',1'],
    ...['-1','1.1','00000000','1E2','35명'].map(v=>[x+','+date+',01,'+v])
  ]) assert.throws(()=>parseHourlyCSV(csv(rows),codes))
  assert.throws(()=>parseHourlyCSV('name,date,hour,population\n'+first,codes))
})
test('공개 API의 시간과 코드, 시간대와 카운트도 재검증한다',()=>{
  const stamp=date+'T09'
  const row={stamp,timezone:'Asia/Seoul',counts:{[x]:0}}
  assert.equal(validateHour(row,stamp,codes)[x],0)
  for(const item of [{stamp:date+'T08'},{timezone:'UTC'},{counts:{}},{counts:{unknown:5}},{counts:{[x]:-1}}]) {
    assert.throws(()=>validateHour({...row,...item},stamp,codes))
  }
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
  const status={version:1,timezone:'Asia/Seoul',stamps:[]}
  return {a,data:{grid,roads,status}}
}
test('로컬 CSV를 읽고 구·리·시간을 바꿔도 입력 데이터는 전송하지 않는다',async()=>{
  const {a,data}=fixture(), requests=[]
  const h=useHourly(a,async name=>{requests.push(name);return data[name]})
  await h.load()
  assert.equal(h.status,'ready')
  assert.equal(h.points.length,3)
  assert.equal(h.connected,1)
  assert.ok(h.example.track)
  assert.equal(h.result,null)
  assert.equal(h.layer.meta.title,'500m 격자 수')
  await h.importCSV(file(csv([x+','+date+',09,7',y+','+date+',9,4',x+','+date+',14,16',z+','+date+',14,0'])))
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
  await assert.rejects(h.importCSV(file('invalid')))
  assert.equal(h.result.total,0)
  await h.clearCSV()
  assert.deepEqual(requests.sort(),['grid','roads','status'])
  assert.deepEqual(h.dates,[])
  assert.equal(h.result,null)
  assert.equal(h.cells.length,0)
  assert.equal(h.tracks.length,0)
  assert.equal(h.movements.length,0)
})

test('공개 집계는 날짜별로 가져오고 늦게 도착한 전날 응답은 버린다',async()=>{
  const {a,data}=fixture()
  data.status.stamps=[date+'T07','2024-03-01T14']
  let release
  const delayed=new Promise(resolve=>{release=resolve})
  const h=useHourly(a,async name=>{
    if (name==='hours/2024-02-29/07') return delayed
    if (name==='hours/2024-03-01/14') return {stamp:'2024-03-01T14',timezone:'Asia/Seoul',counts:{[x]:2}}
    return data[name]
  })
  await h.load()
  assert.equal(h.result.total,2)
  const old=h.selectDate(date)
  assert.equal(h.result,null)
  await h.selectDate('2024-03-01')
  release({stamp:date+'T07',timezone:'Asia/Seoul',counts:{[z]:49}})
  await old
  assert.equal(h.date,'2024-03-01')
  assert.equal(h.result.total,2)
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
