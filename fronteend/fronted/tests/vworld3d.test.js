import test from 'node:test'
import assert from 'node:assert/strict'
import * as C from 'cesium'
import {createService,demTile} from '../../../supabase/functions/atlas-vworld3d/bootstrap.mjs'
import {elevationProvider,inBounds} from '../src/atlas/map/vworld3d.js'

const origin = 'https://site.invalid'
const key = ['4'.repeat(8),...Array(3).fill('e'.repeat(4)),'1'.repeat(12)].join('-')
const session = 'test-session'
const url = 'https://cdn.vworld.kr/TDServer/services/map4/LoDALL.json'
const path = 'dem/12/34946/6050'
const request = (part,from=origin,method='GET')=>new Request('https://test.invalid/functions/v1/atlas-vworld3d/'+part,
  {headers:{Origin:from},method})

function fake(events,dem = new Float32Array(65*65).fill(54)) {
  return async (source,options) => {
    const target = new URL(source)
    events.push({target,options})
    if (target.pathname.endsWith('webglMapInit.js.do')) return new Response("var vworldIsValid = 'true';"+key)
    if (target.pathname.endsWith('selectApiKeyJson.do')) return Response.json({apiKey:session})
    if (target.pathname.endsWith('vworld.json')) return Response.json({
      terrain:{elevationLayer:{numberOfLevelZeroTilesX:10,numberOfLevelZeroTilesY:5,
        url:'3DData?Layer=dem&Key=private',subdomains:['xdworld']}},
      mapElements:[{id:'facility_build_all',elementType:'ThreeDTileLayerElement',options:{url}}]
    })
    return new Response(dem,{headers:{'X-Debug':key}})
  }
}

test('브이월드 공식 3D 초기화와 세션은 서버에서만 사용하고 표고 타일 Y를 한 번 반전한다', async()=>{
  const log=[]
  const run=createService(fake(log))
  const res=await run(request('bootstrap'),key,origin)
  assert.deepEqual(await res.json(),{version:'3.0',buildings:url})
  const response=await run(request(path+'?forceFunctionRegion=ap-northeast-2'),key,origin)
  assert.equal(response.status,200)
  assert.equal(response.headers.get('X-Debug'),null)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin)
  assert.equal(new Float32Array(await response.arrayBuffer())[0],54)
  assert.equal(log.length,4)
  assert.ok(log.every(e=>e.options.redirect==='error'))
  const target=log.at(-1).target
  assert.equal(target.host,'xdworld.vworld.kr')
  assert.equal(target.searchParams.get('Layer'),'dem')
  assert.equal(target.searchParams.get('IDY'),String(5*4096-6050-1))
  assert.equal(target.searchParams.get('Key'),session)
})

test('허용 범위와 출처 밖은 공급자에게 요청하지 않으며 잘못된 높이·인증 실패 원문을 차단한다',async()=>{
  const log=[]
  const run=createService(fake(log))
  for (const part of [path+'?x=bad','dem/11/100/100','dem/12/034946/6050','dem/17/34946/6050','bootstrap?key=x']) {
    assert.equal((await run(request(part),key,origin)).status,400)
  }
  assert.equal((await run(request(path,'https://wrong.invalid'),key,origin)).status,403)
  assert.equal((await run(request(path,origin,'POST'),key,origin)).status,405)
  assert.equal((await run(request(path,origin,'OPTIONS'),key,origin)).status,204)
  assert.equal(log.length,0)
  for (const get of [fake([],new Float32Array(7)),fake([],new Float32Array(4225).fill(NaN)),
    async()=>new Response(key),async()=>{throw Error(session)}]) {
    const r=await createService(get)(request(path),key,origin)
    assert.equal(r.status,502)
    assert.equal(await r.text(),'')
  }
})

test('Cesium이 천안 좌표를 서버와 같은 표고 타일로 나누고 원격 높이값을 유지한다',async()=>{
  const api={...C,Resource:{fetchArrayBuffer:async()=>new Float32Array(65*65).fill(37).buffer}}
  const provider=elevationProvider(api,'https://test.invalid',()=>{})
  const p=C.Cartographic.fromDegrees(127.1443,36.819)
  const {x,y}=provider.tilingScheme.positionToTileXY(p,12)
  assert.ok(inBounds(x,y,12))
  assert.deepEqual(demTile('/atlas-vworld3d/dem/12/'+x+'/'+y),{z:12,x:34946,y:14429})
  const data=await provider.requestTileGeometry(x,y,12)
  const rectangle=provider.tilingScheme.tileXYToRectangle(x,y,12)
  assert.equal(data.interpolateHeight(rectangle,p.longitude,p.latitude),37)
  assert.equal(data.isChildAvailable(x,y,x*2,y*2),false)
})
