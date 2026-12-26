// 입지 연구용 집계표와 경로 도식을 만든다. 외부 API와 실시간 관측에 의존하지 않는다.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {prepareHourly} from '../src/atlas/hourly.js'
import {prepareSiting, compareSiting, comparisonCsv, comparisonFrame,
  comparisonMap, comparisonRoutes, palette} from '../src/atlas/siting.js'

const json=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'))
const assets='../../../supabase/functions/atlas-hourly/assets/'
const sites=json('../public/data/shelters.json')
const {rows}=prepareHourly(json(assets+'grid.json'),json(assets+'roads.json'),sites)
const study=prepareSiting(rows,json(assets+'siting.json'),sites)
const max=compareSiting(study,'selected'), spread=compareSiting(study,'spread')
const before= comparisonMap(max,false), after=comparisonMap(max,true)
const areas=max.areas.map((r,i)=>({
  name:r.name,district:r.district,polygons:r.polygons,total:r.total,before:r.before,
  gain:r.gain,spread:spread.areas[i].gain,local:r.localGain,eligible:r.eligible,
  records:{old:{color:before.areas[i].color},next:{color:after.areas[i].color}}
}))

function summary(result) {
  const routes=comparisonRoutes(study,result)
  const timeline=[2,4,6,8,10].map(m=>{
    const {previous,current}=comparisonFrame(routes,m*60,true)
    return [m,previous,current]
  })
  const pins=result.pins.map(({id,letter,area,district,lon,lat,gain,benefits})=>({
    letter,area,district,lon,lat,gain,benefits:[...benefits],
    lines:comparisonRoutes(study,result,id).map(r=>r.after.track.coords)
  }))
  return {pins,timeline}
}
// 본문에 인용된 기준 자료의 변경이 있으면 재검토한다.
assert.deepEqual([max.areas.length,max.n,max.zero,max.before,max.after,spread.after],[148,2218,131,27,41,40])
assert.deepEqual([max.restored,spread.restored,study.model.eligible],[9,10,1993])
assert.equal(areas.filter(r=>!r.eligible).length,26)
assert.deepEqual([max,spread].map(r=>r.pins.map(p=>p.area)),[
  ['목천읍 서리','성환읍 복모리','성환읍 복모리'],['목천읍 서리','직산읍 자은가리','성환읍 복모리']])
process.stdout.write(JSON.stringify({areas,max:summary(max),spread:summary(spread),palette,csv:comparisonCsv(study)}))
