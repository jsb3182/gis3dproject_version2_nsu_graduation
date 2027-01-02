import {loadCity} from './cityData.js'
import {computeCity} from './cityEngine.js'

let graph
self.onmessage=async ({data})=>{
  try {
    graph??=await loadCity()
    self.postMessage({result:computeCity(graph,data)})
  } catch(error) {
    self.postMessage({error:graph ? error.message : '시 전체 보행망을 불러오지 못했습니다. 다시 시도해 주세요.'})
  }
}
