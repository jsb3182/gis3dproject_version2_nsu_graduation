// 압축된 보행망에서 방향별 비용과 통과 시각의 위험 반경으로 탐색한다.
import {bottleneckImpact,gap,hazardRadius,intersects,validateHazard} from './cityHazard.js'
export {gap,intersects}
export const speeds=[4/3.6,.85]

// 속도가 달라지는 병목의 양쪽 경계에서 이동 구간을 나누고 재생 때도 같은 시각을 쓴다.
function crossesDuringTravel(a,b,fire,start,end,cuts) {
  let prev=a, elapsed=start
  if(cuts) for(const {point,fraction} of cuts) {
    const next=start+(end-start)*fraction
    if(intersects(prev,point,fire,elapsed,next)) return true
    prev=point
    elapsed=next
  }
  return intersects(prev,b,fire,elapsed,end)
}

export function cityRouter(data,settings) {
  const {nodes,links,controls}=data
  const {fire,bottleneck}=settings, limit=settings.minutes*60
  validateHazard(fire)
  const finalRadius=hazardRadius(fire,limit)
  const expands=!!fire && finalRadius>fire.radius
  const finalZone=expands ? {...fire,radius:finalRadius,growth:0} : fire
  const n=nodes.length/2
  const coords=Array.from({length:n},(_,i)=>({lon:127+nodes[2*i]/1e6,lat:36+nodes[2*i+1]/1e6}))
  const flags=new Uint8Array(n)
  for(const [node,type] of controls) flags[node]=type
  const arcs=Array.from({length:n},()=>[])
  let blocked=0, initialBlocked=0, bottleneckLinks=0
  for(let i=0;i<links.length;i+=5) {
    const a=links[i], b=links[i+1], step=links[i+4] ? 1.25 : 1
    const length=gap(coords[a],coords[b])
    const closed=intersects(coords[a],coords[b],fire)
    const atRisk=expands && !closed && intersects(coords[a],coords[b],finalZone)
    if(closed) initialBlocked++
    if(closed || atRisk) blocked++
    const impact=bottleneck && bottleneckImpact(coords[a],coords[b],bottleneck)
    if(impact) bottleneckLinks++
    const factor=impact?.factor??1
    arcs[a].push({v:b,cost:links[i+2]*step/100,length,closed,atRisk,factor,cuts:impact?.forward})
    arcs[b].push({v:a,cost:links[i+3]*step/100,length,closed,atRisk,factor,cuts:impact?.reverse})
  }
  const dist=new Float64Array(n).fill(Infinity), parent=new Int32Array(n)
  const visited=[], heap=[], values=[]
  const parentCuts=bottleneck ? Array(n) : null
  function push(v,cost,prev,cuts) {
    if(dist[v]===Infinity) visited.push(v)
    dist[v]=cost
    parent[v]=prev
    if(parentCuts) parentCuts[v]=cuts
    let i=heap.length
    while(i>0) {
      const p=(i-1)>>1
      if(values[p]<=cost) break
      heap[i]=heap[p]
      values[i]=values[p]
      i=p
    }
    heap[i]=v
    values[i]=cost
  }
  function pop() {
    const last=heap.pop(), weight=values.pop()
    if(!heap.length) return
    let i=0
    while(2*i+1<heap.length) {
      let j=2*i+1
      if(j+1<heap.length && values[j+1]<values[j]) j++
      if(values[j]>=weight) break
      heap[i]=heap[j]
      values[i]=values[j]
      i=j
    }
    heap[i]=last
    values[i]=weight
  }
  // 도착 후 머무는 시설과 그 진입로는 제한시간 내내 위험 반경 밖에 있어야 한다.
  function unsafeDestination(point) {
    return !!fire && gap(point,fire)<=finalRadius
  }
  function blockedAccess(site) {
    return site.node>=0 && intersects(site,coords[site.node],finalZone)
  }
  const waitAt=v=>flags[v]===2 ? settings.delay : flags[v]===1 ? settings.delay/4 : 0
  let timed=false
  function search(cell,group,mode='actual') {
    for(const u of visited) dist[u]=Infinity
    visited.length=0
    const actual=mode==='actual'
    timed=actual && (expands || !!bottleneck)
    if(cell.node<0) return visited
    const flat=mode==='flat', speed=flat ? speeds[0] : speeds[group]/crowding(cell,settings)
    const start=flat ? gap(cell,coords[cell.node]) : cell.access
    if(start/speed>limit || (actual && intersects(cell,coords[cell.node],fire,0,start/speed))) return visited
    push(cell.node,start/speed,-1)
    while(heap.length) {
      const u=heap[0], cost=values[0]
      pop()
      if(dist[u]<cost) continue
      for(const edge of arcs[u]) {
        if(actual && edge.closed) continue
        const v=edge.v
        const wait=waitAt(v)
        const factor=actual ? edge.factor : 1
        const value=cost+(flat ? edge.length/speed : edge.cost*factor/speed+wait)
        if(!(value<=limit && value<dist[v])) continue
        // 반경이 줄지 않고 통행 비용도 일정하므로 같은 정점에 늦게 도착해 얻는 이득은 없다.
        if(actual && edge.atRisk) {
          if(crossesDuringTravel(coords[u],coords[v],fire,cost,value-wait,edge.cuts)) continue
          if(wait && gap(coords[v],fire)<=hazardRadius(fire,value)) continue
        }
        push(v,value,u,actual ? edge.cuts : undefined)
      }
    }
    return visited
  }
  function path(node) {
    if(!Number.isFinite(dist[node])) throw Error('도달하지 못한 시설입니다.')
    const points=[],times=[],route=[]
    for(let u=node;u!==-1;u=parent[u]) {
      route.push(u)
      points.push([coords[u].lon,coords[u].lat])
      times.push(dist[u])
      // 이동과 횡단 대기를 나눠 재생 위치와 차단 판정 시각을 맞춘다.
      if(timed && parent[u]!==-1) {
        const arrival=dist[u]-waitAt(u)
        if(waitAt(u)) {
          points.push([coords[u].lon,coords[u].lat])
          times.push(arrival)
        }
        const cuts=parentCuts?.[u], start=dist[parent[u]]
        for(let i=(cuts?.length??0)-1;i>=0;i--) {
          const {point,fraction}=cuts[i]
          points.push([point.lon,point.lat])
          times.push(start+(arrival-start)*fraction)
        }
      }
    }
    return {points:points.reverse(),times:times.reverse(),nodes:route.reverse()}
  }
  return {dist,search,path,blocked,initialBlocked,bottleneckLinks,blockedAccess,unsafeDestination,coords}
}

// 실측 통행량이 없는 구간은 출발 격자 인구 1천 명에서 최대가 되는 시간 가산 시나리오를 사용한다.
export function crowding(cell,settings) {
  return 1+Math.min(1,cell.people/1000)*settings.crowd/100
}
