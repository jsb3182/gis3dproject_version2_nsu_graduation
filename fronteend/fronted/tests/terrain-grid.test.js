import assert from 'node:assert/strict'
import test from 'node:test'
import * as C from 'cesium'
import { terrainGrid } from '../src/atlas/map/terrainGrid.js'
import { GRID_COLORS } from '../src/atlas/map/atlasData.js'

test('3D 지형 격자는 북쪽부터 그리며 색상이 같아도 선택 정보는 현재 시점의 값이다',()=>{
  const layers = new C.ImageryLayerCollection()
  const draws = []
  const context = {
    fillRect(x,y){draws.push({x,y,color:this.fillStyle})},
    strokeRect(){}
  }
  const grid = terrainGrid(C,layers,{getContext:()=>context,toDataURL:()=>'data:image/png;base64,AA=='})
  const north = {lon:127.1,lat:36.8,size:500,value:1,arrived:0}
  const south = {...north,lat:36.795,value:0,arrived:460}
  grid.update([north,south])
  assert.equal(layers.length,1)
  const first = layers.get(0)
  assert.equal(draws[0].color,GRID_COLORS.at(-1))
  assert.equal(draws[1].color,GRID_COLORS[0])
  assert.ok(draws[0].y < draws[1].y)
  assert.ok(C.Rectangle.contains(first.imageryProvider.rectangle,C.Cartographic.fromDegrees(north.lon,north.lat)))
  assert.equal(grid.pick(south.lon,south.lat),south)
  assert.equal(grid.pick(128,36.8),undefined)
  grid.update([{...north,value:.99,arrived:4},south])
  assert.equal(grid.pick(north.lon,north.lat).arrived,4)
  assert.equal(first,layers.get(0))
  grid.update([{...north,value:0},south])
  assert.equal(layers.length,1)
  assert.notEqual(first,layers.get(0))
  assert.equal(draws[2].color,GRID_COLORS[0])
  grid.update(null)
  assert.equal(layers.length,0)
  assert.equal(grid.pick(south.lon,south.lat),undefined)
})
