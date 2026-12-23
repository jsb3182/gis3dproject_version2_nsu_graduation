import test from 'node:test'
import assert from 'node:assert/strict'
import {parseTile,serveTile} from '../../../supabase/functions/atlas-vworld/tile.mjs'

import {tileBase,mapSources} from '../src/atlas/map/basemap.js'

const endpoint='https://test.invalid/functions/v1/atlas-vworld/'
const origin='https://jsb3182.github.io'
const key = ['1'.repeat(8), ...Array(3).fill('a'.repeat(4)), '2'.repeat(12)].join('-')
const tile = 'Satellite/10/873/398'
const req = (path=tile,method='GET') => new Request(endpoint+path,{method,headers:{Origin:origin}})

test('브이월드 좌표 변환과 국내 지도 범위, 레이어 및 원본 키 비노출',async () => {
  assert.equal(parseTile('/atlas-vworld/Base/10/873/398').format,'png')
  for (const layer of ['Base','Satellite','Hybrid']) {
    assert.equal(parseTile('/atlas-vworld/'+layer+'/5/27/12'),null)
    assert.equal(parseTile('/atlas-vworld/'+layer+'/6/54/24').z,6)
  }
  assert.equal(parseTile('/atlas-vworld/Hybrid/10/873/398').format,'png')
  const r = await serveTile(req(tile+'?forceFunctionRegion=ap-northeast-2'),key,origin,async (url,options) => {
    assert.equal(url, 'https://api.vworld.kr/req/wmts/1.0.0/'+key+'/Satellite/10/398/873.jpeg')
    assert.equal(options.redirect,'error')
    return new Response(new Uint8Array([255,216,255,224]),{headers:{'Content-Type':'image/jpeg', 'X-Debug':key}})
  })
  assert.equal(r.status,200)
  assert.equal(r.headers.get('access-control-allow-origin'),origin)
  assert.equal(r.headers.get('x-debug'),null)
  assert.equal(r.headers.get('content-type'),'image/jpeg')
})
test('외부 주소와 잘못된 지도 요청은 공급자까지 전달되지 않는다', async () => {
  let calls=0
  const block=async()=>{calls++;return new Response('unexpected')}
  for(const path of ['Night/10/873/398','Base/10/10/1','Hybrid/19/873/398','Base/5/0/0','Base/10/0873/398',tile+'?key=bad',tile+'/a',
    tile+'?forceFunctionRegion=us-east-1',tile+'?forceFunctionRegion=ap-northeast-2&key=bad']) {
    assert.equal((await serveTile(req(path),key,origin,block)).status,400)
  }
  assert.equal((await serveTile(req(),key,'https://other.invalid',block)).status,403)
  assert.equal((await serveTile(req(tile,'POST'),key,origin,block)).status,405)
  assert.equal((await serveTile(req(),'',origin,block)).status,503)
  assert.equal(calls,0)
})
test('키가 들어 있는 공급자 오류나 손상 이미지는 반환하지 않는다',async () => {
  for (const get of [async()=>{throw new Error(key)},async()=>new Response(key,{headers:{'Content-Type':'image/jpeg'}})]) {
    const res=await serveTile(req(),key,origin,get)
    assert.equal(res.status,502)
    assert.equal(await res.text(),'')
  }
})

test('2D와 3D는 같은 프록시와 위성·지명 순서를 사용한다', () => {
  assert.deepEqual(mapSources('aerial',tileBase({})),[])
  assert.throws(()=>tileBase({VITE_ATLAS_VWORLD:'true',VITE_ATLAS_SUPABASE_URL:'http://example.org'}))
  const base=tileBase({VITE_ATLAS_VWORLD:'true',VITE_ATLAS_SUPABASE_URL:'https://'+'x'.repeat(20)+'.supabase.co'})
  assert.deepEqual(mapSources('osm',base),[])
  for (const name of ['street','aerial']) {
    for (const source of mapSources(name,base)) assert.equal(source.minZoom,6)
  }
  assert.deepEqual(mapSources('aerial',base).map(t=>t.layer),['Satellite','Hybrid'])
  assert.equal(mapSources('street',base)[0].url,base+'/Base/{z}/{x}/{y}?forceFunctionRegion=ap-northeast-2')
})
