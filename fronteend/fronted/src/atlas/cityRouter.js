// 압축된 보행망에서 방향별 비용으로 탐색한다. 좌표는 화재 반경 판정에만 평면 근사한다.
const east=89100, north=111000
export const speeds=[4/3.6,.85]
export function gap(a,b) {
  return Math.hypot((a.lon-b.lon)*east,(a.lat-b.lat)*north)
}
export function intersects(a,b,fire) {
  if(!fire) return false
  const x=(a.lon-fire.lon)*east, y=(a.lat-fire.lat)*north
  const u=(b.lon-a.lon)*east, v=(b.lat-a.lat)*north
  const t=Math.min(1,Math.max(0,-(x*u+y*v)/(u*u+v*v||1)))
  return (x+t*u)**2+(y+t*v)**2<=fire.radius**2
}

export function cityRouter(data,settings) {
  const {nodes,links,controls}=data
  const n=nodes.length/2
  const coords=Array.from({length:n},(_,i)=>({lon:127+nodes[2*i]/1e6,lat:36+nodes[2*i+1]/1e6}))
  const flags=new Uint8Array(n)
  for(const [node,type] of controls) flags[node]=type
  const arcs=Array.from({length:n},()=>[])
  let blocked=0
  for(let i=0;i<links.length;i+=5) {
    const a=links[i], b=links[i+1], step=links[i+4] ? 1.25 : 1
    const length=gap(coords[a],coords[b])
    const closed=intersects(coords[a],coords[b],settings.fire)
    if(closed) blocked++
    arcs[a].push({v:b,cost:links[i+2]*step/100,length,closed})
    arcs[b].push({v:a,cost:links[i+3]*step/100,length,closed})
  }
  const dist=new Float64Array(n).fill(Infinity), parent=new Int32Array(n)
  const visited=[], heap=[], values=[]
  function push(v,cost,prev) {
    if(dist[v]===Infinity) visited.push(v)
    dist[v]=cost
    parent[v]=prev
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
  function blockedAccess(p) {
    return p.node>=0 && intersects(p,coords[p.node],settings.fire)
  }
  const limit=settings.minutes*60
  function search(cell,group,mode='actual') {
    for(const u of visited) dist[u]=Infinity
    visited.length=0
    if(cell.node<0 || (mode==='actual' && blockedAccess(cell))) return visited
    const flat=mode==='flat', speed=flat ? speeds[0] : speeds[group]/crowding(cell,settings)
    const start=flat ? gap(cell,coords[cell.node]) : cell.access
    if(start/speed>limit) return visited
    push(cell.node,start/speed,-1)
    while(heap.length) {
      const u=heap[0], cost=values[0]
      pop()
      if(dist[u]<cost) continue
      for(const edge of arcs[u]) {
        if(mode==='actual' && edge.closed) continue
        const v=edge.v
        const wait=flags[v]===2 ? settings.delay : flags[v]===1 ? settings.delay/4 : 0
        const value=cost+(flat ? edge.length/speed : edge.cost/speed+wait)
        if(value<=limit && value<dist[v]) push(v,value,u)
      }
    }
    return visited
  }
  function path(node) {
    if(!Number.isFinite(dist[node])) throw Error('도달하지 못한 시설입니다.')
    const points=[],times=[]
    for(let u=node;u!==-1;u=parent[u]) {
      points.push([coords[u].lon,coords[u].lat])
      times.push(dist[u])
    }
    return {points:points.reverse(),times:times.reverse()}
  }
  return {dist,search,path,blocked,blockedAccess,coords}
}

// 실측 통행량이 없는 구간은 출발 격자 인구 1천 명에서 최대가 되는 시간 가산 시나리오를 사용한다.
export function crowding(cell,settings) {
  return 1+Math.min(1,cell.people/1000)*settings.crowd/100
}
