import test from 'node:test'
import assert from 'node:assert/strict'
import {buildingEndpoint,tileBase} from '../src/atlas/map/basemap.js'
import {buildingCenter, buildingLoader, buildingTiles, combineBuildings, sameView} from '../src/atlas/map/buildings.js'
import {buildingBounds} from '../../../supabase/functions/atlas-buildings/buildings.mjs'
import * as C from 'cesium'
import {buildingLayer} from '../src/atlas/map/globeBuildings.js'
import {HOME} from '../src/atlas/locations.js'

const endpoint = 'https://example.invalid/functions/v1/atlas-buildings'

test('지도 중심의 타일 네 개가 서버 범위에 들고 낮은 배율과 국외에서는 조회하지 않는다',() => {
  const base = 'https://abcdefghijklmnopqrst.supabase.co'
  assert.equal(buildingEndpoint(tileBase({VITE_ATLAS_SUPABASE_URL:base,VITE_ATLAS_VWORLD:'true'})),
    base + '/functions/v1/atlas-buildings')
  assert.equal(buildingEndpoint(tileBase({})), '')
  const paths = buildingTiles(HOME)
  assert.deepEqual(paths, ['16/55913/25549','16/55913/25550','16/55914/25549','16/55914/25550'])
  const boxes = paths.map(tile => buildingBounds('/atlas-buildings/'+tile))
  assert.ok(boxes.every(Boolean))
  assert.ok(boxes.some(([w,s,e,n]) => w <= HOME.lon && HOME.lon < e && s <= HOME.lat && HOME.lat < n))
  assert.deepEqual(buildingTiles({...HOME,zoom:13}),[])
  assert.deepEqual(buildingTiles({...HOME,lat:41}),[])
})

test('뷰 동기화는 좌표계 반올림 오차만 무시한다',() => {
  assert.ok(sameView(HOME,{...HOME,lat:HOME.lat+1e-9,zoom:HOME.zoom-.000001}))
  assert.ok(!sameView(HOME,{...HOME,zoom:HOME.zoom+.01}))
  assert.ok(!sameView(HOME,{...HOME,lon:HOME.lon+.00001}))
})

test('건물 선택은 모든 동을 포함한 중심으로 이동하고 선택 해제 시 원래 색을 복원한다',()=>{
  const a = [[126,35],[127,35],[127,36],[126,35]]
  const b = [[127,36],[128,36],[128,37],[127,36]]
  const complex = {id:'complex',floors:5,polygons:[[a],[b]]}
  assert.deepEqual(buildingCenter(complex),{lon:127,lat:36})
  const colors = new Map()
  let ready = false
  const scene = {
    postRender:new C.Event(),requestRender(){},
    primitives:{
      add(batch) {
        for (const inst of batch.geometryInstances) colors.set(inst.id,{color:inst.attributes.color.value})
        return {get ready(){return ready},getGeometryInstanceAttributes:id=>colors.get(id)}
      }
    }
  }
  const {draw,select} = buildingLayer(C,scene)
  draw([complex])
  const original = Array.from(colors.values(),x=>x.color)
  select('complex')
  assert.equal(scene.postRender.numberOfListeners,1)
  ready = true
  scene.postRender.raiseEvent()
  assert.equal(scene.postRender.numberOfListeners,0)
  assert.equal(colors.size,2)
  for (const {color} of colors.values()) assert.deepEqual([...color],[255,134,27,255])
  select(null)
  assert.deepEqual(Array.from(colors.values(),x=>x.color),original)
})

test('경계 중복을 제거하고 오류·수량 제한이 있으면 일부 자료로 표시한다',()=>{
  const b = {id:'001',floors:2}
  const tile = {buildings:[b],partial:false}
  assert.deepEqual(combineBuildings([tile,tile],HOME), tile)
  assert.deepEqual(combineBuildings([tile,null],HOME), {...tile,partial:true})
  const buildings = Array.from({length:2400},(_,i)=>({id:String(i),polygons:[[[[HOME.lon+i/1e6,HOME.lat]]]]})).reverse()
  const capped = combineBuildings([{buildings}],HOME)
  assert.equal(capped.partial,true)
  assert.equal(capped.buildings.length,2200)
  assert.equal(capped.buildings[0].id,'0')
})

test('빠른 이동 시 이전 요청을 취소하고 같은 화면과 재방문은 타일을 재사용한다',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const signals = [], states = []
  let resume
  const first = new Promise(resolve=>{resume=resolve})
  const loader = buildingLoader(endpoint,(state,items)=>states.push([state,items.length]),async(url,{signal})=>{
    signals.push(signal)
    assert.ok(url.startsWith(endpoint+'/16/') && url.endsWith('?forceFunctionRegion=ap-northeast-2'))
    if (signals.length <= 4) await first
    return Response.json({buildings:[{id:'shared'}],partial:false})
  })
  const target = {...HOME,lon:127.3}
  loader.update(HOME,true)
  t.mock.timers.tick(240)
  loader.update(target,true)
  assert.ok(signals.every(s=>s.aborted))
  t.mock.timers.tick(240)
  await new Promise(setImmediate)
  resume()
  await new Promise(setImmediate)
  assert.deepEqual(states,[['loading',0],['loading',0],['ready',1]])
  loader.update(target,true)
  loader.update(target,false)
  assert.deepEqual(states.at(-1),['off',0])
  loader.update(target,true)
  t.mock.timers.tick(240)
  await new Promise(setImmediate)
  assert.deepEqual(states.at(-1),['ready',1])
  assert.equal(signals.length,8)
  loader.cancel()
})

test('Cesium은 건물 층수를 높이로 변환하고 미상은 평면으로 표시하며 이전 묶음을 해제한다',()=>{
  const ring = [[127.14,36.82],[127.141,36.82],[127.141,36.821],[127.14,36.82]]
  const scene = {primitives:new C.PrimitiveCollection(),requestRender(){}}
  const {draw} = buildingLayer(C,scene)
  const items = [8,null].map((floors,id)=>({floors,id,polygons:[[ring]]}))
  draw(items)
  assert.equal(scene.primitives.length,1)
  const batch = scene.primitives.get(0)
  for (const [i,inst] of batch.geometryInstances.entries()) {
    assert.equal(inst.id.building,items[i])
    const geometry = C.PolygonGeometry.createGeometry(inst.geometry)
    const xyz = geometry.attributes.position.values
    const heights = []
    for (let j=0;j<xyz.length;j+=3) {
      const p = C.Cartesian3.fromArray(xyz,j)
      heights.push(C.Cartographic.fromCartesian(p).height)
    }
    assert.ok(Math.abs(Math.max(...heights) - (i === 0 ? 24 : 0.3)) < 0.01)
  }
  draw([])
  assert.equal(scene.primitives.length,0)
  assert.equal(batch.isDestroyed(),true)
  scene.primitives.destroy()
})
