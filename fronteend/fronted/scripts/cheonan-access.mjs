// 연구 보고서에 웹 지도와 같은 집계 결과를 전달한다. 외부 조회나 파일 업로드는 없다.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { prepareHourly } from '../src/atlas/hourly.js'
import { accessCsv, accessSeries, speeds, accessBuckets } from '../src/atlas/roadAccess.js'
import { noData } from '../src/atlas/districts.js'

const json=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'))
const assets='../../../supabase/functions/atlas-hourly/assets/'
const {rows,districts,codes}=prepareHourly(json(assets+'grid.json'),json(assets+'roads.json'),
  json('../public/data/shelters.json'))
const series=accessSeries(rows,4)
const counts=records=>Object.fromEntries(records.map(r=>[r.minutes,r.sum]))
const paths=rows.flatMap(r=>r.points).reduce((n,p)=>n+p.paths.length,0)
const groups=districts.map(g=>{
  const local=rows.filter(r=>r.zone===g.zone)
  return {name:g.name,sites:local.reduce((n,r)=>n+r.sites.length,0),totals:counts(accessSeries(local,4))}
})
const areas=rows.map((r,i)=>({
  district:r.district,name:r.name,code:r.code,polygons:r.polygons,
  records:Object.fromEntries(series.map(({minutes,areas})=>{
    const {n,within,single,multiple,missing,longer,rate,color}=areas[i]
    assert.equal(n,single+multiple+missing+longer)
    return [minutes,{n,within,single,multiple,missing,longer,rate,color}]
  }))
}))
// 본문 사례와 해석은 아래 자료판을 기준으로 한다. 자료 교체 시 본문도 재검토한다.
assert.deepEqual([areas.length,codes.size,paths,groups.reduce((n,g)=>n+g.sites,0)],[179,2552,1488,130])
assert.deepEqual(series.map(r=>r.sum.within),[39,119,205,265])
const sensitivity=Object.fromEntries(speeds.map(speed=>[speed,counts(accessSeries(rows,speed))]))
process.stdout.write(JSON.stringify({areas,groups,paths,sensitivity,csv:accessCsv(series),
  colors:[...accessBuckets.map(b=>b.color),noData]}))
