import { computed, ref, shallowRef, proxyRefs, watch } from 'vue'
import { frame, movementFrame } from './simulation.js'
import { prepareHourly, parseHourlyCSV, validateHour, hourlyLayer, observedScenario,
  clockHours, countScope, roadPreview } from './hourly.js'

export const HOURLY_API='https://ftmeorpmpdjklymzvnha.supabase.co/functions/v1/atlas-hourly'
export const hourlyOrigin=origin=>/^http:\/\/(?:127\.0\.0\.1|localhost):(?:5173|4173|5397)$/.test(origin)

async function read(path) {
  const res=await fetch(HOURLY_API+'/'+path+'?forceFunctionRegion=ap-northeast-2',
    {credentials:'omit',signal:AbortSignal.timeout(25000)})
  if (!res.ok) throw Error('자료 조회 오류')
  return res.json()
}

export function useHourly(a,request=read) {
  const status=ref('idle'), catalog=shallowRef(null), manifest=shallowRef(null)
  const gu=ref(''), selected=ref(''), preview=ref(false)
  const local=shallowRef(null), day=shallowRef({}), date=ref(''), hour=ref('')
  const reading=ref(false), error=ref('')
  const dates=computed(()=>[...new Set((local.value ? Object.keys(local.value) :
    manifest.value?.stamps || []).map(stamp=>stamp.slice(0,10)))].sort().reverse())
  const source=computed(()=>local.value ? '내 CSV · 브라우저에서만 사용' : manifest.value?.source)
  let version=0

  async function selectDate(value) {
    const current=++version
    preview.value=false
    date.value=value
    day.value={}
    error.value=''
    reading.value=!!value
    if (!value) { hour.value=''; return }
    try {
      const entries=local.value ? Object.entries(local.value).filter(([stamp])=>stamp.startsWith(value+'T'))
        : await Promise.all(manifest.value.stamps.filter(stamp=>stamp.startsWith(value+'T')).map(async stamp=>{
          const record=await request('hours/'+stamp.replace('T','/'))
          return [stamp,validateHour(record,stamp,catalog.value.codes)]
        }))
      if (current!==version) return
      day.value=Object.fromEntries(entries.map(([stamp,counts])=>[stamp.slice(11),counts]))
      if (!day.value[hour.value]) hour.value=clockHours.find(h=>day.value[h]) ?? ''
    } catch {
      if (current===version) error.value='선택한 날짜의 집계를 불러오지 못했습니다.'
    } finally {
      if (current===version) reading.value=false
    }
  }
  async function load() {
    if (catalog.value || status.value==='loading') return
    status.value='loading'
    try {
      const [info,grid,roads]=await Promise.all(['status','grid','roads'].map(request))
      if (info.version!==1 || info.timezone!=='Asia/Seoul' || !Array.isArray(info.stamps) ||
          info.stamps.some(t=>!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3])$/.test(t))) throw Error()
      const data=prepareHourly(grid,roads,a.shelters)
      manifest.value=info
      catalog.value=data
      status.value='ready'
      await selectDate(dates.value[0] || '')
    } catch { status.value='error' }
  }
  async function importCSV(file) {
    if (file.size>16*1024*1024) throw Error('16MB 이하의 CSV를 날짜별로 나누어 선택하세요.')
    const hours=parseHourlyCSV(await file.text(),catalog.value.codes)
    local.value=hours
    await selectDate(dates.value[0])
  }
  function clearCSV() {
    local.value=null
    return selectDate(dates.value[0] || '')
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
  // 같은 날짜 안에서는 시간 이동에 따라 지도가 확대·축소되지 않도록 공통 범위를 쓴다.
  const observedPoints=computed(()=>{
    const observed=new Set(Object.values(day.value).flatMap(counts=>Object.keys(counts)))
    return points.value.filter(p=>observed.has(p.code))
  })
  const series=computed(()=>clockHours.map(time=>{
    const counts=day.value[time]
    return {time,available:!!counts,...countScope(points.value,counts || {})}
  }))
  const peak=computed(()=>Math.max(...series.value.map(s=>s.peak)))
  const counts=computed(()=>day.value[hour.value])
  const layer=computed(()=>hourlyLayer(frameRows.value,counts.value,peak.value))
  const metric=computed(()=>layer.value.metric)
  const sites=computed(()=>{
    const zones=new Set(frameRows.value.map(r=>r.zone))
    return a.shelters.filter(s=>zones.has(s.region))
  })
  const result=computed(()=>observedScenario(points.value,counts.value,sites.value,a.config))
  const cells=computed(()=>result.value ? frame(result.value,a.minute) : [])
  const example=computed(()=>!date.value && connected.value ? roadPreview(frameRows.value,catalog.value.byId) : null)
  const tracks=computed(()=>preview.value && example.value ? [example.value] :
    result.value && a.showMovements ? result.value.tracks : [])
  const movements=computed(()=>result.value && a.showMovements ?
    movementFrame(result.value,sites.value,a.minute+a.phase/10) : [])
  watch(gu,()=>{selected.value=''}, {flush:'sync'})
  watch([gu,selected,hour],()=>{preview.value=false})
  return proxyRefs({status,load,districts,gu,rows,list,selected,current,scope,frame:frameRows,
    points,observedPoints,connected,layer,metric,sites,dates,date,day,hour,series,selectDate,counts,source,
    reading,error,importCSV,clearCSV,fromFile:computed(()=>!!local.value),result,cells,
    tracks,movements,example,preview})
}
