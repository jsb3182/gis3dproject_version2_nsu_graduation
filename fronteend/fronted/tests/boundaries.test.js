import {test} from 'node:test'
import assert from 'node:assert/strict'
import {serveBoundaries} from '../../../supabase/functions/atlas-boundaries/boundaries.mjs'

const origin='https://test.web.app'
const path='44131/ri/1?forceFunctionRegion=ap-northeast-2'
const request=(id=path,from=origin)=>new Request('https://api.test/atlas-boundaries/'+id,{headers:{origin:from}})
const dummy='service-test-key'
const valid={properties:{li_cd:'4413133021',full_nm:'충청남도 천안시 동남구 북면 연춘리'},
  geometry:{type:'Polygon',coordinates:[[[127,36],[127.1,36],[127,36.1],[127,36]]]}}
const ok=feature=>Response.json({response:{status:'OK',record:{total:1},result:{featureCollection:{features:[feature]}}}})

test('천안 경계는 고정된 구·레이어·페이지로 제한하고 원본 속성과 비밀값을 제거한다',async()=>{
  let calls=0
  const run=req=>serveBoundaries(req,dummy,origin,origin,async (url,options)=>{
    calls++
    const u=new URL(url)
    assert.equal(u.hostname,'api.vworld.kr')
    assert.equal(u.searchParams.get('attrFilter'),'li_cd:like:44131')
    assert.equal(u.searchParams.get('data'),'LT_C_ADRI_INFO')
    assert.equal(options.redirect,'error')
    return ok(valid)
  })
  for (const bad of [path.replace('44131','44150'),path.replace('ri','extra'),path+'&key=x',path.replace('/1?','/21?')]) {
    assert.equal((await run(request(bad))).status,400)
  }
  assert.equal((await run(request(path,'https://not-allowed.test'))).status,403)
  assert.equal(calls,0)
  const {items}=await (await run(request())).json()
  assert.deepEqual(items,[{code:valid.properties.li_cd,name:valid.properties.full_nm,polygons:[valid.geometry.coordinates]}])
  for (const props of [{li_cd:'4413333021'},{full_nm:dummy}]) {
    const res=await serveBoundaries(request(),dummy,origin,origin,async()=>ok({...valid,properties:{...valid.properties,...props}}))
    assert.equal(res.status,502)
    assert.equal(await res.text(),'')
  }
})
