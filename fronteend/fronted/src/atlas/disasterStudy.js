import {gap} from './cityHazard.js'
import {makeDisasters} from './disasterModel.js'
import {computeCity} from './cityEngine.js'

export const exampleEvent={kind:'quake',secondary:'fire',lon:127.138,lat:36.831,weather:'mild',
  intensity:2,lag:60,strict:false,compare:true,outdoor:false}

// 공공 목록에는 면적만 있고 정원이 없다. 도달 가능성의 상한 실험에서만 정원 제약을 풀어 둔다.
export function prepareVenues(data,graph,event) {
  if(!event.outdoor) return graph
  if(event.strict||![event.kind,event.secondary].includes('quake')) throw Error('지진을 포함할 때만 옥외 도달성 비교를 선택하세요.')
  const {nodes}=graph
  const capacity=graph.cells.reduce((n,c)=>n+c.people,0)
  const sites=data.outdoor.sites.map((row,i)=>{
    let node=-1,access=Infinity
    for(let k=0;k<nodes.length;k+=2) {
      const lon=127+nodes[k]/1e6,lat=36+nodes[k+1]/1e6
      if(Math.abs(lon-row.lon)>.0012||Math.abs(lat-row.lat)>.001) continue
      const distance=gap({lon,lat},row)
      if(distance<=100 && distance<access) {node=k/2; access=distance}
    }
    return {...row,id:'outdoor-'+i,node,access:node<0?0:access,capacity}
  })
  const candidates=graph.candidates.filter(p=>sites.every(s=>gap(p,s)>=300))
  return {...graph,sites,candidates}
}

export function studyDisaster(data,graph,options,ai=null) {
  const settings={...options,fire:null,bottleneck:null,robust:false}
  const {event}=settings
  const active=prepareVenues(data,graph,event)
  const model=makeDisasters(data,active,event,settings.minutes*60)
  const result=computeCity(active,settings,event.outdoor?null:ai,null,model.events)
  Object.assign(result.disaster,{overlay:model.overlay,weather:model.weather,
    linked:active.sites.filter(s=>s.node>=0).length})
  return result
}
