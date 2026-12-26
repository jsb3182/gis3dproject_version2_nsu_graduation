import { PROJECT, HOST } from './endpoints.js'
import { computed, ref, shallowRef, proxyRefs, watch } from 'vue'
import { accessLayer, accessRoute, accessSeries } from './roadAccess.js'
import { along } from './roads.js'
import { frame, movementFrame } from './simulation.js'
import { prepareHourly, validateSnapshot, hourlyLayer, observedScenario,
  clockHours, countScope, roadPreview } from './hourly.js'

export const HOURLY_API=PROJECT+'/functions/v1/atlas-hourly'
export const localOrigin=origin=>/^http:\/\/(?:127\.0\.0\.1|localhost):(?:5173|4173|5397)$/.test(origin)
export const hourlyOrigin=origin=>origin===HOST || localOrigin(origin)

export async function readHourly(path) {
  const res=await fetch(HOURLY_API+'/'+path+'?forceFunctionRegion=ap-northeast-2',
    {credentials:'omit',signal:AbortSignal.timeout(25000)})
  if (!res.ok) throw Error('자료 조회 오류')
  return res.json()
}

export function useHourly(a,request=readHourly) {
  const status=ref('idle'), catalog=shallowRef(null), manifest=shallowRef(null)
  const gu=ref(''), selected=ref(''), preview=ref(false)
  const day=shallowRef({}), date=ref(''), hour=ref('')
  const reading=ref(false), error=ref('')
  const dates=computed(()=>[...new Set((manifest.value?.stamps || []).map(t=>t.slice(0,10)))].reverse())
  const source=computed(()=>manifest.value?.source)
  const areaOnly=computed(()=>manifest.value?.unit==='area')
  const state=computed(()=>manifest.value?.state || 'loading')
  const checkedAt=computed(()=>manifest.value?.checkedAt)
  function selectDate(value,requested=hour.value) {
    date.value=value
    preview.value=false
    const entries=Object.entries(manifest.value.hours).filter(([stamp])=>stamp.startsWith(value+'T'))
    day.value=Object.fromEntries(entries.map(([stamp,counts])=>[stamp.slice(11),counts]))
    hour.value=day.value[requested] ? requested : clockHours.filter(h=>day.value[h]).at(-1) || ''
  }

  async function refresh() {
    if (!catalog.value || reading.value) return
    reading.value=true
    error.value=''
    try {
      const next=validateSnapshot(await request('latest'),catalog.value)
      const old=manifest.value
      const previous=date.value+'T'+hour.value
      const follow=!old || old.stamps.at(-1)===previous || !next.stamps.includes(previous)
      const target=follow ? next.stamps.at(-1) : previous
      // 조회 시각만 바뀌면 재생과 카메라를 그대로 유지한다.
      const changed=!old || old.unit!==next.unit || JSON.stringify(old.hours)!==JSON.stringify(next.hours)
      manifest.value=next
      if (changed) selectDate(target?.slice(0,10) || '',target?.slice(11))
    } catch {
      manifest.value={state:'unavailable',stamps:[],hours:{}}
      selectDate('')
      error.value='Supabase 집계를 확인하지 못했습니다.'
    } finally { reading.value=false }
  }
  async function load() {
    if (catalog.value || status.value==='loading') return
    status.value='loading'
    try {
      const [grid,roads]=await Promise.all(['grid','roads'].map(request))
      catalog.value=prepareHourly(grid,roads,a.shelters)
      status.value='ready'
      await refresh()
    } catch { status.value='error' }
  }

  const rows=computed(()=>catalog.value?.rows || [])
  const districts=computed(()=>catalog.value?.districts || [])
  const list=computed(()=>rows.value.filter(r=>!gu.value || r.zone===gu.value))
  const current=computed(()=>list.value.find(r=>r.code===selected.value))
  const region=computed(()=>districts.value.find(g=>g.zone===gu.value)?.name || '천안시')
  const scope=computed(()=>current.value?.name || region.value)
  const frameRows=computed(()=>current.value ? [current.value] : list.value)
  const points=computed(()=>frameRows.value.flatMap(r=>r.points))
  const connected=computed(()=>frameRows.value.reduce((n,r)=>n+r.connected,0))
  const study=ref(false), speed=ref(4), minutes=ref(10), heat=ref(false)
  const progress=ref(0), running=ref(false)
  const counts=computed(()=>day.value[hour.value])
  const research=computed(()=>study.value || !counts.value)
  const comparison=computed(()=>accessSeries(frameRows.value,speed.value))
  const access=computed(()=>comparison.value.find(item=>item.minutes===minutes.value))
  // 같은 날짜 안에서는 시간 이동에 따라 지도가 확대·축소되지 않도록 공통 범위를 쓴다.
  const observedPoints=computed(()=>{
    if (research.value || areaOnly.value) return []
    const observed=new Set(Object.values(day.value).flatMap(counts=>Object.keys(counts)))
    return points.value.filter(p=>observed.has(p.code))
  })
  const subcellCount=computed(()=>manifest.value?.subgrid ? points.value.length*manifest.value.subgrid.perCell : null)
  const fineSource=computed(()=>manifest.value?.sourceSize===100)
  const incomplete=computed(()=>manifest.value?.incomplete || 0)
  const series=computed(()=>clockHours.map(time=>{
    const counts=day.value[time]
    return {time,available:!!counts,...countScope(areaOnly.value ? frameRows.value : points.value,counts || {})}
  }))
  const peak=computed(()=>Math.max(...series.value.map(s=>s.peak)))
  const layer=computed(()=>research.value ? accessLayer(access.value,heat.value) :
    hourlyLayer(frameRows.value,counts.value,peak.value,areaOnly.value))
  const metric=computed(()=>layer.value.metric)
  const sites=computed(()=>{
    const zones=new Set(frameRows.value.map(r=>r.zone))
    return a.shelters.filter(s=>zones.has(s.region))
  })
  const result=computed(()=>research.value || areaOnly.value ? null : observedScenario(points.value,counts.value,sites.value,a.config))
  const cells=computed(()=>result.value ? frame(result.value,a.minute) : [])
  const example=computed(()=>research.value ? accessRoute(access.value,catalog.value?.byId) :
    areaOnly.value && connected.value ? roadPreview(frameRows.value,catalog.value.byId) : null)
  const tracks=computed(()=>preview.value && example.value ? [example.value] :
    result.value && a.showMovements ? result.value.tracks : [])
  const movements=computed(()=>research.value && preview.value && example.value ?
    [along(example.value.track,progress.value/100)] : result.value && a.showMovements ?
    movementFrame(result.value,sites.value,a.minute+a.phase/10) : [])
  watch(gu,()=>{selected.value=''}, {flush:'sync'})
  watch([gu,selected,hour,research,speed,minutes],()=>{preview.value=false})
  watch(preview,active=>{
    progress.value=0
    running.value=active && research.value && !!example.value
  },{flush:'sync'})
  return proxyRefs({status,load,districts,gu,rows,list,selected,current,scope,frame:frameRows,
    points,observedPoints,connected,layer,metric,sites,dates,date,day,hour,series,selectDate,counts,source,
    reading,error,refresh,state,checkedAt,areaOnly,subcellCount,fineSource,incomplete,result,cells,
    tracks,movements,example,preview,study,research,speed,minutes,heat,comparison,access,progress,running})
}
