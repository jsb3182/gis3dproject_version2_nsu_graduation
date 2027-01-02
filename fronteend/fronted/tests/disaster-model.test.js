import {test} from 'node:test'
import assert from 'node:assert/strict'
import {makeDisasters} from '../src/atlas/disasterModel.js'
import {prepareVenues} from '../src/atlas/disasterStudy.js'
import {risks,decodeDisaster} from '../src/atlas/disasterData.js'

const grid=()=>{
  const a=()=>new Uint16Array(21*21)
  const dry={rain:0,wind:8,direction:270,humidity:25}
  return {width:21,height:21,bounds:[127,36,127.021,36.021],
    dem:a().fill(50),forest:a(),water:a(),buildings:a(),heightClass:a(),
    weather:{mild:{...dry,wind:0},dry,rain:{...dry,rain:30,humidity:100}}}
}
const center={lon:127.0105,lat:36.0105}
const origin=220
function scenario(data,kind,settings={}) {
  return makeDisasters(data,{cells:[{...center,people:1000}]},{kind,...center,...settings},600)
}
const first=(...args)=>scenario(...args).overlay.layers[0]
test('일곱 재난은 지정한 칸에서 시작하며 같은 강도 조건을 중복 비교하지 않는다',()=>{
  for(const kind of Object.keys(risks)) {
    const {events,overlay}=scenario(grid(),kind)
    assert.deepEqual(events.map(e=>e.id),[kind,'level1','level3','clear'])
    assert.equal(overlay.layers[0].arrival[origin],0)
    assert.equal(events.at(-1).field.exposed(center,600),false)
    assert.equal(events[0].field.unsafe(center,0),kind!=='crowd')
    assert.equal(events[0].field.exposed(center,0),true)
  }
})
test('지진 뒤 화재를 단독으로 재평가할 때도 지연을 유지하고 시작 전에는 통제하지 않는다',()=>{
  const {events,overlay}=scenario(grid(),'quake',{secondary:'fire',lag:90})
  assert.deepEqual(events.map(e=>e.id),['compound','quake','fire','clear'])
  assert.equal(overlay.layers[1].arrival[origin],90)
  assert.equal(events[2].field.unsafe(center,89),false)
  assert.equal(events[2].field.unsafe(center,90),true)
  assert.equal(events[0].field.unsafe(center,0),true)
  assert.equal(scenario(grid(),'fire',{compare:false}).events.length,1)
})
test('산사태는 내리막을 따르고 침수는 수계와 강수를 반영한다',()=>{
  const terrain=grid()
  assert.equal(first(terrain,'slide').count,1)
  terrain.dem[origin+1]=30
  assert.equal(first(terrain,'slide').count,2)
  const before=first(terrain,'flood').arrival[origin+1]
  terrain.water[origin+1]=1
  assert.ok(first(terrain,'flood').arrival[origin+1]<before)
  assert.ok(first(terrain,'flood',{weather:'rain'}).count>first(terrain,'flood').count)
})
test('서풍 조건에서 동쪽으로 먼저 번지고 수풀·건물 노출에 따라 도달 시각이 달라진다',()=>{
  const terrain=grid()
  const dry={weather:'dry'}
  const chemical=first(terrain,'chemical',dry)
  assert.ok(chemical.arrival[origin+3]>0&&chemical.arrival[origin-3]<0)
  const before=first(terrain,'wildfire',dry).count
  terrain.forest.fill(1)
  const fire=first(terrain,'wildfire',dry)
  assert.ok(fire.count>before&&fire.arrival[origin+1]<fire.arrival[origin-1])
  const housed=first(terrain,'fire').count
  terrain.buildings.fill(25)
  assert.ok(first(terrain,'fire').count>housed)
  assert.equal(first(terrain,'quake').arrival[origin+7],120)
})
test('시각·범위·중복 재난과 잘못된 파일을 거부한다',()=>{
  for(const invalid of [{lag:600},{lon:127.021},{intensity:0},{weather:'unknown'},
    {kind:'unknown'},{secondary:'crowd'},{secondary:'fire'},{compare:1}])
    assert.throws(()=>scenario(grid(),'fire',invalid))
  assert.throws(()=>decodeDisaster({version:1,secret:'unexpected'}))
})
test('옥외 실험은 지진 조건에서만 100m 이내 연결하고 300m 이내 신규 후보를 제거한다',()=>{
  const graph={cells:[{people:11},{people:20}],nodes:[10000,10000,10600,10600],
    candidates:[center,{lon:127.02,lat:36.02}]}
  const data={outdoor:{sites:[center,{lat:36.08,lon:127.08}]}}
  const event={kind:'quake',outdoor:true}
  const copy=prepareVenues(data,graph,event)
  assert.deepEqual(copy.sites.map(s=>s.node),[1,-1])
  assert.equal(copy.sites[0].capacity,31)
  assert.equal(copy.candidates.length,1)
  assert.equal(graph.candidates.length,2)
  assert.throws(()=>prepareVenues(data,graph,{...event,kind:'slide'}))
  assert.throws(()=>prepareVenues(data,graph,{...event,strict:true}))
})
