import {loadCity} from './cityData.js'
import {computeCity} from './cityEngine.js'
import {analyzeCityAI,aiValidation} from './cityAI.js'
import {loadActivity,activityScenarios,activitySummary} from './cityActivity.js'

import {loadDisaster} from './disasterData.js'
import {studyDisaster} from './disasterStudy.js'

let graph,ai,study,terrain
self.onmessage=async ({data})=>{
  try {
    graph??=await loadCity()
    // 모형은 기본 10분 도달성만 보며 같은 워커에서 재사용한다. 모형 실패가 기존 지도를 막지 않는다.
    if(!ai) {
      try {
        ai={...analyzeCityAI(graph),validation:aiValidation}
      } catch {
        ai=null
      }
    }
    // 보조 자료에 장애가 있어도 기본 보행망 계산을 유지한다.
    const settings={activity:'home',percent:5,weight:'count',connected:false,robust:false,event:null,...data}
    if(!study) {
      try { study=await loadActivity(graph) }
      catch {
        if(settings.activity!=='home'||settings.robust) throw Error('용도별 집계를 불러오지 못했습니다. 다시 시도해 주세요.')
      }
    }
    const scenarios=study ? activityScenarios(graph,study,settings) : null
    const current=scenarios?.find(s=>s.id===settings.activity)
    const active=current ? {...graph,cells:current.cells,areas:current.areas} : graph
    const result=settings.event
      ? studyDisaster(terrain??=await loadDisaster(),active,settings,ai)
      : computeCity(active,settings,ai,settings.robust ? scenarios : null)
    if(current) result.activity=activitySummary(graph,study,current)
    self.postMessage({result})
  } catch(error) {
    self.postMessage({error:graph ? error.message : '시 전체 보행망을 불러오지 못했습니다. 다시 시도해 주세요.'})
  }
}
