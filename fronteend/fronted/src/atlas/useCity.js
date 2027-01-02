import {computed,ref,proxyRefs,shallowRef,onUnmounted,watch} from 'vue'
import {distance} from './locations.js'
import {readHourly} from './useHourly.js'
import {cityFrame,cityLayer,tripsFor} from './cityPlayback.js'
import {findPlan} from './cityPlans.js'

export function useCity(atlas) {
  const rows=shallowRef([])
  const result=shallowRef(null),status=ref('idle'),error=ref(''),choosing=ref('')
  const selected=ref(''),planId=ref('nsga'),metric=ref('all'),after=ref(true)
  const preview=ref(false),seconds=ref(0),running=ref(false),senior=ref(false)
  let worker
  function stop() {
    preview.value=false
    running.value=false
    seconds.value=0
    senior.value=false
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
      metric.value='all'
      planId.value=data.settings.manual?'manual':'nsga'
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
  const layer=computed(()=>plan.value ? cityLayer(rows.value,plan.value,metric.value,after.value) : null)
  const sites=computed(()=>{
    const pins=after.value && plan.value ? plan.value.pins.map((p,i)=>({...p,
      id:'city-'+i,letter:String.fromCharCode(65+i),virtual:true,
      shift:plan.value.pins.reduce((offset,q)=>q.id!==p.id && distance(q,p)<1800 ?
        offset+(Math.sign(p.lon-q.lon)||Math.sign(p.lat-q.lat)) : offset,0)})) : []
    return atlas.pinsVisible ? pins.concat(atlas.shelters.filter(s=>s.region==='34011'||s.region==='34012')) : pins
  })
  const trips=computed(()=>preview.value && plan.value ?
    tripsFor(result.value,plan.value,selected.value,senior.value) : [])
  const tracks=computed(()=>after.value ? trips.value : trips.value.filter(t=>!t.added))
  const playback=computed(()=>{
    const frame=cityFrame(trips.value,seconds.value,after.value)
    return {previous:frame.before,current:frame.total,dots:frame.dots}
  })
  const end=computed(()=>60*(result.value?.settings.minutes||10))
  function play() {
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
  return proxyRefs({status,result,error,planId,metric,selected,after,choosing,plan,layer,sites,rows,
    frame,current,scope:'천안시',seconds,preview,running,seniorsOnly:senior,weighted:true,population:{timed:true},tracks,playback,end,stop,toggle,play,run,
    load:()=>run(result.value?.settings)})
}
