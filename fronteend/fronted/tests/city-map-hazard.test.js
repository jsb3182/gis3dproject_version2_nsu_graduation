import assert from 'node:assert/strict'
import test from 'node:test'
import * as C from 'cesium'
import { toLonLat } from 'ol/proj.js'
import { getDistance } from 'ol/sphere.js'
import { globeHazard, planarHazard } from '../src/atlas/map/hazardLayer.js'

const center = {lon:127.14,lat:36.82}
const scenario = {...center,radius:100,maxRadius:500,kind:'flood'}
function radiusOf(feature) {
  const coords = feature.getGeometry().getCoordinates()[0]
  const distances = coords.map(p=>getDistance([center.lon,center.lat],toLonLat(p)))
  assert.ok(Math.max(...distances)-Math.min(...distances)<.001)
  return Math.round(distances[0])
}

test('2D 지도의 현재 반경은 지표 거리 기준이며, 최대 경계는 되감아도 재사용한다',()=>{
  const {layer,update} = planarHazard()
  const source = layer.getSource()
  const state = {...scenario,radius:0}
  update(state)
  const [boundary] = source.getFeatures()
  assert.equal(radiusOf(boundary),500)
  assert.ok(boundary.getStyle().getStroke().getLineDash())
  assert.equal(boundary.getStyle().getFill(),null)
  const geometry = boundary.getGeometry()
  state.radius = 100
  update(state)
  const current = source.getFeatures().find(f=>f!==boundary)
  assert.equal(radiusOf(current),100)
  assert.ok(current.getStyle().getFill())
  state.radius = 500
  update(state)
  assert.deepEqual(source.getFeatures(),[current])
  assert.equal(radiusOf(current),500)
  update(scenario)
  assert.equal(radiusOf(current),100)
  assert.equal(boundary.getGeometry(),geometry)
  assert.ok(source.hasFeature(boundary))
  const revision = source.getRevision()
  update({...scenario})
  assert.equal(source.getRevision(),revision)
  update(null)
  assert.equal(source.isEmpty(),true)
})

function setupGlobe(t,depthTexture=true) {
  // Cesium Material은 색상도 이미지 유형과 대조한다. 실제 객체를 만들되 DOM은 필요 없다.
  for (const name of ['HTMLCanvasElement','HTMLImageElement','ImageBitmap','OffscreenCanvas']) {
    if (name in globalThis) continue
    globalThis[name] = class {}
    t.after(()=>{delete globalThis[name]})
  }
  const groundPrimitives = new C.PrimitiveCollection()
  const scene = {frameState:{context:{depthTexture}},groundPrimitives}
  t.after(()=>groundPrimitives.destroy())
  return {scene,groundPrimitives,...globeHazard(C,scene)}
}

test('3D 지형과 건물은 단일 투영으로 반경을 갱신하며 선택을 차단하지 않는다',t=>{
  const {scene,groundPrimitives,update,pickThrough} = setupGlobe(t)
  const state = {...scenario}
  update(state)
  const primitive = groundPrimitives.get(0)
  assert.equal(primitive.classificationType,C.ClassificationType.BOTH)
  assert.equal(primitive.allowPicking,false)
  const building = {id:{building:'test'}}
  scene.pick = pixel => !primitive.show && pixel.x===32 ? building : null
  assert.equal(pickThrough({x:32,y:45}),building)
  assert.equal(primitive.show,true)
  scene.pick = ()=>{throw new Error('pick failed')}
  assert.throws(()=>pickThrough({x:1,y:2}),/pick failed/)
  assert.equal(primitive.show,true)
  const uniforms = primitive.appearance.material.uniforms
  assert.equal(uniforms.fraction,.2)
  const {north,south} = primitive.geometryInstances.geometry.rectangle
  assert.ok(Math.abs((north-south)*6371008.8/2-500)<2)
  for (state.radius of [150,230,500,0,100]) {
    update(state)
    assert.equal(groundPrimitives.get(0),primitive)
    assert.equal(uniforms.fraction,state.radius/500)
  }
  update({...state,lon:127.2})
  assert.ok(primitive.isDestroyed())
  assert.equal(groundPrimitives.length,1)
  update(null)
  assert.equal(groundPrimitives.length,0)
})

test('2D·3D에서 화재·침수·혼잡을 같은 색으로 구분하고 기존 고정 반경도 허용한다',t=>{
  const globe = setupGlobe(t)
  const map = planarHazard()
  const colors = new Set()
  for (const kind of [undefined,'fire','flood','congestion']) {
    const frame = {...center,radius:250,kind}
    map.update(frame)
    globe.update(frame)
    const features = map.layer.getSource().getFeatures()
    assert.equal(features.length,1)
    const color = features[0].getStyle().getStroke().getColor()
    const uniforms = globe.groundPrimitives.get(0).appearance.material.uniforms
    assert.ok(C.Color.equals(C.Color.fromCssColorString(color),uniforms.tint))
    assert.equal(uniforms.fraction,1)
    colors.add(color)
  }
  assert.equal(colors.size,3)
  for (const invalid of [{lat:NaN},{lon:181},{radius:-1},{radius:Infinity}]) {
    map.update({...scenario,...invalid})
    globe.update({...scenario,...invalid})
    assert.ok(map.layer.getSource().isEmpty())
    assert.equal(globe.groundPrimitives.length,0)
  }
})

test('깊이 텍스처가 없는 장치에서도 최대 반경 대신 현재 범위만 채운다',t=>{
  const {groundPrimitives,update} = setupGlobe(t,false)
  update(scenario)
  const primitive = groundPrimitives.get(0)
  assert.ok(primitive.appearance instanceof C.PerInstanceColorAppearance)
  const {north,south} = primitive.geometryInstances.geometry.rectangle
  assert.ok(Math.abs((north-south)*6371008.8/2-100)<1)
  update({...scenario,radius:0})
  assert.equal(groundPrimitives.length,0)
})
