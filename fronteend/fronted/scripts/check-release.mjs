// 외부 공개 상태를 확인한다. 계정, CLI 세션, dist나 전처리 원본이 필요 없다.
import assert from 'node:assert/strict'
import {cityBase,decodeCity} from '../src/atlas/cityData.js'
import {intersects} from '../src/atlas/cityRouter.js'
import {computeCity,presets} from '../src/atlas/cityEngine.js'
import {disasterBase,decodeDisaster,risks} from '../src/atlas/disasterData.js'
import {exampleEvent,studyDisaster} from '../src/atlas/disasterStudy.js'
import {makeDisasters} from '../src/atlas/disasterModel.js'
import {activityBase,activityScenarios,validateActivity} from '../src/atlas/cityActivity.js'
import {cityFrame,tripsFor} from '../src/atlas/cityPlayback.js'
import {readFileSync} from 'node:fs'
import {HOST, PROJECT} from '../src/atlas/endpoints.js'
import {indexShelters} from '../src/atlas/locations.js'
import {attachRoads} from '../src/atlas/roads.js'
import {BASE, movementFrame, simulate} from '../src/atlas/simulation.js'
import {validateDistricts} from '../src/atlas/districts.js'
import {prepareHourly, validateSnapshot} from '../src/atlas/hourly.js'
import {accessRoute, accessSeries} from '../src/atlas/roadAccess.js'
import {prepareSiting, compareSiting, comparisonRoutes, comparisonFrame} from '../src/atlas/siting.js'
import {prepareResidents,residentMap} from '../src/atlas/residents.js'
import {studyRoot,prepareAccess,accessMarkers} from '../src/atlas/homes.js'
import {HOURLY_API} from '../src/atlas/useHourly.js'
import {releaseUrl} from './map-storage.mjs'
import {probe} from './probe.mjs'
import {checkMap} from './probe-map.mjs'
import {checkHostingIP} from './check-hosting-ip.mjs'

const url = releaseUrl(JSON.parse(readFileSync(new URL('../firebase.json',import.meta.url))).hosting)
async function read(address, format) {
  const own = new URL(address).origin === HOST
  const res = await probe(address,own ? {} : {headers:{Origin:HOST}})
  assert.equal(res.status,200,address)
  if (!own) assert.ok([HOST,'*'].includes(res.headers.get('access-control-allow-origin')),address+' CORS')
  assert.match(res.headers.get('content-type') || '',format)
  return res
}

const html = await (await read(HOST+'/',/text\/html/)).text()
const script = html.match(/<script[^>]+src="(\/assets\/index-[\w-]+\.js)"/)?.[1]
assert.ok(script,'지도 번들을 찾지 못했습니다.')
await checkHostingIP({indexPath:script,dist:process.argv.includes('--dist')})
const js = await (await read(HOST+script,/javascript/)).text()
assert.ok(js.includes(url),'지도 번들의 공간 자료 버전 불일치')
await (await read(HOST+'/cesium/index.js',/javascript/)).body.cancel()

const tile = 'network/3/6/3.png'
for (const file of ['shelters.json','WMTSCapabilities.xml',tile]) {
  const old = await fetch(HOST+'/data/'+file,{redirect:'manual',signal:AbortSignal.timeout(15000)})
  assert.equal(old.status,302,file)
  assert.equal(old.headers.get('location'),url+file)
  await old.body?.cancel()
}
const wmts = await (await read(url+'WMTSCapabilities.xml',/application\/xml|text\/plain/)).text()
assert.ok(wmts.includes(url+'network/{TileMatrix}/{TileCol}/{TileRow}.png'))
const image = Buffer.from(await (await read(url+tile,/image\/png/)).arrayBuffer())
assert.equal(image.readUInt32BE(16),256)
assert.equal(image.readUInt32BE(20),256)
console.log('웹 지도, Cesium, 기존 주소 연결, WMTS 확인', HOST, script)

await checkMap({ATLAS_HOSTING_ORIGIN:HOST,VITE_ATLAS_SUPABASE_URL:PROJECT,VITE_ATLAS_VWORLD:'true'})

const data = async address => (await read(address,/application\/json/)).json()
const [records,sim,links,boundaries] = await Promise.all(
  ['shelters','simulation','road-routes','cheonan'].map(name=>data(url+name+'.json')))
const sites = indexShelters(records)
const regions = attachRoads(sim.regions,links)
validateDistricts(boundaries,regions,sites)
console.log('전국 대피소',sites.length,'곳')
for (const [code,region] of Object.entries(regions)) {
  const local = sites.filter(s=>s.region===code)
  const result = simulate(region,local,BASE)
  assert.ok(result.tracks.length && result.assigned > 0,code)
  assert.equal(result.arrivals.at(-1),result.assigned)
  for (let minute=0;minute<=BASE.minutes;minute++) {
    const moving = movementFrame(result,local,minute)
    const travelling = moving.reduce((total,item)=>total+item.people,0)
    assert.equal(travelling+result.arrivals[minute]+result.unassigned,result.total,code)
    assert.ok(moving.every(p=>Number.isFinite(p.lon) && Number.isFinite(p.lat)))
  }
  console.log(region.name,'도로 모의실험',result.tracks.length,'개 경로, 배정',result.assigned,'명')
}

const [grid,roads,snapshot,siting,residents,relief] = await Promise.all(
  ['grid','roads','latest','siting','residents','relief'].map(path=>data(HOURLY_API+'/'+path+'?forceFunctionRegion=ap-northeast-2')))
const catalog = prepareHourly(grid,roads,sites)
validateSnapshot(snapshot,catalog)
const comparisons = accessSeries(catalog.rows,4)
assert.deepEqual(comparisons.map(r=>r.sum.within),[39,119,205,265])
const study = comparisons[1]
assert.equal(study.sum.n,catalog.codes.size)
assert.equal(study.sum.single,62)
assert.equal(study.sum.multiple,57)
assert.equal(study.areas.filter(r=>r.rate===null).length,2)
assert.ok(accessRoute(study,catalog.byId).track.road.length>=2)
console.log('천안 연구 · 시속 4km · 5/10/15/20분 연결 격자',comparisons.map(r=>r.sum.within).join('/'))
assert.notEqual(snapshot.state,'unavailable')
assert.equal(snapshot.subgrid?.count,catalog.codes.size*25)
assert.ok(!Object.hasOwn(grid,'subcells'))
console.log('100m 원본과 대조한 하위 격자',snapshot.subgrid.count,'개, 관측 시각',snapshot.stamps.length,'개')
assert.equal(catalog.codes.size,snapshot.coverage.reduce((sum,r)=>sum+r.grids,0))
console.log('유동인구',catalog.rows.length,'개 구역,',catalog.codes.size,'개 격자, 공급 상태',snapshot.state)

const plan = prepareSiting(catalog.rows,siting,sites)
assert.equal(plan.areas.length,148)
assert.equal(plan.areas.filter(r=>r.local!=null).length,122)
for (const [mode,expected,restored] of [['selected',41,9],['spread',40,10]]) {
  const r = compareSiting(plan,mode)
  assert.deepEqual([r.n,r.before,r.after,r.zero,r.restored],[2218,27,expected,131,restored])
  const paths = comparisonRoutes(plan,r)
  const end = comparisonFrame(paths,600,true)
  assert.deepEqual([end.previous,end.current],[27,expected])
  assert.equal(r.pins.reduce((n,p)=>n+p.gain,0),r.gain)
  console.log('천안시 법정리 입지 검증',mode,r.before,'→',end.current,'개 · 신규 연결 리',restored)
}

const residentStudy=prepareResidents(catalog.rows,residents,sites)
assert.equal(residentStudy.cells.size,2218)
for (const [name,expected] of Object.entries({people:33666,older:32273,equity:26291,balanced:31980})) {
  const result=residentStudy.plans[name]
  assert.deepEqual([result.covered,result.n,result.before,result.after],[147,121335,22771,expected])
  const end=comparisonFrame(comparisonRoutes(result,result),600,true)
  assert.deepEqual([end.previous,end.current],[result.before,result.after])
  for (const after of [false,true]) {
    const {hot}=residentMap(residentStudy,result,after,true)
    assert.equal(hot.reduce((sum,p)=>sum+Math.round(p.heatWeight**2),0),result.n-(after?expected:result.before))
  }
  console.log('천안시 상주인구 배정 검증',name,end.previous,'→',end.current,'명')
}

const terrain=prepareResidents(catalog.rows,relief,sites)
assert.equal(terrain.timed,true)
assert.equal(terrain.cells.size,2218)
const {events,entries,structural,housing}=terrain.history
assert.deepEqual([events,entries,structural,housing],[1825,83289,1341,477])
const totals={people:[32192,5337],older:[29099,6359],equity:[24653,4678],fire:[27466,5848],balanced:[31177,5786]}
for (const [name,[n,seniors]] of Object.entries(totals)) {
  const r=terrain.plans[name], paths=comparisonRoutes(r,r)
  assert.deepEqual([r.n,r.oldTotal,r.before,r.after,r.oldBefore,r.oldBefore+r.older],[121335,34740,21332,n,3789,seniors])
  for (const [routes,start,end] of [[paths,21332,n],[paths.filter(row=>row.senior),3789,seniors]]) {
    let last=0
    for (let seconds=0;seconds<=600;seconds+=5) {
      const frame=comparisonFrame(routes,seconds,true)
      assert.ok(frame.current>=last && frame.current<=end && frame.previous<=frame.current)
      assert.ok(frame.movements.every(p=>Number.isFinite(p.lon) && Number.isFinite(p.lat)))
      last=frame.current
    }
    assert.equal(last,end)
    assert.equal(comparisonFrame(routes,600,false).previous,start)
  }
  for (const after of [false,true]) {
    const {hot}=residentMap(terrain,r,after,true)
    assert.equal(hot.reduce((sum,p)=>sum+Math.round(p.heatWeight**2),0),r.n-(after?n:r.before))
  }
  console.log('경사 보정',name,'전체',r.before,'→',n,'명 · 65세 이상',r.oldBefore,'→',seniors,'명')
}

const [summary,buildings]=await Promise.all(['summary','access'].map(path=>data(studyRoot+path+'.json')))
assert.equal(summary.version,4)
assert.ok(!('origins' in summary) && !('vertices' in summary) && !('nearest' in summary))
const publicStudy=prepareResidents(catalog.rows,summary,sites)
const accessPoints=prepareAccess(publicStudy,buildings)
assert.equal(accessPoints.length,16183)
assert.ok(accessPoints.every(h=>!('people' in h) && !('older' in h)))
assert.ok(accessMarkers(accessPoints,'people',true).some(h=>h.status==='added'))
const expected={people:[41123,7687],older:[40759,7971],equity:[38024,6868],balanced:[40743,7955],fire:[39046,7698]}
for(const [mode,[total,senior]] of Object.entries(expected)) {
  const result=publicStudy.plans[mode], paths=comparisonRoutes(result,result)
  assert.deepEqual([result.n,result.oldTotal,result.before,result.after],[121335,34740,32998,total])
  for(const [group,start,end] of [[paths,32998,total],[paths.filter(p=>p.senior),5729,senior]]) {
    const frame=comparisonFrame(group,600,true)
    assert.deepEqual([frame.previous,frame.current],[start,end])
    assert.ok(frame.movements.length>0 && frame.movements.every(p=>Number.isFinite(p.lon) && Number.isFinite(p.lat)))
  }
  for(const pin of result.pins) assert.ok(comparisonRoutes(result,result,pin.id).some(r=>!r.hidden))
  console.log('건물 기반',mode,result.before,'→',total,'명 · 65세 이상',senior,'명')
}

const worker=js.match(/\/assets\/cityWorker-[\w-]+\.js/)?.[0]
assert.ok(worker,'천안시 보행망 워커 누락')
// 새 자료만 존재하는 이전 화면을 성공으로 오인하지 않도록 공개 워커도 확인한다.
const workerBody=await (await read(HOST+worker,/javascript/)).text()
assert.ok(workerBody.includes('terrain.json') && workerBody.includes('compound'))
const city=await decodeCity(await data(cityBase+'city.json'))
assert.ok(catalog.rows.every(r=>city.areas[r.code]?.name===r.name))
const activity=validateActivity(city,await data(activityBase+'activity.json'))
const scenarios=activityScenarios(city,activity)
const {robust}=computeCity(city,{},null,scenarios)
assert.equal(robust.rows.length,5)
assert.equal(robust.rows.find(r=>r.id==='work').nsga.served,300034)
assert.ok(robust.robust.maxWorstRate<robust.nsga.maxWorstRate)
assert.equal(activity.forecast.series.length,4)
console.log('관외 이동량 검증',activity.forecast.validation.weeks,'주 · 5개 수요 교차 확인',robust.robust.minServed,'명')
const disasterGrid=decodeDisaster(await data(disasterBase+'terrain.json'))
assert.equal(disasterGrid.buildings.reduce((a,n)=>a+n,0),146278)
for(const kind of Object.keys(risks)) {
  const event={...exampleEvent,kind,secondary:'',compare:false}
  const {events,overlay}=makeDisasters(disasterGrid,city,event,600)
  assert.equal(overlay.layers[0].kind,kind)
  assert.ok(events[0].field.exposed(event,0))
}
for(const event of [exampleEvent,{...exampleEvent,secondary:'',outdoor:true}]) {
  const run=studyDisaster(disasterGrid,city,{...presets,event})
  const [before,total,linked]=event.outdoor?[241005,252666,68]:[269145,280806,128]
  assert.deepEqual([run.before.served,run.disaster.linked,run.robust.rows.length],[before,linked,4])
  const plan=run.plans.find(p=>p.id==='robust')
  const frame=cityFrame(tripsFor(run,plan,'',false),600,true)
  assert.equal(plan.served,total)
  assert.equal(frame.total,total)
  assert.equal(run.robust.rows[0].robust.served,total)
  assert.ok(run.blocked>run.initialBlocked)
  console.log(run.disaster.title,event.outdoor?'옥외 도달성 상한':'강건 배치',before,'→',total,'명')
}
const standard=computeCity(city)
const incident=computeCity(city,{fire:{...standard.plans[0].pins[0],radius:250}})
assert.ok(incident.blocked>0)
const ll=([lon,lat])=>({lon,lat})
for(const {coords,times} of incident.tracks) {
  for(let i=1;i<coords.length;i++) {
    assert.ok(times[i]>=times[i-1])
    assert.ok(!intersects(ll(coords[i-1]),ll(coords[i]),incident.settings.fire),'재난 반경을 통과하는 배정 경로')
  }
}
assert.deepEqual([standard.before.served,standard.plans[0].served],[297414,309075])
assert.ok(standard.alternatives.length>0)
for(const model of [standard,incident]) {
  assert.equal(model.plans.length,6)
  const options=model.plans[0].frontier.options
  assert.deepEqual(options.map(o=>o.ids),[model.plans[0],...model.alternatives].map(p=>p.ids))
  for(const plan of [...model.plans,...model.alternatives]) {
    for(const row of plan.areas) {
      const unassigned=Object.values(row.reasons).reduce((a,b)=>a+b,0)
      assert.equal(row.served+unassigned,row.people??0)
    }
    for(const seniors of [false,true]) {
      const trips=tripsFor(model,plan,'',seniors)
      const frame=cityFrame(trips,600,true)
      assert.deepEqual([frame.before,frame.total],seniors ? [model.before.older,plan.older] : [model.before.served,plan.served])
    }
  }
  console.log('시 전체 179구역 · 6개 기법과 대표안',options.length,'개 검증',model.before.served,'→',model.plans[0].served,'명 · 차단 구간',model.blocked)
}
