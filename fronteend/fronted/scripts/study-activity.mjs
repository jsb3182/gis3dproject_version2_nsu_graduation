// 동일한 조건에서 선택한 기본·강건 두 조합을 다섯 가지 수요로 교차 평가한다.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {activityScenarios,validateActivity} from '../src/atlas/cityActivity.js'
import {decodeCity} from '../src/atlas/cityData.js'
import {computeCity} from '../src/atlas/cityEngine.js'
import {tripsFor,cityFrame} from '../src/atlas/cityPlayback.js'

const dir=new URL('../../../.tmp/atlas-city/',import.meta.url)
const json=name=>JSON.parse(readFileSync(new URL(name+'.json',dir)))
const base=await decodeCity(json('city'))
const study=validateActivity(base,{...json('activity'),forecast:json('forecast')})
const summaries=[]
for(const percent of [5,10]) for(const weight of ['count','sqrt','equal']) for(const seed of [42,73,101]) {
  const scenarios=activityScenarios(base,study,{percent,weight})
  const r=computeCity(base,{seed},null,scenarios)
  const plans={}
  for(const id of ['nsga','robust']) {
    const p=r.plans.find(v=>v.id===id)
    plans[id]={sites:p.pins.map(pin=>pin.name),ids:p.ids}
    for(const row of r.robust.rows) {
      const s=scenarios.find(v=>v.id===row.id)
      // 독립 검산에서는 선정한 후보만 남긴 일반 엔진을 사용한다.
      const check=computeCity({...base,areas:s.areas,cells:s.cells,
        candidates:base.candidates.filter(v=>p.ids.includes(v.id))},{seed})
      const plan=check.plans.find(v=>v.id==='nsga')
      const {served,older,gain,saved,worstRate}=row[id]
      assert.deepEqual([check.before.served,plan.served,plan.older,plan.gain,plan.saved],[row.before,served,older,gain,saved])
      const rms=Math.sqrt(plan.areas.reduce((total,a)=>total+(a.people?(a.people-a.served)**2/a.people:0),0)/check.people)
      assert.ok(Math.abs(worstRate-rms)<1e-10)
      assert.equal(cityFrame(tripsFor(check,plan,'',false),600,true).total,served)
    }
  }
  const output={percent,weight,seed,plans,...r.robust}
  summaries.push(output)
  if(seed===42&&weight==='count') console.log(JSON.stringify(output))
}
writeFileSync(new URL('study-summary.json',dir),JSON.stringify(summaries))
console.log(summaries.length,'개 설정 · 2개 배치 · 5가지 수요 검산 완료')
