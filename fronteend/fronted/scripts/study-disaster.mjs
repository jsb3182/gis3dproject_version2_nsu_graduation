// 저장소 루트에서 node fronteend/fronted/scripts/study-disaster.mjs
import {readFileSync,writeFileSync} from 'node:fs'
import {decodeCity} from '../src/atlas/cityData.js'
import {decodeDisaster,risks} from '../src/atlas/disasterData.js'
import {studyDisaster,exampleEvent} from '../src/atlas/disasterStudy.js'
import {routeImpact} from '../src/atlas/cityResearch.js'
import {presets} from '../src/atlas/cityEngine.js'

const root='.tmp/atlas-city/'
const read=k=>JSON.parse(readFileSync(root+k+'.json'))
const data=decodeDisaster({...read('terrain-all'),outdoor:read('outdoor'),weather:read('weather')})
const graph=await decodeCity(read('city'))
const rows=[]
const single=Object.keys(risks).map(kind=>({...exampleEvent,kind,secondary:'',
  weather:({flood:'rain',slide:'rain',wildfire:'dry'})[kind]??'mild'}))
for(const event of [...single,exampleEvent,{...exampleEvent,secondary:'',outdoor:true}]) {
  const r=studyDisaster(data,graph,{...presets,event})
  const {overlay,weather,excludedIds,...impact}=r.disaster
  function plan(id) {
    const p=r.plans.find(s=>s.id===id)
    return {served:p.served,older:p.older,gain:p.gain,sites:p.pins.map(t=>[t.id,t.name,t.assigned]),
      ...routeImpact(r,p)}
  }
  const row={event,weather,...impact,excludedCount:excludedIds.length,initialBlocked:r.initialBlocked,
    blocked:r.blocked,bottleneckLinks:r.bottleneckLinks,eligible:r.eligible,
    layers:overlay.layers.map(({kind,start,count,clipped})=>({kind,start,count,clipped})),
    before:r.before.served,beforeOlder:r.before.older,nsga:plan('nsga'),robust:plan('robust'),comparison:r.robust}
  rows.push(row)
  console.log(impact.id,impact.linked,row.before,row.nsga.served,row.robust.served,impact.isolated)
}
writeFileSync(root+'disaster-summary.json',JSON.stringify({settings:presets,people:667381,older:107663,rows},null,2)+'\n')
