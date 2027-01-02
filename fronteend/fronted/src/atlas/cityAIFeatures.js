// 학습용 Node와 브라우저가 같은 특성을 계산한다. 탐색 비용과 도착 시각은 입력에서 제외한다.
import {cityRouter, gap, speeds} from './cityRouter.js'

const settings={minutes:10,crowd:0,delay:15,fire:null}
const limit=settings.minutes*60
export const radius=limit*speeds[0]

// 전체 그래프의 차수만 세고 출발점에서 두 간선 안의 이웃만 보관한다.
function localRoads(data,coords,roots) {
  const degree=new Uint32Array(coords.length), controls=new Uint8Array(coords.length)
  for(const [node,flag] of data.controls) controls[node]=flag
  const adj=new Map(), next=new Set()
  for(const from of roots) adj.set(from,[])
  const {links}=data
  for(let i=0;i<links.length;i+=5) {
    const u=links[i], v=links[i+1], stairs=Number(!!links[i+4])
    degree[u]++
    degree[v]++
    if(roots.has(u)) { adj.get(u).push([v,stairs]); next.add(v) }
    if(roots.has(v)) { adj.get(v).push([u,stairs]); next.add(u) }
  }
  for(const node of roots) next.delete(node)
  for(const node of next) adj.set(node,[])
  for(let i=0;i<links.length;i+=5) {
    const u=links[i], v=links[i+1], stairs=Number(!!links[i+4])
    if(next.has(u)) adj.get(u).push([v,stairs])
    if(next.has(v)) adj.get(v).push([u,stairs])
  }
  function edge(u,v,stairs,target) {
    const length=gap(coords[u],coords[v]), d=gap(coords[u],target), r=gap(coords[v],target)
    const cosine=length && d ? (length*length+d*d-r*r)/(2*length*d) : 0
    return [Math.log1p(length)/5,Math.max(-1,Math.min(1,cosine)),degree[v]/4,controls[v]/2,stairs]
  }
  return (root,target)=>adj.get(root).map(([v,stairs])=>({
    z:edge(root,v,stairs,target),
    children:adj.get(v).filter(([w])=>w!==root).map(([w,step])=>edge(v,w,step,target))
  }))
}

function proximity(cell,sites,coords) {
  const origin=coords[cell.node]
  let first=Infinity, second=Infinity, approx=Infinity, count=0, nearest
  for(const site of sites) {
    const d=gap(cell,site)
    if(d<=radius) count++
    if(d<first) {
      second=first
      first=d
      nearest=site
    } else if(d<second) second=d
    approx=Math.min(approx,gap(origin,coords[site.node])+cell.access+site.access)
  }
  if(!nearest) return {x:null}
  return {
    target:coords[nearest.node],
    x:[first,second===Infinity ? first : second,cell.access,nearest.access,approx,count]
  }
}

export function collectAI(data) {
  const router=cityRouter(data,settings), sites=data.sites.filter(s=>s.node>=0)
  const roots=new Set(), rows=[]
  for(const [i,cell] of data.cells.entries()) {
    if(cell.node<0) continue
    const {x,target}=proximity(cell,sites,router.coords)
    const code=cell.code, group=code.slice(0,code.length===10 ? 8 : 5)
    if(x && x[0]<=radius) roots.add(cell.node)
    rows.push({i,code,group,x,target})
  }
  const neighbors=localRoads(data,router.coords,roots)
  for(const row of rows) {
    const cell=data.cells[row.i]
    row.edges=row.x && row.x[0]<=radius ? neighbors(cell.node,row.target) : []
    delete row.target
  }
  // 기준 정답은 직선거리 조건 밖도 빠짐없이 독립적으로 계산한다.
  for(const row of rows) {
    router.search(data.cells[row.i],0)
    row.reached=sites.some(site=>router.dist[site.node]+site.access/speeds[0]<=limit)
  }
  return rows
}
