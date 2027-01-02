import assert from 'node:assert/strict'
import test from 'node:test'
import * as C from 'cesium'
import {fromLonLat} from 'ol/proj.js'
import {disasterColors,disasterImage} from '../src/atlas/map/disasterLayer.js'
import {globeRaster,planarRaster} from '../src/atlas/map/rasterOverlay.js'

const canvas=()=>({
  getContext(){
    return {
      createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
      putImageData:({data})=>{this.data=data}
    }
  }
})
const layer=(kind,arrival,level)=>({kind,arrival:new Int32Array(arrival),level:new Uint8Array(level)})
const bounds=[127.1,36.72,127.11,36.73]
const area=(layers,width=1,height=1)=>({layers,bounds,width,height,seconds:0})
const rgb=kind=>disasterColors[kind].slice(1).match(/../g).map(s=>parseInt(s,16))
function pixels(frame,col=0,row=0) {
  const {image}=frame, result=[]
  for(let y=0;y<16;y++) for(let x=0;x<16;x++) {
    const i=((row*16+y)*image.width+col*16+x)*4
    result.push([...image.data.subarray(i,i+4)])
  }
  return result
}
const count=group=>group.filter(p=>p[3]).length
const exists=(group,kind)=>group.some(p=>p.slice(0,3).join()===rgb(kind).join())

test('북쪽 첫 행부터 도달 시각에 맞춰 칠하며 미도달 구역은 바깥선만 남긴다',()=>{
  const state=area([layer('fire',[0,-1,30,60],[2,0,1,3])],2,2)
  const first=disasterImage(state,canvas)
  assert.deepEqual(first.extent,bounds)
  assert.equal(count(pixels(first)),256)
  assert.equal(count(pixels(first,1,0)),0)
  const south=count(pixels(first,0,1))
  assert.ok(south>0 && south<128)
  assert.equal(disasterImage({...state,seconds:29}),first)
  const second=disasterImage({...state,seconds:30},canvas)
  assert.notEqual(first,second)
  assert.equal(count(pixels(second,0,1)),256)
  assert.equal(count(pixels(second,1,0)),0)
  const end=disasterImage({...state,seconds:60},canvas)
  assert.equal(count(pixels(end,1,1)),256)
  const alpha=(x,y)=>pixels(end,x,y)[6*16+6][3]
  assert.ok(alpha(0,1)<alpha(0,0) && alpha(0,0)<alpha(1,1))
  assert.deepEqual(disasterImage(state,canvas).image.data,first.image.data)
})

test('재난 7종 색과 내부 무늬가 구별되며 예측 범위 안쪽은 도달 전까지 투명하다',()=>{
  const kinds=['fire','flood','quake','slide','wildfire','chemical','crowd']
  assert.equal(new Set(kinds.map(k=>disasterColors[k])).size,7)
  const patterns=kinds.map(kind=>{
    const state=area([layer(kind,[0],[2])])
    const group=pixels(disasterImage(state,canvas))
    assert.ok(exists(group,kind))
    return group.map(p=>Number(p[0]!==rgb(kind)[0])).join('')
  })
  assert.equal(new Set(patterns).size,7)
  const later=area([layer('flood',Array(9).fill(60),Array(9).fill(1))],3,3)
  const first=disasterImage(later,canvas)
  assert.equal(count(pixels(first,1,1)),0)
  assert.ok(count(pixels(first,1,2))>0)
})

test('복합 재난은 미도달 층을 제외하고 강도와 최근 도달순으로 그리며 겹침 무늬를 구분한다',()=>{
  const state=area([
    layer('fire',[0],[2]),layer('chemical',[20],[1]),layer('crowd',[40],[2]),layer('flood',[50],[3])
  ])
  const frame=seconds=>pixels(disasterImage({...state,seconds},canvas))
  const stripe=p=>p[0]===p[1]&&p[1]===p[2]
  assert.ok(exists(frame(0),'fire'))
  assert.equal(frame(0).some(stripe),false)
  assert.ok(exists(frame(20),'fire'))
  assert.ok(frame(20).some(stripe))
  assert.ok(exists(frame(40),'crowd'))
  assert.ok(exists(frame(50),'flood'))
  assert.equal(exists(frame(50),'fire'),false)
  assert.ok(exists(frame(25),'fire'))
})

test('미도착 영상이 교체돼도 3D 재난 영상이 위에 남고, 반복 시각·초기화 시 레이어가 쌓이지 않는다',t=>{
  const state=area([layer('slide',[20],[2])])
  const first=disasterImage(state,canvas)
  const next=disasterImage({...state,seconds:20},canvas)
  const layers=new C.ImageryLayerCollection()
  const heat=globeRaster(C,layers), disaster=globeRaster(C,layers,true)
  const planar=planarRaster(1.1)
  t.after(()=>{layers.destroy();planar.layer.dispose()})
  heat(next)
  disaster(first)
  const top=layers.get(1)
  heat(first)
  disaster(first)
  assert.equal(layers.get(1),top)
  assert.equal(layers.length,2)
  for (const frame of [next,next,first,next]) {
    disaster(frame)
    planar.update(frame)
    assert.equal(layers.length,2)
    const {imageryProvider}=layers.get(1)
    const rect=imageryProvider.rectangle
    assert.ok(C.Rectangle.contains(rect,C.Cartographic.fromDegrees(127.105,36.725)))
    assert.ok(!C.Rectangle.contains(rect,C.Cartographic.fromDegrees(127,36)))
    assert.equal(imageryProvider.pickFeatures(),undefined)
    const ext=planar.layer.getExtent()
    assert.deepEqual(ext.slice(0,2),fromLonLat(bounds.slice(0,2)))
    assert.equal(planar.layer.getSource().getProjection().getCode(),'EPSG:4326')
  }
  assert.ok(top.isDestroyed())
  disaster(null)
  planar.update(null)
  assert.equal(layers.length,1)
  assert.equal(planar.layer.getSource(),null)
  heat(null)
  assert.equal(layers.length,0)
})

test('격자와 범위가 어긋나거나 도달 셀이 없는 경우 투영하지 않는다',()=>{
  const state=area([layer('quake',[1],[1])])
  for(const invalid of [
    {bounds:[127,37,126,36]}, {seconds:NaN}, {width:129}, {height:2}, {width:1.5},
    {layers:[]}, {layers:[layer('test',[0],[2])]}, {layers:[layer('fire',[-1],[2])]},
    {layers:[layer('quake',[1],[4])]}
  ]) assert.equal(disasterImage({...state,...invalid},canvas),null)
  assert.equal(disasterImage(null),null)
})
