import {localMaps} from '../../../supabase/functions/atlas-hourly/maps.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {hourlyAPI} from '../../../supabase/functions/atlas-hourly/api.mjs'

const grid={size:500,codes:{a:['X','Y']},regions:{a:{rows:[{code:'44131',name:'동남구'}]}}}
const roads={regions:{a:[[1,2,[]],[3,4,[['station',100,[]]]]]}}
const serve=(hours={})=>hourlyAPI(grid,roads,async()=>({unit:'grid',state:Object.keys(hours).length?'available':'empty',source:null,hours}))
const req=(p,method='GET',origin='http://127.0.0.1:5173')=>
  new Request('https://test.invalid/functions/v1/atlas-hourly/'+p,{method,headers:{origin}})

test('상주인구 분석은 시간대별 피드와 독립된 읽기 전용 응답이다',async()=>{
  const model={registration:'2026-11-30',areas:{},plans:{}}
  const api=hourlyAPI(grid,roads,()=>assert.fail('시간대별 자료 요청 금지'),undefined,null,model)
  assert.deepEqual(await (await api(req('residents?forceFunctionRegion=ap-northeast-2'))).json(),model)
  assert.equal((await serve()(req('residents'))).status,404)
  assert.equal((await api(req('residents','POST'))).status,405)
  assert.equal((await api(req('residents?year=2025'))).status,400)
  assert.equal((await api(req('residents','GET','https://test.invalid'))).status,403)
})

test('건물·화재·경사 통합안과 기존 상주인구 결과를 서로 덮어쓰지 않는다',async()=>{
  const flat={version:1}, relief={version:2,speeds:[4/3.6,.85]}
  const api=hourlyAPI(grid,roads,()=>assert.fail('관측 요청 금지'),undefined,null,flat,relief)
  assert.deepEqual(await (await api(req('relief?forceFunctionRegion=ap-northeast-2'))).json(),relief)
  assert.deepEqual(await (await api(req('residents'))).json(),flat)
  assert.equal((await serve()(req('relief'))).status,404)
  assert.equal((await api(req('relief','POST'))).status,405)
  assert.equal((await api(req('relief?file=ledger'))).status,400)
  assert.equal((await api(req('relief','GET','https://test.invalid'))).status,403)
})

test('공개 관측 자료가 없을 때 시간별 0명이나 임의 인원을 반환하지 않는다',async()=>{
  const api=serve()
  const info=await (await api(req('status'))).json()
  assert.equal(info.status,'no_observations')
  assert.deepEqual(info.stamps,[])
  assert.equal(info.coverage[0].grids,2)
  assert.equal(info.coverage[0].connected,1)
  assert.equal((await api(req('hours/2025-01-01/09'))).status,404)
  assert.deepEqual(await (await api(req('grid'))).json(),grid)
  assert.deepEqual(await (await api(req('roads?forceFunctionRegion=ap-northeast-2'))).json(),roads)
})

test('정확한 시각만 조회하고 쓰기·추가 쿼리·허용하지 않은 출처를 거부한다',async()=>{
  const api=serve({'2025-01-01T09':{X:0}})
  const response=await api(req('hours/2025-01-01/09'))
  assert.deepEqual((await response.json()).counts,{X:0})
  assert.equal(response.headers.get('Access-Control-Allow-Origin'),'http://127.0.0.1:5173')
  assert.equal((await api(req('grid','POST'))).status,405)
  assert.equal((await api(req('grid','OPTIONS'))).status,204)
  assert.equal((await api(req('grid','GET','https://other.example'))).status,403)
  assert.equal((await api(req('hours/2025-01-01/24'))).status,404)
  assert.equal((await api(req('grid?url=x'))).status,400)
})

test('로컬 지도는 허용된 출처와 기존 지도별 경로 검사만 통과한다', async()=>{
  const maps=localMaps(undefined,undefined)
  assert.equal(maps(req('grid')),null)
  assert.equal(maps(req('atlas-vworld/Base/10/873/398','GET','https://other.example')).status,403)
  assert.equal((await maps(req('atlas-vworld3d/bootstrap','OPTIONS'))).status,204)
  assert.equal((await maps(req('atlas-vworld3d/bootstrap','POST'))).status,405)
  assert.equal((await maps(req('atlas-vworld3d/bootstrap?x=1'))).status,400)
  assert.equal((await maps(req('atlas-vworld3d/bootstrap'))).status,503)
  assert.equal((await maps(req('atlas-buildings/16/55913/25549','OPTIONS'))).status,204)
})

test('게시한 지도는 시간 집계만 읽고 로컬 지도용 경로는 사용할 수 없다',async()=>{
  const host='https://shelter-atlas-jsb3182.web.app'
  const api=hourlyAPI(grid,roads,async()=>({state:'unconfigured',hours:{}}),host)
  for (const path of ['grid','roads','latest','status']) {
    const response=await api(req(path,'GET',host))
    assert.equal(response.status,200)
    assert.equal(response.headers.get('Access-Control-Allow-Origin'),host)
    assert.equal((await api(req(path,'OPTIONS',host))).status,204)
    assert.equal((await api(req(path,'POST',host))).status,405)
  }
  for (const bad of [host+'.test','https://other.web.app','https://jsb3182.github.io','null','']) {
    assert.equal((await api(req('latest','GET',bad))).status,403)
  }
  assert.equal((await serve()(req('latest','GET',host))).status,403)
  assert.equal(localMaps()(req('atlas-vworld3d/bootstrap','GET',host)).status,403)
})

test('입지 분석은 원시 도로망과 관측 조회를 거치지 않고 전처리한 결과만 읽는다',async()=>{
  const model={version:1,selected:[9],proposals:[]}
  const api=hourlyAPI(grid,roads,()=>assert.fail('관측 요청 금지'),undefined,model)
  assert.deepEqual(await (await api(req('siting?forceFunctionRegion=ap-northeast-2'))).json(),model)
  assert.equal((await api(req('siting','POST'))).status,405)
  assert.equal((await api(req('siting?key=1'))).status,400)
  assert.equal((await api(req('siting','GET','https://other.example'))).status,403)
  assert.equal((await serve()(req('siting'))).status,404)
})
