import assert from 'node:assert/strict'
import test from 'node:test'
import * as C from 'cesium'
import {fromLonLat} from 'ol/proj.js'
import {visibleHomes, homeAt, homeFeatures, drawRoofPoints, roofProbe} from '../src/atlas/map/homeLayer.js'
import {meshHeight} from '../src/atlas/map/vworld3d.js'
import {routeLines} from '../src/atlas/map/routeLines.js'

const outer=[[127,36.8],[127.001,36.8],[127.001,36.801],[127,36.801],[127,36.8]]
const courtyard=outer.map(([x,y])=>[127.0004+(x-127)*.2,36.8004+(y-36.8)*.2])
const home={id:0,lon:127.0002,lat:36.8002,polygons:[[outer,courtyard]],status:'added',height:16.2,floors:5}
const other={id:1,lon:127.3,lat:36.8,polygons:[],height:null,floors:2,status:'waiting'}

test('주택 표시는 확대 단계와 화면 크기에 따라 제한하고 두 지도에 같은 배정 상태를 쓴다',()=>{
  const rows=[home,other]
  for (const globe of [true,false]) {
    assert.deepEqual(visibleHomes(rows,{...home,zoom:14.9},600,800,globe),[])
    assert.deepEqual(visibleHomes(rows,{...home,zoom:15},600,800,globe),[home])
    assert.deepEqual(visibleHomes(rows,{...other,zoom:18},0,0,globe),[])
  }
  const [pin]=homeFeatures(rows,null,15)
  const [outline,point]=homeFeatures(rows,null,16)
  assert.equal(pin.getGeometry().getType(),'Point')
  assert.equal(outline.getGeometry().getType(),'MultiPolygon')
  assert.equal(outline.get('home'),home)
  assert.ok(outline.getGeometry().intersectsCoordinate(fromLonLat([home.lon,home.lat])))
  assert.equal(point.getGeometry().getType(),'Point')
  const roofs=new C.PointPrimitiveCollection()
  drawRoofPoints(C,roofs,C.Cartesian3.fromDegrees,rows,null,true)
  assert.equal(roofs.length,2)
  assert.ok(C.Color.equals(roofs.get(0).color,C.Color.fromCssColorString(outline.getStyle().getStroke().getColor())))
  assert.equal(roofs.get(0).id.home,home)
  assert.ok(Math.abs(C.Cartographic.fromCartesian(roofs.get(0).position).height-17.2)<.01)
  assert.ok(Math.abs(C.Cartographic.fromCartesian(roofs.get(1).position).height-7)<.01)
  drawRoofPoints(C,roofs,C.Cartesian3.fromDegrees,[home],0,false)
  assert.equal(roofs.length,1)
  assert.ok(Math.abs(C.Cartographic.fromCartesian(roofs.get(0).position).height-1)<.01)
  assert.equal(roofs.get(0).pixelSize,13)
  roofs.destroy()
})

test('3D 표면에서 한 동만 일치할 때 선택하고 중복·안뜰·가까운 이웃은 추정하지 않는다',()=>{
  const pick=(rows,x=home.lon,y=home.lat)=>homeAt(rows,x,y)
  assert.equal(pick([home,other]),home)
  assert.equal(pick([home,{...home,id:2}]),null)
  assert.equal(pick([home],127.0005,36.8005),null)
  assert.equal(pick([home],127.001001,36.8003),null)
  assert.equal(pick([other],other.lon,other.lat),null)
})

test('대표점 높이는 건물 타일의 교차 결과에서 지표를 빼며 오버레이와 미지원 기기는 배제한다',()=>{
  const pos=C.Cartographic.fromDegrees(home.lon,home.lat)
  const scene={globe:{getHeight:p=>p===pos?40:0},sampleHeight:()=>100}
  const tiles={show:true,getHeight:(p,s)=>p===pos && s===scene ? 57.34 : NaN}
  assert.equal(meshHeight(tiles,scene,pos),17.3)
  for (const invalid of [{...tiles,show:false},{show:true},{show:true,getHeight(){throw Error()}},
    {show:true,getHeight:()=>undefined},{show:true,getHeight:()=>40},{show:true,getHeight:()=>800}]) {
    assert.equal(meshHeight(invalid,scene,pos),null)
  }
  assert.equal(meshHeight(tiles,{globe:{getHeight:()=>undefined}},pos),null)
})

test('3D 판독은 재생·배정 상태 갱신 때 반복하지 않고 선택 해제와 시간 초과 시 종료한다',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const log=[]
  let calls=0
  const probe=roofProbe(()=>++calls===2 ? 17.3 : undefined,e=>log.push(e))
  const rows=[home], view={}
  probe.update(rows,home.id,home,view)
  t.mock.timers.tick(250)
  probe.update(rows,home.id,home,view)
  t.mock.timers.tick(500)
  const recolored={...home,status:'waiting'}
  probe.update([recolored],home.id,recolored,view)
  t.mock.timers.tick(1000)
  assert.equal(calls,2)
  assert.deepEqual(log,[{id:0,height:null,state:'loading'},{id:0,height:17.3,state:'ready'}])
  probe.update([home,{...home,id:2}],home.id,home,view)
  assert.deepEqual(log.at(-1),{id:0,height:null,state:'unknown'})
  probe.clear()
  probe.update(rows,home.id,home,view)
  probe.update(rows,null,null,view)
  t.mock.timers.tick(400)
  assert.equal(calls,2)
  probe.update(rows,home.id,home,view)
  for(let i=0;i<50;i++) t.mock.timers.tick(500)
  assert.deepEqual(log.at(-1),{id:0,height:null,state:'unknown'})
  const timeout=calls
  probe.update(rows,home.id,home,view)
  t.mock.timers.tick(1000)
  assert.equal(calls,timeout)
})

test('건물별 재생 경로는 유지하고 같은 범례에서 중복되는 도로·연결부만 제거한다',()=>{
  const [a,b,c,d,e,f,g]=Array.from({length:7},(_,i)=>[127+i*.0001,36.8])
  const first={track:{road:[b,c,d],access:[[a,b],[d,e]]}}
  const branch={track:{road:[f,d,c,g],access:[[e,d],[g,g]]}}
  const tracks=[first,structuredClone(first),branch,{...first,added:true}]
  const original=structuredClone(tracks)
  const paths=routeLines(tracks)
  assert.deepEqual(paths,{road:[[b,c,d],[f,d],[c,g]],added:[[b,c,d]],access:[[a,b],[d,e]]})
  assert.deepEqual(tracks,original)
  assert.equal(routeLines(tracks),paths)
})
