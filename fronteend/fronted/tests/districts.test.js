import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {simulate} from '../src/atlas/simulation.js'
import {attachRoads} from '../src/atlas/roads.js'
import {validateDistricts,districtRows,classify,atLevel,noData,totals,districtCSV} from '../src/atlas/districts.js'

test('격자가 없는 구역과 미배정 인원이 0인 구역을 구분하고 분모가 없는 지표는 비운다',()=>{
  const rows=[{...totals([{area:1,count:2,capacity:30}]),points:[],name:'=외부'},
    {...totals([{area:2,n:1,demand:20,assigned:20,minutes:90}]),points:[{population:20,served:20}],name:'동'}]
  const layer=classify(rows,'heat')
  assert.deepEqual(layer.areas.map(a=>a.value),[0,null])
  assert.equal(layer.areas[1].color,noData)
  assert.equal(layer.areas[1].walking,null)
  assert.equal(layer.summary.walking,4.5)
  assert.equal(layer.summary.rate,100)
  assert.equal(layer.summary.density,10)
  assert.equal(layer.hot.length,0)
  const csv=districtCSV(layer,{},'미적용')
  assert.ok(csv.includes('"\u0027=외부"'))
  assert.equal(csv.split('\r\n').length,3)
})

const file=name=>new URL('../public/data/'+name+'.json',import.meta.url)
const get=name=>JSON.parse(readFileSync(file(name)))
const skip=process.env.ATLAS_REQUIRE_BOUNDARIES!=='1' && !existsSync(file('cheonan'))
test('천안시 2개 구, 43개 읍면동, 148개 리와 31개 동의 인구·배정·정원 합계가 같다',{skip},()=>{
  const sites=get('shelters')
  const regions=attachRoads(get('simulation').regions,get('road-routes'))
  const geo=validateDistricts(get('cheonan'),regions,sites)
  for(const minutes of [5,10,20]) {
    const comparisons=['34011','34012'].map(key=>({key,stats:simulate(regions[key],
      sites.filter(s=>s.region===key),{minutes})}))
    const rows=districtRows(geo,comparisons,sites)
    const layers=['gu','town','leaf'].map(k=>classify(rows.filter(r=>atLevel(r,k)),'heat'))
    const [gu,,leaf]=layers
    assert.deepEqual(layers.map(l=>l.areas.length),[2,43,179])
    assert.equal(leaf.areas.filter(r=>r.code.length===10).length,148)
    assert.equal(leaf.areas.filter(r=>r.n===0).length,69)
    for(const {summary,hot} of layers) {
      assert.equal(summary.count,130)
      assert.equal(summary.n,873)
      assert.equal(new Set(hot).size,hot.length)
      assert.equal(hot.reduce((sum,c)=>sum+c.population-c.served,0),summary.missing)
      for(const key of ['capacity','assigned','demand','missing','rate']) assert.equal(summary[key],gu.summary[key])
    }
  }
  const zone=geo.regions['34011']
  zone.rows.find(r=>atLevel(r,'leaf')).cells.push(0)
  assert.throws(()=>validateDistricts(geo,regions,sites),/소속/)
  zone.grid[0][0]+=1
  assert.throws(()=>validateDistricts(geo,regions,sites),/불일치/)
})
