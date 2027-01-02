import assert from 'node:assert/strict'
import test from 'node:test'
import * as C from 'cesium'
import View from 'ol/View.js'
import {activityImage,activityLayer,globeActivity} from '../src/atlas/map/activityHeat.js'
import {districtLayer} from '../src/atlas/map/districtLayer.js'

const a={lon:127.15,lat:36.82,code:'a',people:320,home:380}
const b={lon:127.16,lat:36.81,code:'b',people:122,home:91}
const canvas=()=>({
  getContext() {
    return {
      createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
      putImageData:({data})=>{this.data=data}
    }
  }
})

test('출발점 인구·미도착은 같은 등급을 쓰고, 변동 없는 지점과 결측 증감은 투명하다',()=>{
  const people=[0,1,19,20,99,100,499,500,1499,1500].map(n=>({...a,people:n}))
  for(const mode of ['population','remaining']) {
    const layer=activityLayer([],people,mode)
    assert.deepEqual(layer.hot.map(p=>p.level),[0,0,1,1,2,2,3,3,4])
  }
  const delta=[-50,-49,-1,0,1,49,50].map(n=>({...a,people:a.home+n}))
  const points=[...delta,b,{...a,home:null},{...a,lat:NaN},{...a,people:-2}]
  const selected=activityLayer([],points,'change','a')
  assert.deepEqual(selected.hot.map(p=>p.level),[0,1,1,2,2,3])
  assert.deepEqual(selected.hot.map(p=>p.value),[-50,-49,-1,1,49,50])
  assert.equal(activityImage(activityLayer([],points,'change','unknown')),null)
})

test('공통 지상 영상의 북쪽·남쪽 색과 증감 범례가 일치하고 겹치는 중심을 합산하지 않는다',()=>{
  const layer=activityLayer([],[a,b,{...a,lon:a.lon+.002,people:450}],'change')
  const frame=activityImage(layer,canvas)
  assert.equal(activityImage(layer),frame)
  const {image,extent:[w,,,n],resolution:[dx,dy]}=frame
  const at=p=>{
    const i=(Math.floor((n-p.lat)/dy)*image.width+Math.floor((p.lon-w)/dx))*4
    const [r,g,b,alpha]=image.data.slice(i,i+4)
    assert.ok(alpha>=220)
    return (r<<16)+(g<<8)+b
  }
  assert.equal(at(a),parseInt(layer.buckets[0].color.slice(1),16))
  assert.equal(at(b),parseInt(layer.buckets[2].color.slice(1),16))
  assert.equal(image.data[3],0)
})

test('2D·3D가 같은 캔버스를 재사용하고 미도착 조건과 기존 주제도 전환 시 잔상을 제거한다',async t=>{
  const rows=[{code:'a',name:'가',polygons:[[[[127,36],[127,37],[128,37],[128,36],[127,36]]]]}]
  const first=activityLayer(rows,[a,b],'population')
  const next=activityLayer(rows,[b],'remaining')
  const frame=activityImage(first,canvas), remaining=activityImage(next,canvas)
  const layers=new C.ImageryLayerCollection()
  const update=globeActivity(C,layers)
  const planar=new Set(), view=new View()
  const map=districtLayer({addLayer:l=>planar.add(l),removeLayer:l=>planar.delete(l),getView:()=>view})
  t.after(()=>{map.dispose();layers.destroy()})
  const [overlay,polygons]=[...planar]
  assert.equal(map.canPick(overlay),false)
  assert.equal(map.canPick(polygons),true)
  await map.draw(first)
  const feature=polygons.getSource().getFeatures()[0]
  assert.ok(feature)
  update(first)
  const provider=layers.get(0).imageryProvider
  assert.ok(C.Rectangle.contains(provider.rectangle,C.Cartographic.fromDegrees(a.lon,a.lat)))
  assert.equal(await provider.requestImage(),frame.image)
  assert.equal(overlay.getSource().getProjection().getCode(),'EPSG:4326')
  update(first,true)
  await map.draw(first,'',true)
  assert.equal(layers.get(0).alpha,.4)
  assert.equal(overlay.getOpacity(),.4)
  update(first)
  await map.draw(first,'',false)
  assert.equal(layers.get(0).alpha,1)
  assert.equal(overlay.getOpacity(),1)
  assert.equal(layers.get(0).imageryProvider,provider)
  await map.draw(next)
  update(next)
  assert.equal(layers.length,1)
  assert.equal(await layers.get(0).imageryProvider.requestImage(),remaining.image)
  assert.equal(polygons.getSource().getFeatures()[0],feature)
  for (const empty of [activityLayer(rows,[],'remaining'),{metric:'city',areas:[]},null]) {
    await map.draw(empty)
    update(empty)
    assert.equal(layers.length,0)
    assert.equal(overlay.getSource(),null)
  }
})
