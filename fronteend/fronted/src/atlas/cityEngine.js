import {cityRouter, gap, speeds, crowding} from './cityRouter.js'
import {optimizeCity} from './cityOptimize.js'
import {validateHazard} from './cityHazard.js'
import {riskShare} from './cityResearch.js'
import {validateDemands,validateDisasters,robustEvaluation} from './cityRobust.js'

export const presets={minutes:10,count:3,capacity:3887,priority:0,seed:42,land:'review',delay:15,crowd:0,closed:'',fire:null,bottleneck:null,manual:null}
const byTime=(a,b)=>a.time-b.time || a.key-b.key || a.site-b.site
const empty=()=>({time:0,network:0,slow:0,capacity:0,hazard:0})
function validate(o) {
  const range=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max
  if(!range(o.seed,0,4294967295)) throw Error('난수 시드는 0~4,294,967,295 사이 정수로 지정하세요.')
  if(![5,10,15,20].includes(o.minutes)||!range(o.capacity,1,100000)||!range(o.count,1,10)||
    !range(o.delay,0,120)||!range(o.crowd,0,100)||!range(o.priority,0,100)||
    !['all','priority','review'].includes(o.land)) throw Error('대피 조건의 입력 범위를 확인하세요.')
  for(const p of [o.fire,o.manual,o.bottleneck]) if(p && !(Number.isFinite(p.lon)&&Number.isFinite(p.lat)))
    throw Error('지도에서 위치를 지정하세요.')
  if(o.fire) validateHazard(o.fire)
  const b=o.bottleneck
  if(b && (o.fire || !range(b.radius,20,1000) || !range(b.penalty,10,300) || Math.abs(b.lon)>180 || Math.abs(b.lat)>90))
    throw Error('혼잡 구간의 반경과 시간 가산율을 확인하세요.')
}

// 도착 시간순으로 각 시설의 공통 정원을 차감한다. 잔여 수요는 다른 시설에도 계속 배정한다.
export function allocate(trips,need,stock,record) {
  for(const trip of trips) {
    const n=Math.min(need[trip.key],stock.get(trip.site))
    if(n>0) {
      need[trip.key]-=n
      stock.set(trip.site,stock.get(trip.site)-n)
      record(trip,n)
    }
  }
}

export function computeCity(data,options={},ai=null,scenarios=null,disasters=null) {
  const settings={...presets,...options}
  validate(settings)
  if(scenarios!==null) validateDemands(data,scenarios)
  if(disasters!==null) validateDisasters(disasters,settings,scenarios)
  const {areas,cells,sites}=data
  const limit=settings.minutes*60
  const hazard=disasters?.[0]
  const disaster=hazard ? {id:hazard.id,title:hazard.title,excludedIds:[],excludedCandidates:0,
    exposed:0,initialExposed:0,isolated:0} : null
  const router=cityRouter(data,settings,hazard?.field)
  const candidates=new Map()
  const closedById=settings.closedId!=null && settings.closedId!==''
  const blocks=!!(settings.fire||settings.closed||closedById||hazard?.field)
  const beforeTrips=[], existing=[], reason=[]
  const siteIds=new Map()
  const points=new Map()
  let people=0, older=0
  for(const [i,site] of sites.entries()) {
    const id=-i-1
    points.set(id,site)
    if(site.node<0) continue
    if(!siteIds.has(site.node)) siteIds.set(site.node,[])
    siteIds.get(site.node).push(id)
  }
  // 기존 시설은 시나리오마다 독립적으로 폐쇄한다. clear 비교에는 원래 접근 비용을 쓴다.
  function openSites(route,excludedIds) {
    const open=new Map()
    for(const [i,site] of sites.entries()) {
      if(route.blockedAccess(site) || (closedById ? site.id===settings.closedId : site.name===settings.closed)) {
        excludedIds?.push(site.id)
        continue
      }
      if(site.node<0) continue
      const factor=route.accessFactor(route.coords[site.node],site)
      open.set(-i-1,factor===1 ? site : {...site,access:site.access*factor})
    }
    return open
  }
  const actualByNode=openSites(router,disaster?.excludedIds)
  for(const p of data.candidates) {
    if(settings.land==='priority' && p.land.status!=='priority') continue
    if(settings.land==='review' && p.land.status==='exclude') continue
    if(settings.fire && router.unsafeDestination(p)) continue
    // 신규 후보는 모든 비교 조건에서 마감까지 사용 가능한 동일 지점으로 고정한다.
    if(disasters?.some(({field})=>field && (field.unsafe(p,limit)||field.excluded?.(p)))) {
      disaster.excludedCandidates++
      continue
    }
    candidates.set(p.id,[])
    points.set(p.id,p)
  }
  function finishCost(site,cell,group,flat) {
    return flat ? gap(site,router.coords[site.node])/speeds[0] : site.access*crowding(cell,settings)/speeds[group]
  }
  const clearGoals=new Map(), flatGoals=new Map()
  function possible(cell,group,mode,index,table) {
    let reached=false
    const reachable=new Set()
    for(const u of router.search(cell,group,mode)) {
      if(candidates.has(u)) reachable.add(u)
      for(const id of siteIds.get(u)||[]) {
        if(router.dist[u]+finishCost(points.get(id),cell,group,mode==='flat')<=limit) reached=true
      }
    }
    if(reachable.size) table.set(index,reachable)
    return reached
  }
  function routes(cell,key,links,goals,route=router,open=actualByNode) {
    let linked=false
    const group=key%2
    for(const node of route.search(cell,group)) {
      if(goals.has(node)) goals.get(node).push({site:node,key,time:route.dist[node]})
      for(const id of siteIds.get(node)||[]) {
        const site=open.get(id)
        if(!site) continue
        const time=route.dist[node]+finishCost(site,cell,group,false)
        if(time<=limit) {
          linked=true
          links.push({site:id,key,time})
        }
      }
    }
    return linked
  }
  const demand=(cell,group)=>group ? cell.older : cell.people-cell.older
  for(const [i,cell] of cells.entries()) {
    people+=cell.people
    older+=cell.older
    if(hazard?.field) {
      const f=hazard.field
      if(f.exposed ? f.exposed(cell,0) : f.unsafe(cell,0)) disaster.initialExposed+=cell.people
      if(f.exposed ? f.exposed(cell,limit) : f.unsafe(cell,limit)) disaster.exposed+=cell.people
    }
    let flat
    for(let group=0;group<=1;group++) {
      const key=i*2+group
      const active=demand(cell,group)
      if(!active && !scenarios?.some(s=>demand(s.cells[i],group))) continue
      if(cell.node<0) { reason[key]='network'; continue }
      const linked=routes(cell,key,existing,candidates)
      if(!active) continue
      if(linked) reason[key]='capacity'
      else if(blocks && possible(cell,group,'clear',key,clearGoals)) {
        reason[key]='hazard'
        if(disaster) disaster.isolated+=active
      } else {
        flat??=possible(cell,group,'flat',i,flatGoals)
        reason[key]=flat ? 'slow' : 'time'
      }
    }
  }
  // 출발점별 혼잡 배율이 같으면 탐색 결과를 공유한다. 인구가 달라진 각 조건에서
  // 기존 시설 배정과 잔여 수요는 독립적으로 다시 계산한다.
  function prepare(scenario,record=false,alternate=null) {
    const {id,cells:other,areas:districts}=scenario
    const remaining=new Int32Array(cells.length*2)
    let links=existing, goals=candidates
    const changed=new Set()
    for(const [i,cell] of other.entries()) {
      remaining[2*i]=demand(cell,0)
      remaining[2*i+1]=demand(cell,1)
      if(settings.crowd && crowding(cell,settings)!==crowding(cells[i],settings)) changed.add(i)
    }
    let open=actualByNode
    if(alternate) {
      // 그래프는 한 번만 생성한다. 시나리오마다 다시 탐색한 도착 시간과 배정 잔량을
      // 고정하고 유전 탐색 중에는 후보 조합별 정원만 다시 계산한다.
      const route=router.withField(alternate.field)
      open=openSites(route)
      goals=new Map([...candidates.keys()].map(u=>[u,[]]))
      links=[]
      for(let key=0;key<remaining.length;key++) {
        if(remaining[key]) routes(other[key>>1],key,links,goals,route,open)
      }
      links.sort(byTime)
    } else if(changed.size) {
      const reuse=t=>!changed.has(t.key>>1)
      links=existing.filter(reuse)
      goals=new Map([...candidates].map(([u,rows])=>[u,rows.filter(reuse)]))
      for(const i of changed) {
        for(const key of [2*i,2*i+1]) if(remaining[key]) routes(other[i],key,links,goals)
      }
      links.sort(byTime)
    }
    const before={served:0,older:0,areas:{}}
    allocate(links,remaining,new Map([...open].map(([key,s])=>[key,s.capacity])),(t,n)=>{
      before.served+=n
      before.older+=(t.key%2)*n
      const code=cells[t.key>>1].code
      before.areas[code]=(before.areas[code]||0)+n
      if(record) beforeTrips.push({...t,n})
    })
    return {id,areas:districts,remaining,before,goals}
  }
  existing.sort(byTime)
  const active=prepare(data,true)
  const {before,remaining}=active
  const pool=[]
  for(const [k,trips] of candidates) {
    if(trips.some(t=>remaining[t.key]>0)) pool.push(points.get(k))
  }
  // 모든 기법 및 강건안의 교차 평가에 같은 시설별 정원·도착 순서 규칙을 쓴다.
  function additional(ids,scenario,record) {
    const need=scenario.remaining.slice(), gains={}
    let gain=0, senior=0, saved=0
    const trips=ids.flatMap(id=>scenario.goals.get(id)).sort(byTime)
    const stock=new Map(ids.map(id=>[id,settings.capacity]))
    allocate(trips,need,stock,(t,n)=>{
      const code=cells[t.key>>1].code
      gain+=n
      senior+=n*(t.key%2)
      gains[code]=(gains[code]||0)+n
      saved+=n*(limit-t.time)
      if(record) record(t,n)
    })
    return {need,gains,trips,stock,gain,senior,saved}
  }
  const vulnerability=ai ? cells.map(c=>riskShare(ai.areas[c.code])??0) : null
  // 후보 단독·조합 평가에서는 경로 도형을 복제하지 않는다.
  function evaluate(ids,full=false) {
    const flows=[], available=new Set()
    let vulnerable=0, coverage=0, median=(people-before.served)*limit*2
    const {need,gains,trips,stock,gain,senior,saved}=additional(ids,active,(t,n)=>{
      if(vulnerability) vulnerable+=n*vulnerability[t.key>>1]
      if(full) flows.push({...t,n})
    })
    for(const {key,time} of trips) {
      if(!available.has(key)) {
        available.add(key)
        coverage+=remaining[key]
        median-=(limit*2-time)*remaining[key]
      }
    }
    const equity=Object.keys(gains).filter(code=>gains[code]*10>=areas[code].people).length
    if(!full) return {gain,older:senior,equity,saved,median,coverage,vulnerable}
    const rows=Object.fromEntries(Object.entries(areas).map(([code,r])=>[code,{...r,code,
      before:before.areas[code]||0,served:(before.areas[code]||0)+(gains[code]||0),servedOlder:0,reasons:empty()}]))
    for(const t of [...beforeTrips,...flows]) if(t.key%2) rows[cells[t.key>>1].code].servedOlder+=t.n
    for(let key=0;key<need.length;key++) if(need[key]) {
      let keyReason=reason[key]
      if(available.has(key)) keyReason='capacity'
      else if(keyReason==='slow'||keyReason==='time') {
        if(ids.some(id=>clearGoals.get(key)?.has(id))) keyReason='hazard'
        else if(ids.some(id=>flatGoals.get(key>>1)?.has(id))) keyReason='slow'
      }
      rows[cells[key>>1].code].reasons[keyReason]+=need[key]
    }
    const pins=ids.map(id=>{
      const p=points.get(id)
      return {...p,name:areas[p.code].name,assigned:settings.capacity-stock.get(id)}
    })
    return {gain,served:before.served+gain,older:before.older+senior,equity,saved,median,coverage,
      ...(disaster ? {isolated:Object.values(rows).reduce((n,row)=>n+row.reasons.hazard,0)} : {}),
      pins,areas:Object.values(rows),flows,...(ai ? {vulnerable} : {})}
  }
  const conditions=disasters?.length>1 ? disasters.map((event,i)=>({
    ...(i===0 ? active : prepare(data,false,event)),id:event.id,title:event.title,
  })) : scenarios?.map(s=>prepare(s))
  const robust=conditions && robustEvaluation(conditions,additional,people)
  const comparisons=optimizeCity({candidates:pool,count:settings.count,priority:settings.priority,seed:settings.seed,
    evaluate,withAI:!!ai,robust:robust?.evaluate})
  if(settings.manual) {
    const ordered=[...candidates.keys()].map(id=>points.get(id)).sort((a,b)=>gap(a,settings.manual)-gap(b,settings.manual))
    if(!ordered.length||gap(ordered[0],settings.manual)>400) throw Error('선택한 위치 400m 안에 조건에 맞는 교차점이 없습니다. 위치나 토지 조건을 바꿔 주세요.')
    comparisons.push({id:'manual',ids:[ordered[0].id],tests:1,pool:ordered.length,ms:0,prepTests:0,prepMs:0})
  }
  const plans=comparisons.map(plan=>({...plan,...evaluate(plan.ids,true)}))
  // 동일한 탐색에서 얻은 대안은 기법별 실험 횟수에 더하지 않는다.
  const front=plans.find(p=>p.id==='nsga').frontier
  const alternatives=front.options.slice(1).map(({ids},i)=>({
    id:'pareto-'+(i+1),ids,...evaluate(ids,true),
  }))
  // 각 출발점에서 실제 배정된 모든 대안의 최단경로를 한 번에 복원한다.
  const paths=new Map()
  for(const trip of [beforeTrips,...[...plans,...alternatives].map(p=>p.flows)].flat()) {
    if(!paths.has(trip.key)) paths.set(trip.key,new Map())
    const group=paths.get(trip.key)
    if(!group.has(trip.site)) group.set(trip.site,[])
    group.get(trip.site).push(trip)
  }
  const tracks=[]
  for(const [key,goals] of paths) {
    const cell=cells[key>>1]
    const clear=new Map()
    if(settings.fire || settings.bottleneck || hazard?.field) {
      router.search(cell,key%2,'clear')
      for(const id of goals.keys()) {
        const node=id<0 ? points.get(id).node : id
        clear.set(id,{time:router.dist[node],nodes:router.path(node).nodes})
      }
    }
    router.search(cell,key%2)
    for(const [id,trips] of goals) {
      const end=points.get(id)
      const node=id<0 ? end.node : id
      const {points:road,times,nodes}=router.path(node)
      const normal=clear.get(id)
      const detour=normal && (normal.nodes.length!==nodes.length || nodes.some((n,i)=>n!==normal.nodes[i]))
      // 재난 가산이 시설 진입로에도 적용되므로 두 경로 모두 실제 도착 시각으로 비교한다.
      const finish=id<0 ? finishCost(end,cell,key%2,false) : 0
      const extra=normal ? Math.max(0,trips[0].time-(normal.time+finish)) : 0
      const coords=[[cell.lon,cell.lat],...road,[end.lon,end.lat]]
      const index=tracks.push({coords,times:[0,...times,trips[0].time],code:cell.code,site:id,
        ...(normal ? {detour,extra:extra>1e-5?extra:0} : {})})-1
      for(const t of trips) t.path=index
    }
  }
  return {settings,people,older,before,beforeTrips,plans,alternatives,tracks,osm:data.osm,registration:data.registration,
    ...(disaster ? {disaster} : {}),...(robust||disaster ? {robust:robust?.compare(plans)??null} : {}),
    counts:data.counts,audit:data.audit,sites,ai,initialBlocked:router.initialBlocked,bottleneckLinks:router.bottleneckLinks,blocked:router.blocked,eligible:pool.length}
}
