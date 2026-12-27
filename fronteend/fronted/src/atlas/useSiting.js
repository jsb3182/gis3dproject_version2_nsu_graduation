import { computed, proxyRefs, ref, shallowRef, watch } from 'vue'
import { distance } from './locations.js'
import { readHourly } from './useHourly.js'
import { accessMarkers, homeMarkers, prepareAccess, readAccess, readHomes } from './homes.js'
import { terrainChoices, prepareResidents, residentMap } from './residents.js'
import { compareSiting, comparisonMap, comparisonRoutes, comparisonFrame, prepareSiting } from './siting.js'

export function useSiting(atlas,hourly,request=readHourly,initial='selected',version=4,getHomes=readHomes) {
  const study=shallowRef(null), payload=shallowRef(null), status=ref('idle')
  const mode=ref(initial), selected=ref(''), after=ref(true), heat=ref(false)
  const population=shallowRef(null), populationState=ref('idle')
  const seniorsOnly=ref(false)
  const access=shallowRef(null), accessState=ref('idle')
  async function loadAccess() {
    if(accessState.value==='loading' || access.value) return
    accessState.value='loading'
    try {
      const source=population.value
      access.value=prepareAccess(source,await readAccess())
      accessState.value='ready'
    } catch {accessState.value='error'}
  }
  const weighted=computed(()=>Object.hasOwn(terrainChoices,mode.value))
  async function loadResidents() {
    if (population.value || populationState.value==='loading' || status.value!=='ready') return
    populationState.value='loading'
    try {
      const model=version>=3 ? await getHomes() : await request(version===1 ? 'residents' : 'relief')
      if(model.version!==version) throw Error('분석 버전 확인 필요')
      population.value=prepareResidents(hourly.rows,model,atlas.shelters)
      populationState.value='ready'
      if(version===4) loadAccess()
    } catch {populationState.value='error'}
  }
  let aggregate=null
  async function localStudy(file) {
    // 파일의 내용은 현재 탭 메모리에서만 분석한다. 서버 요청이나 브라우저 영구 저장을 하지 않는다.
    if(file) {
      if(file.size>16*1024*1024) throw Error('파일 크기 초과')
      const model=JSON.parse(await file.text())
      if(model.version!==3) throw Error('건물 연구 파일 확인 필요')
      const study=prepareResidents(hourly.rows,model,atlas.shelters)
      aggregate=population.value
      population.value=study
    } else if(aggregate) {
      population.value=aggregate
      aggregate=null
    }
    setMode(mode.value)
  }
  watch([status,weighted],()=>{if (weighted.value) loadResidents()})
  const preview=ref(null), seconds=ref(0), running=ref(false)
  // 지도 탭에서 이미 내려받은 두 공간 자료를 재사용한다.
  watch([()=>hourly.status,payload],([base,model])=>{
    if (status.value!=='loading') return
    if (base==='error') {status.value='error'; return}
    if (!model || base!=='ready') return
    try {
      study.value=prepareSiting(hourly.rows,model,atlas.shelters)
      status.value='ready'
    } catch {payload.value=null;status.value='error'}
  })
  async function load() {
    if (status.value==='loading' || study.value) return
    status.value='loading'
    try {
      const [model]=await Promise.all([request('siting'),hourly.load()])
      payload.value=model
      if (hourly.status==='error') status.value='error'
    } catch {status.value='error'}
  }
  const rows=computed(()=>study.value?.areas || [])
  const ranked=computed(()=>[...rows.value].sort((a,b)=>a.before/a.total-b.before/b.total ||
    b.missing-a.missing || a.name.localeCompare(b.name,'ko')))
  const current=computed(()=>weighted.value ? result.value?.byCode.get(selected.value) : study.value?.byCode.get(selected.value))
  const frame=computed(()=>current.value ? [current.value] : rows.value)
  const scope=computed(()=>current.value?.name || '천안시 법정리')
  const result=computed(()=>weighted.value ? population.value?.plans[mode.value] : study.value && compareSiting(study.value,mode.value,selected.value))
  const layer=computed(()=>result.value && (weighted.value
    ? residentMap(population.value,result.value,after.value,heat.value && preview.value==null)
    : comparisonMap(result.value,after.value)))
  const focus=computed(()=>result.value?.pins.find(pin=>pin.id===preview.value))
  const homes=computed(()=>{
    if(!weighted.value || !population.value) return null
    if(population.value.homes) return homeMarkers(population.value,result.value,after.value)
    return access.value && accessMarkers(access.value,mode.value,after.value)
  })
  const example=computed(()=>{
    let best=null
    for(const home of homes.value||[]) {
      if(selected.value && home.owner!==selected.value) continue
      if(home.public) {
        const rank=h=>(h.changes[mode.value]?.[0]<=60000 && !(h.prior?.[0]<=60000) ? 1000 : 0)+(h.floors||0)
        if(!best || rank(home)>rank(best)) best=home
      } else if(!best || home.added>best.added || (home.added===best.added && home.people>best.people)) best=home
    }
    return best
  })
  const buildingId=computed(()=>typeof preview.value==='string' && preview.value.startsWith('B') ? preview.value : null)
  const sites=computed(()=>{
    const pins=after.value && result.value ? result.value.pins.map(pin=>({
      id:'plan-'+pin.id,name:pin.area,letter:pin.letter,lon:pin.lon,lat:pin.lat,virtual:true,
      // 가까운 후보의 문자는 서로 반대쪽에 그리되 실제 좌표는 그대로 둔다.
      shift:result.value.pins.reduce((n,q)=>q.id!==pin.id && distance(q,pin)<3000 ? Math.sign(pin.lon-q.lon) : n,0)
    })) : []
    if (!atlas.pinsVisible) return pins
    return pins.concat(atlas.shelters.filter(s=>s.region==='34011'||s.region==='34012'))
  })
  const allRoutes=computed(()=>{
    if(!result.value || preview.value==null) return []
    const plan=result.value
    const subset=buildingId.value ? {...plan,samples:plan.samples.filter(r=>r.origin.code===buildingId.value)} : plan
    return comparisonRoutes(weighted.value ? plan : study.value,subset,focus.value?.id)
  })
  const routes=computed(()=>seniorsOnly.value ? allRoutes.value.filter(row=>row.senior) : allRoutes.value)
  const tracks=computed(()=>preview.value==null ? [] : routes.value.filter(r=>!r.hidden).map(r=>after.value ? r.after : r.before).filter(Boolean))
  const playback=computed(()=>comparisonFrame(routes.value,seconds.value,after.value))
  const movements=computed(()=>preview.value==null ? [] : playback.value.movements)

  function close() {
    preview.value=null
    seniorsOnly.value=false
    running.value=false
    seconds.value=0
  }
  function setMode(value,code='') {
    close()
    selected.value=value==='local' ? code || ranked.value.find(r=>r.local!=null)?.code : code || ''
    mode.value=value
    after.value=true
  }
  function start(id='all') {
    if (!result.value || (id!=='all' && !result.value.pins.some(p=>p.id===id) &&
      !(homes.value && /^B\d+$/.test(id) && result.value.assigned.has(id)))) return
    preview.value=id
    seniorsOnly.value=false
    seconds.value=0
    running.value=true
  }
  function toggle() {
    if (seconds.value>=600) seconds.value=0
    running.value=!running.value
  }
  watch(running,(active,_,onCleanup)=>{
    if (!active) return
    const timer=setInterval(()=>{
      seconds.value=Math.min(600,seconds.value+5)
      if (seconds.value>=600) running.value=false
    },100)
    onCleanup(()=>clearInterval(timer))
  })
  return proxyRefs({population,populationState,weighted,loadResidents,heat,study,status,load,mode,setMode,selected,current,scope,rows,ranked,frame,sites,after,result,layer,
    homes,example,buildingId,localStudy,accessState,loadAccess,tracks,movements,routes,seniorsOnly,focus,playback,preview,seconds,running,start,close,toggle})
}
