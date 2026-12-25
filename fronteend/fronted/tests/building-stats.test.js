import test from 'node:test'
import assert from 'node:assert/strict'
import {buildingLoader,buildingTiles,footprintTile} from '../src/atlas/map/buildings.js'
import {describeBuilding,surrounding,containingCell,containingArea} from '../src/atlas/buildingStats.js'

const point={lon:127.1405,lat:36.8205}
const building={floors:6,polygons:[[[[127.14,36.82],[127.141,36.82],[127.141,36.821],[127.14,36.821],[127.14,36.82]]]]}

test('모형과 지표의 차를 우선하고 누락된 값은 층수 추정과 미확인으로 구분한다',()=>{
  const surface=describeBuilding({...building,modelHeight:22.4,...point})
  assert.equal(surface.height,22.4)
  assert.equal(surface.method,'surface')
  assert.ok(surface.area>9750 && surface.area<10000)
  const floors=describeBuilding(building)
  assert.equal(floors.height,18)
  assert.equal(floors.method,'floors')
  const missing=describeBuilding({...point,polygons:[]})
  assert.equal(missing.height,null)
  assert.equal(missing.area,null)
  assert.deepEqual(missing.point,point)
})

test('반경 500m 시설은 직선거리로 계산하고 폐쇄·가상 시설과 정원 미상은 구별한다',()=>{
  const inside={id:'A',...point,lat:point.lat+.003,capacity:100}
  const near=surrounding(point,[inside,{...point,id:'B',lat:point.lat+.004},
    {...inside,id:'C',lat:point.lat+.005},{...point,id:'D',virtual:true},{...point,id:'E'}],['E'])
  assert.deepEqual([near.closest.id,near.count,near.capacity,near.unknown],['A',2,100,1])
  assert.ok(near.meters>330 && near.meters<340)
})

test('건물 선택 지점이 속한 법정리와 500m 격자만 사용하고 격자 밖을 외삽하지 않는다',()=>{
  const area={...building,zone:'34012',code:'4413311122',cells:[0]}
  assert.equal(containingArea(point,[area]),area)
  const cell={...point,size:500,population:83,served:30,paths:[{people:20,duration:5},{people:10,duration:8}]}
  const data=[{key:'34012',stats:{cells:[cell]}}]
  assert.deepEqual(containingCell(point,data,area),{demand:83,assigned:30,missing:53,walking:6})
  assert.equal(containingCell({...point,lon:128},data),null)
  assert.equal(containingCell(point,data,{...area,zone:'34011'}),null)
  assert.equal(containingCell(point,data,{...area,cells:[]}),null)
})

test('3D에서 선택 지점을 포함하는 한 타일만 조회하고 같은 타일은 캐시에서 읽는다',async()=>{
  const path=footprintTile(point.lon,point.lat)
  assert.ok(buildingTiles({...point,zoom:17}).includes(path))
  let calls=0
  const loader=buildingLoader('/atlas',()=>{},async url=>{
    calls++
    assert.ok(url.startsWith('/atlas/'+path+'?'))
    return Response.json({buildings:[building]})
  })
  const {signal}=new AbortController()
  assert.deepEqual(await loader.at(point.lon,point.lat,signal),[building])
  assert.deepEqual(await loader.at(point.lon,point.lat,signal),[building])
  assert.deepEqual(await loader.at(0,0,signal),[])
  assert.equal(calls,1)
})
