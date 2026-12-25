import test from 'node:test'
import assert from 'node:assert/strict'
import {buildingBounds, serveBuildings} from '../../../supabase/functions/atlas-buildings/buildings.mjs'

const origin = 'https://example.org'
const key = ['2'.repeat(8), ...Array(3).fill('b'.repeat(4)), '3'.repeat(12)].join('-')
const path = '16/55913/25549'
const request = (suffix = path, method = 'GET', from = origin) =>
  new Request('https://example.invalid/functions/v1/atlas-buildings/'+suffix,{method,headers:{origin:from}})
const ring = [[127.14,36.82],[127.141,36.82],[127.141,36.821],[127.14,36.82]]
const feature = {properties:{bd_mgt_sn:'1001',gro_flo_co:'8',buld_nm:'본관',secret:key},
  geometry:{type:'Polygon', coordinates:[ring]}}
const reply = (features,total) => Response.json({response:{status:'OK',record:{total},result:{featureCollection:{features}}}})

test('고정된 국내 건물 조회로 변환하고 도형과 층수만 선별한다',async () => {
  let upstream, options
  const res = await serveBuildings(request(path+'?forceFunctionRegion=ap-northeast-2'),key,origin,async (url,opts)=>{
    upstream = new URL(url)
    options = opts
    return reply([feature,{properties:{bd_mgt_sn:'1002',gro_flo_co:0},
      geometry:{type:'MultiPolygon',coordinates:[[ring,ring],[ring]]}}],1200)
  })
  assert.equal(res.status,200)
  assert.equal(res.headers.get('access-control-allow-origin'),origin)
  assert.equal(upstream.origin+upstream.pathname,'https://api.vworld.kr/req/data')
  assert.equal(upstream.searchParams.get('data'),'LT_C_SPBD')
  assert.equal(upstream.searchParams.get('geomFilter'),'BOX('+buildingBounds('/atlas-buildings/'+path).join(',')+')')
  assert.equal(upstream.searchParams.get('domain'),origin)
  assert.equal(options.redirect,'error')
  assert.deepEqual(await res.json(),{partial:true,buildings:[
    {id:'1001',name:'본관',floors:8,polygons:[[ring]]},
    {id:'1002',name:'',floors:null,polygons:[[ring,ring],[ring]]}
  ]})
})

test('건물 API의 범위·출처·호출 방법을 검증하고 쿼리 주입을 거부한다',async () => {
  let calls = 0
  const run = req=>serveBuildings(req,key,origin,async()=>{calls++})
  for (const p of ['16/10000/10000','15/55913/25549',path+'?domain=bad',path+'?forceFunctionRegion=us-east-1',
    path+'?forceFunctionRegion=ap-northeast-2&geomFilter=bad',path+'/x']) assert.equal((await run(request(p))).status,400)
  assert.equal((await run(request(path,'GET','https://untrusted.invalid'))).status,403)
  assert.equal((await run(request(path,'POST'))).status,405)
  assert.equal((await run(request(path,'OPTIONS'))).status,204)
  assert.equal((await serveBuildings(request(),'',origin)).status,503)
  assert.equal(calls,0)
})

test('검색 결과 없음과 공급 장애를 구분하고 원문, 키, 잘못된 도형을 반환하지 않는다',async () => {
  const none = await serveBuildings(request(),key,origin,()=>Response.json({response:{status:'NOT_FOUND'}}))
  assert.deepEqual(await none.json(),{buildings:[],partial:false})
  for (const get of [
    ()=>Response.json({response:{status:'ERROR',message:key}}), ()=>{throw Error(key)},
    ()=>new Response(key), ()=>reply([{...feature,geometry:{type:'Point',coordinates:ring[0]}}]),
    ()=>reply([{...feature,properties:{bd_mgt_sn:'11',buld_nm:key}}])
  ]) {
    const res = await serveBuildings(request(),key,origin,get)
    assert.equal(res.status,502)
    assert.equal(await res.text(),'')
    assert.equal(res.headers.get('cache-control'),'no-store')
  }
})

test('건물 서버 요청의 등록 도메인과 두 번째 호스팅의 응답 출처를 분리한다',async()=>{
  const host = 'https://shelter.test'
  const response = await serveBuildings(request(path,'GET',host),key,host,async (url,opts)=>{
    assert.equal(new URL(url).searchParams.get('domain'),origin)
    assert.equal(new Headers(opts.headers).has('referer'),false)
    return reply([feature],1)
  },origin)
  assert.equal(response.status,200)
  assert.equal(response.headers.get('access-control-allow-origin'),host)
})

test('건물 명칭·동 표시와 도로명주소를 조합하고 상세 호수와 비공개 속성은 전달하지 않는다',async()=>{
  const properties={...feature.properties,buld_nm_dc:' 101동 ',sido:'충청남도',sigungu:'천안시 서북구',
    gu:'서북구',rd_nm:'시험로',buld_no:31,ho:'123호'}
  const response=await serveBuildings(request(),key,origin,()=>reply([{...feature,properties}],1))
  const [building]=(await response.json()).buildings
  assert.deepEqual(building,{id:'1001',floors:8,polygons:[[ring]],name:'본관 101동',
    address:'충청남도 천안시 서북구 시험로 31'})
})
