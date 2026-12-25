import assert from 'node:assert/strict'
import test from 'node:test'
import {indexSubcells} from '../../../supabase/functions/atlas-hourly/subcells.mjs'
import {createFeed, readConfig} from '../../../supabase/functions/atlas-hourly/feed.mjs'
import {hourlyAPI} from '../../../supabase/functions/atlas-hourly/api.mjs'
import {hourlyLayer, observedScenario} from '../src/atlas/hourly.js'
import {BASE} from '../src/atlas/simulation.js'

const parent='가가00a00b', date='2025-01-01'
const children=Array.from({length:25},(_,i)=>'가가00'+Math.floor(i/5)+'00'+(5+i%5))
const spatial={size:500,crs:'EPSG:5179',codes:{z:[parent]},regions:{z:{rows:[{code:'44131',name:'동남구'}]}}}
const grid={...spatial,subcells:indexSubcells(spatial,{[parent]:children})}
const roads={regions:{z:[[0,0,[]]]}}
const config={url:'https://data.example.go.kr/hourly',source:'검증 전용',unit:'grid',sourceSize:100,exclusive:true}
const rows=children.map((GRID_CD,i)=>({GRID_CD,date,hour:8,population:i}))
const day=rows.map(({GRID_CD})=>({GRID_CD,date,population:Array(24).fill(1)}))
const feed=(data,settings=config,now='2025-01-01T15:00Z')=>createFeed(
  grid,JSON.stringify(settings),null,async()=>Response.json({data}),()=>Date.parse(now))
const req=path=>new Request('https://test.invalid/atlas-hourly/'+path)

test('검증된 대응표와 시간별 중복 없는 통계만 사용한다',()=>{
  for(const codes of [children.slice(1),children.map(()=>children[0]),children.map(c=>c.replace('가','나'))]) {
    assert.throws(()=>indexSubcells(spatial,{[parent]:codes}))
  }
  for(const change of [{exclusive:false},{unit:'area'},{sourceSize:50},{layout:'monthly'}]) {
    assert.throws(()=>readConfig(JSON.stringify({...config,...change})))
  }
})

test('25개 관측을 합산해 500m 히트맵과 동일한 인원을 도로로 배정하며 하위 격자는 노출하지 않는다',async()=>{
  const api=hourlyAPI(grid,roads,feed(rows))
  const result=await (await api(req('latest'))).json()
  assert.deepEqual(result.subgrid,{size:100,count:25,perCell:25})
  assert.equal(result.sourceSize,100)
  assert.deepEqual(result.hours,{[date+'T08']:{[parent]:300}})
  assert.deepEqual(await (await api(req('grid'))).json(),spatial)
  const counts=(await (await api(req('hours/'+date+'/08'))).json()).counts
  const site={id:'s',lon:127.13,lat:36.81,capacity:180,region:'z'}
  const point={code:parent,lon:127.128,lat:36.81,zone:'z',paths:[['s',180,[[127.128,36.81],[127.13,36.81]]]]}
  const layer=hourlyLayer([{points:[point]}],counts,300)
  assert.equal(layer.hot[0].heatWeight,300)
  const r=observedScenario([point],counts,[site],BASE)
  assert.deepEqual([r.total,r.assigned,r.unassigned,r.tracks.length],[300,180,120,1])
})

test('누락된 하위 격자의 합계는 비우고 실제 0명만 0명으로 처리한다',async()=>{
  for(const data of [rows.slice(1),[...rows.slice(1),{...rows[0],population:null}]]) {
    const result=await feed(data)()
    assert.equal(result.state,'empty')
    assert.equal(result.incomplete,1)
    assert.deepEqual(result.hours,{})
  }
  const result=await feed(rows.map(r=>({...r,population:0})))()
  assert.equal(result.hours[date+'T08'][parent],0)
  for(const bad of [rows[0],{...rows[0],GRID_CD:'다른지역'},{...rows[0],date:'2025-02-30'},
    {...rows[0],hour:24},{...rows[0],population:-1},{...rows[0],population:0.5}]) {
    const data=bad===rows[0] ? rows : rows.slice(1)
    assert.equal((await feed([...data,bad])()).state,'unavailable')
  }
})

test('일 단위 24개 열의 미관측과 미래 시각을 구분하며 한 시각의 누락이 나머지 시각에 영향을 주지 않는다',async()=>{
  const daily={...config,layout:'daily'}
  const data=structuredClone(day)
  data[0].population[2]=null
  const result=await feed(data,daily)()
  assert.equal(result.incomplete,1)
  assert.equal(Object.keys(result.hours).length,23)
  assert.equal(result.hours[date+'T02'],undefined)
  assert.equal(result.hours[date+'T23'][parent],25)
  const midnight='2024-12-31T15:10Z'
  assert.equal((await feed(day,daily,midnight)()).state,'unavailable')
  assert.equal((await feed(day.map(r=>({...r,population:[1]})),daily)()).state,'unavailable')
  const partial=data.map(r=>({...r,population:[0,...Array(23).fill(null)]}))
  assert.deepEqual((await feed(partial,daily,midnight)()).hours,{[date+'T00']:{[parent]:0}})
})
