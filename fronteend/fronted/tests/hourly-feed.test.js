import test from 'node:test'
import assert from 'node:assert/strict'
import { aggregate, createFeed, readConfig } from '../../../supabase/functions/atlas-hourly/feed.mjs'
import { hourlyAPI } from '../../../supabase/functions/atlas-hourly/api.mjs'

const grid={size:500,crs:'EPSG:5179',codes:{one:['A','B']},regions:{one:{rows:[
  {code:'44131',name:'동남구'},{code:'44131123',name:'검증읍'},
  {code:'4413112301',name:'검증읍 가리'},{code:'44131101',name:'대흥동'}
]}}}
const roads={regions:{one:[[1,1,[]],[2,2,[]]]}}
const config={url:'https://data.example.go.kr/hourly',source:'검증 자료',unit:'grid'}
const env=JSON.stringify(config)
const row={date:'2026-01-01',hour:0,GRID_CD:'A',population:0}
const now=Date.parse('2025-12-31T15:30Z')
const serve=feed=>hourlyAPI(grid,roads,feed)
const req=(p='latest')=>new Request('https://test.invalid/atlas-hourly/'+p)
const answer=data=>Response.json({data})
const good=()=>answer([row,{...row,GRID_CD:'B',population:null}])

test('미연결 상태에서는 외부 요청과 임의 추정 없이 빈 시각 목록을 표시한다',async()=>{
  const api=serve(createFeed(grid,undefined,undefined,()=>assert.fail()))
  const info=await (await api(req())).json()
  assert.equal(info.state,'unconfigured')
  assert.equal(info.status,'no_observations')
  assert.deepEqual(info.hours,{})
  assert.equal((await api(req('hours/2026-01-01/00'))).status,404)
})
test('같은 작업자의 동시 요청을 합치고 날짜가 같은 값도 재조회 시 수정한다',async()=>{
  let requests=0, time=now
  const api=serve(createFeed(grid,env,'test',async (url,opts)=>{
    assert.equal(url,config.url)
    assert.equal(opts.redirect,'error')
    assert.equal(opts.headers.Authorization,'Bearer test')
    return ++requests===1 ? good() : answer([{...row,population:'12'}])
  },()=>time))
  await api(req('grid'))
  await api(req('latest?provider=any'))
  assert.equal(requests,0)
  const [one,two]=await Promise.all([api(req('status')),api(req())])
  assert.equal((await one.json()).state,'available')
  assert.deepEqual((await two.json()).hours,{'2026-01-01T00':{A:0}})
  assert.equal(requests,1)
  time+=600001
  const record=await (await api(req('hours/2026-01-01/00'))).json()
  assert.deepEqual(record.counts,{A:12})
  assert.equal(requests,2)
})
test('지역 코드와 제공처 열 이름을 검증하고 시군구나 읍면 합계는 수요로 변환하지 않는다',()=>{
  const settings=readConfig(JSON.stringify({...config,unit:'area',fields:{code:'법정코드',population:'인구수'}}))
  const value={date:row.date,hour:'00',법정코드:'4413110100',인구수:'3'}
  assert.deepEqual(aggregate([value,{...value,법정코드:'4413112301'}],settings,grid,now),
    {'2026-01-01T00':{'44131101':3,'4413112301':3}})
  for(const code of ['44131','44131123','4413112300']) {
    assert.throws(()=>aggregate([{...value,법정코드:code}],settings,grid,now))
  }
})
test('미래·중복·타지역·오류값이 섞인 응답 전체를 차단한다',()=>{
  for (const change of [{},{hour:'00'},{hour:1},{hour:null},{date:'2025-02-29'},{GRID_CD:'Z'},
    {GRID_CD:'B',population:-1},{GRID_CD:'B',population:1.3},{GRID_CD:'B',population:false}]) {
    assert.throws(()=>aggregate([row,{...row,...change}],readConfig(env),grid,now))
  }
})
test('공공데이터포털 목록의 페이지 정보와 내려온 전체 행 수를 대조한다',async()=>{
  const settings=JSON.stringify({...config,url:'https://api.odcloud.kr/api/test'})
  const feed=createFeed(grid,settings,'test',async url=>{
    const query=new URL(url).searchParams
    assert.equal(query.get('page'),'1')
    assert.equal(query.get('serviceKey'),'test')
    return Response.json({page:1,currentCount:1,totalCount:1,data:[row]})
  },()=>now)
  assert.equal((await feed()).state,'available')
  const missing=await createFeed(grid,settings,undefined,async()=>Response.json({
    page:1,currentCount:1,totalCount:2,data:[row]
  }),()=>now)()
  assert.equal(missing.state,'unavailable')
})
test('연결 오류에 이전 결과·내부 주소·키·제공처 응답을 노출하지 않는다',async()=>{
  for(const url of ['http://data.example.go.kr/path','https://localhost/','https://api.odcloud.kr.example.net',
    'https://data.example.go.kr:9999/','https://data.example.go.kr/path?key=test']) {
    assert.throws(()=>readConfig(JSON.stringify({...config,url})))
  }
  let time=now
  const api=serve(createFeed(grid,env,'private',async()=>{
    if (time===now) return good()
    throw Error('private')
  },()=>time))
  assert.equal((await (await api(req())).json()).state,'available')
  time+=600001
  const data=await (await api(req())).json()
  assert.equal(data.state,'unavailable')
  assert.deepEqual(data.hours,{})
  assert.doesNotMatch(JSON.stringify(data),/example|private/)
  assert.equal((await api(req('hours/2026-01-01/00'))).status,503)
})
