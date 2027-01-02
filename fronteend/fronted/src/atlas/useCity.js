import {computed,ref,proxyRefs,shallowRef,onUnmounted,watch} from 'vue'
import {distance} from './locations.js'
import {readHourly} from './useHourly.js'
import {cityFrame,cityLayer,tripsFor} from './cityPlayback.js'
import {findPlan} from './cityPlans.js'
import {hazardRadius} from './cityHazard.js'
import {aiLabels,researchLayer} from './cityResearch.js'
import {activityLayer} from './map/activityHeat.js'
import {remainingPoints} from './cityActivity.js'

export function useCity(atlas) {
  const rows=shallowRef([])
  const result=shallowRef(null),status=ref('idle'),error=ref(''),choosing=ref('')
  const selected=ref(''),planId=ref('nsga'),metric=ref('all'),after=ref(true)
  const preview=ref(false),seconds=ref(0),running=ref(false),senior=ref(false)
  const placingKind=ref('fire'),detoursOnly=ref(false)
  let worker
  function stop() {
    preview.value=false
    running.value=false
    seconds.value=0
    senior.value=false
    detoursOnly.value=false
  }
  function run(options={}) {
    if(status.value==='loading') return
    error.value=''
    choosing.value=''
    stop()
    const before=!!result.value
    status.value='loading'
    async function compute() {
      if(!rows.value.length) {
        const grid=await readHourly('grid')
        const districts=Object.values(grid.regions).flatMap(r=>r.rows.filter(v=>
          v.code.length===10 || (v.code.length===8 && v.name.endsWith('동'))))
        if(districts.length!==179) throw Error('구역 경계를 확인할 수 없습니다.')
        rows.value=districts
      }
      worker??=new Worker(new URL('./cityWorker.js',import.meta.url),{type:'module'})
      const payload=JSON.parse(JSON.stringify(options))
      return new Promise((resolve,reject)=>{
        worker.onmessage=({data})=>data.error ? reject(Error(data.error)) : resolve(data.result)
        worker.onerror=()=>{worker.terminate();worker=null;reject(Error('보행망 계산을 다시 시도해 주세요.'))}
        worker.postMessage(payload)
      })
    }
    compute().then(data=>{
      result.value=data
      const heat=['population','change','remaining'].includes(metric.value)
      metric.value=!data.disaster && data.activity && options.activity && (options.activity!=='home'||heat) ?
        (heat && !(metric.value==='change'&&options.activity==='home') ? metric.value : 'population') : 'all'
      planId.value=data.settings.manual?'manual':data.robust&&(data.disaster||planId.value==='robust')?'robust':
        (data.ai && options.minutes && planId.value==='ai'?'ai':'nsga')
      after.value=true
      status.value='ready'
    }).catch(e=>{
      error.value=e.message
      status.value=before?'ready':'error'
    })
  }
  const plan=computed(()=>findPlan(result.value,planId.value))
  const current=computed(()=>rows.value.find(r=>r.code===selected.value))
  const frame=computed(()=>current.value ? [current.value] : rows.value)
  // 일시 정지와 직접 탐색 시에는 정확한 초를 표시하고 자동 재생 중에는 30초 단위로 집계한다.
  const heatSecond=computed(()=>running.value?Math.floor(seconds.value/30)*30:seconds.value)
  const layer=computed(()=>{
    if(!plan.value) return null
    const r=result.value
    if(r.activity && ['population','change','remaining'].includes(metric.value)) {
      const remaining=metric.value==='remaining'
      const t=remaining ? (preview.value ? heatSecond.value : 60*r.settings.minutes) : 0
      const points=remaining ? remainingPoints(r,plan.value,t,after.value,senior.value) : r.activity.points
      const layer=activityLayer(rows.value,points,metric.value,selected.value)
      if(remaining) layer.meta.title=(senior.value?'고령층 ':'')+'미도착 · '+Math.floor(t/60)+'분 '+(t%60)+'초'
      return layer
    }
    if(aiLabels[metric.value] && result.value.ai && !preview.value)
      return researchLayer(rows.value,result.value.ai,metric.value)
    return cityLayer(rows.value,plan.value,aiLabels[metric.value]?'all':metric.value,after.value)
  })
  const riskSecond=computed(()=>!preview.value ? end.value : running.value ? Math.floor(seconds.value/10)*10 : seconds.value)
  const disaster=computed(()=>result.value?.disaster ? {...result.value.disaster.overlay,seconds:riskSecond.value} : null)
  const hazard=computed(()=>{
    const settings=result.value?.settings
    if(settings?.bottleneck) return {...settings.bottleneck,kind:'congestion',maxRadius:settings.bottleneck.radius}
    if(!settings?.fire) return null
    const fire=settings.fire
    return {...fire,kind:fire.kind??'fire',radius:hazardRadius(fire,preview.value?seconds.value:0),
      maxRadius:hazardRadius(fire,settings.minutes*60)}
  })
  const sites=computed(()=>{
    const pins=after.value && plan.value ? plan.value.pins.map((p,i)=>({...p,
      id:'city-'+i,letter:String.fromCharCode(65+i),virtual:true,
      shift:plan.value.pins.reduce((offset,q)=>q.id!==p.id && distance(q,p)<1800 ?
        offset+(Math.sign(p.lon-q.lon)||Math.sign(p.lat-q.lat)) : offset,0)})) : []
    const existing=result.value?.settings.event?.outdoor ? result.value.sites.map(({id,name,lon,lat})=>({id,name,lon,lat}))
      : atlas.shelters.filter(s=>s.region==='34011'||s.region==='34012')
    return atlas.pinsVisible ? pins.concat(existing) : pins
  })
  const trips=computed(()=>preview.value && plan.value ?
    tripsFor(result.value,plan.value,selected.value,senior.value,detoursOnly.value) : [])
  const tracks=computed(()=>after.value ? trips.value : trips.value.filter(t=>!t.added))
  const playback=computed(()=>{
    const frame=cityFrame(trips.value,seconds.value,after.value)
    return {previous:frame.before,current:frame.total,dots:frame.dots}
  })
  const end=computed(()=>60*(result.value?.settings.minutes||10))
  function play(only=false) {
    detoursOnly.value=only
    if(only && metric.value==='remaining') metric.value='all'
    preview.value=true
    seconds.value=0
    running.value=true
  }
  function toggle() {
    if(seconds.value>=end.value) seconds.value=0
    running.value=!running.value
  }
  watch(running,(active,_,cleanup)=>{
    if(!active) return
    const timer=setInterval(()=>{
      seconds.value=Math.min(end.value,seconds.value+2)
      if(seconds.value===end.value) running.value=false
    },100)
    cleanup(()=>clearInterval(timer))
  })
  onUnmounted(()=>worker?.terminate())
  return proxyRefs({status,result,hazard,disaster,placingKind,detoursOnly,error,planId,metric,selected,after,choosing,plan,layer,sites,rows,
    frame,current,scope:'천안시',seconds,preview,running,seniorsOnly:senior,weighted:true,population:{timed:true},tracks,playback,end,stop,toggle,play,run,
    load:()=>run(result.value?.settings)})
}
