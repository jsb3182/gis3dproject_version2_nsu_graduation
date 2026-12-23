import test from 'node:test'
import assert from 'node:assert/strict'
import TileWMS from 'ol/source/TileWMS.js'
import {get} from 'ol/proj.js'
import {mapService} from '../src/atlas/map/wms.js'

test('원격 주소가 없으면 기존 WMTS를 유지하고 사용자 정보와 쿼리를 포함한 주소는 차단한다',()=>{
  assert.equal(mapService(),null)
  for (const url of ['http://example.org','https://user@example.org','https://example.org/path',
    'https://example.org?layer=abc','https://127.0.0.1','https://localhost']) assert.throws(()=>mapService(url))
})

test('2D와 3D가 공유하는 공개 WMS 설정은 허용된 256픽셀 Web Mercator 지도를 요청한다',()=>{
  const service = mapService('https://atlas.example.org')
  const tiles = new TileWMS({url:service.url,params:{...service.params,LAYERS:service.layer},hidpi:false})
  const url = new URL(tiles.tileUrlFunction([10,873,398],2,get('EPSG:3857')))
  assert.equal(url.pathname,'/wms')
  const params = url.searchParams
  assert.equal(params.get('SRS'),'EPSG:3857')
  assert.equal(params.get('VERSION'),'1.1.1')
  assert.equal(params.get('LAYERS'),'atlas:network')
  assert.equal(params.get('WIDTH'),'256')
  assert.equal(params.get('HEIGHT'),'256')
  assert.equal(params.get('BBOX').split(',').length,4)
  assert.equal(params.has('FORMAT_OPTIONS'),false)
})
