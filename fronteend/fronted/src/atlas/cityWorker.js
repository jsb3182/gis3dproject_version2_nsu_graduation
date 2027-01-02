import {loadCity} from './cityData.js'
import {computeCity} from './cityEngine.js'
import {analyzeCityAI,aiValidation} from './cityAI.js'

let graph,ai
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
    self.postMessage({result:computeCity(graph,data,ai)})
  } catch(error) {
    self.postMessage({error:graph ? error.message : '시 전체 보행망을 불러오지 못했습니다. 다시 시도해 주세요.'})
  }
}
