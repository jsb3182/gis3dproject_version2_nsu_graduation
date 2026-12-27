import {distance} from './locations.js'
import {comparisonMap, limit} from './siting.js'

export const choices = {
  people: {label:'인구 우선', description:'10분 안에 새로 배정할 수 있는 인원이 가장 많은 안입니다.'},
  older: {label:'고령층 우선', description:'새로 배정되는 65세 이상 추정 인원이 가장 많은 안입니다.'},
  equity: {label:'지역 분산', description:'배정률이 10%p 이상 오르는 리가 가장 많은 안입니다.'},
  balanced: {label:'절충안', description:'인원·고령층·지역 분산·시간 절감의 목표값에 고르게 가까운 안입니다.'}
}
const check = value => {if (!value) throw Error('상주인구와 배정 경로의 검산에 실패했습니다.')}
const integer = n => Number.isSafeInteger(n) && n>=0
const coord = p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite) &&
  p[0]>126.9 && p[0]<127.5 && p[1]>36.5 && p[1]<37.1
const point = ([lon,lat])=>({lon,lat})
const sum = (arr,key)=>arr.reduce((s,r)=>s+(r[key]??0),0)

export function prepareResidents(rows,model,shelters) {
  check(model.version===1 && model.speed===4 && model.minutes===10 && model.access===100 &&
    model.clearance===300 && integer(model.size) && model.size>0 && /^\d{4}-\d{2}-\d{2}$/.test(model.registration))
  const cells=new Map(), base=new Map(shelters.map(s=>[s.id,s]))
  const areas=rows.filter(r=>r.code.length===10).map(row=>{
    const data=model.areas[row.code]
    check(data && (data.people===null ? data.older===null : integer(data.people) && integer(data.older) && data.older<=data.people))
    let count=0
    for(const p of row.points) {
      const people=model.population[p.code]
      check(!cells.has(p.code) && (people===null || (data.people!==null && integer(people))))
      count+=people??0
      cells.set(p.code,{...p,people,owner:row.code})
    }
    check(count===(data.people??0))
    return {...row,...data,total:data.people,before:0,gain:0,after:0}
  })
  check(areas.length===Object.keys(model.areas).length && cells.size===Object.keys(model.population).length)
  const plans={}
  for (const mode of Object.keys(choices)) {
    const {routes,pins:raw,scores}=model.plans[mode]
    const sites=new Map(base), candidates=new Map(), samples=[]
    const byCode=new Map(areas.map(row=>[row.code,{...row}]))
    const assigned=new Map(), existing=new Map(), received=new Map()
    check(raw.length===3 && new Set(raw.map(p=>p.code)).size===3)
    const pins=raw.map(({code,id,xy},i)=>{
      check(integer(id) && !sites.has(id) && coord(xy) && byCode.has(code))
      const pin={code,id,letter:'ABC'[i],area:byCode.get(code).name,...point(xy),capacity:model.size,gain:0,benefits:new Set()}
      sites.set(id,pin)
      candidates.set(id,pin)
      return pin
    })
    let saving=0
    function assign([key,n,id,meters,xy,line],added) {
      const cell=cells.get(key), dest=sites.get(id)
      check(cell?.people>0 && dest && candidates.has(id)===added && integer(n) && n>0)
      check(coord(xy) && distance(cell,point(xy))<357 && line.length>=2 && line.every(coord))
      check(distance(point(xy),point(line[0]))<=102 && distance(dest,point(line.at(-1)))<=102 &&
        Number.isFinite(meters) && meters>0 && meters<=limit)
      const row=byCode.get(cell.owner)
      assigned.set(key,(assigned.get(key)??0)+n)
      received.set(id,(received.get(id)??0)+n)
      check(assigned.get(key)<=cell.people && received.get(id)<=dest.capacity)
      if(added) {
        dest.gain+=n
        dest.benefits.add(row.name)
        row.gain+=n
        saving+=n*(60000-9*Math.round(meters*10))
      } else {
        row.before+=n
        existing.set(key,assigned.get(key))
      }
      row.after+=n
      const path=[id,meters,line]
      samples.push({origin:{...point(xy),code:key},people:n,old:added ? null : path,next:path})
    }
    for(const rec of model.before) assign(rec,false)
    for(const rec of routes) assign(rec,true)
    const list=[...byCode.values()]
    const older=list.reduce((s,r)=>s+(r.total ? r.gain*r.older/r.total : 0),0)
    const fair=list.filter(r=>r.total>0 && r.gain*10>=r.total).length
    const gain=sum(list,'gain')
    check(gain===scores[0] && gain<=model.bound && Math.abs(older-scores[1])<=.500001 &&
      fair===scores[2] && saving===scores[3] && pins.every(p=>p.gain>0))
    check(model.frontier.some(x=>x.length===4 && x.every((n,i)=>n===scores[i])))
    plans[mode]={sites,candidates,samples,pins,assigned,existing,areas:list,byCode,before:sum(list,'before'),
      after:sum(list,'after'),gain,n:sum(list,'total'),older:scores[1],fair,covered:list.filter(r=>r.total!=null).length}
  }
  return {plans,cells,model}
}

export function residentMap(study,result,after,heat) {
  const layer=comparisonMap(result,after)
  if (!heat) return {...layer,meta:{title:after ? '추가 후 배정' : '현재 배정',unit:'명'}}
  const hot=[]
  let peak=0
  for (const cell of study.cells.values()) {
    if (!cell.people) continue
    const n=cell.people-((after ? result.assigned : result.existing).get(cell.code)??0)
    peak=Math.max(peak,Math.sqrt(cell.people))
    if(n>0) hot.push({lon:cell.lon,lat:cell.lat,heatWeight:Math.sqrt(n)})
  }
  return {...layer,metric:'heat',hot,peak,meta:{title:after ? '추가 후 미배정' : '현재 미배정',unit:'명'}}
}

export function residentsCsv(study) {
  const list=Object.keys(choices)
  const header=['구','법정리','법정리코드','기준일','주민등록인구','65세 이상','주거건물 수','보정 격자','설치 전 추정 배정',
    ...list.flatMap(k=>[choices[k].label+' 설치 후',choices[k].label+' 증가'])]
  const rows=study.plans.people.areas.map(r=>{
    const values=[r.district,r.name,r.code,study.model.registration,r.people,r.older,r.buildings,r.anchored,
      r.people==null ? '' : r.before]
    for (const mode of list) {
      const area=study.plans[mode].byCode.get(r.code)
      values.push(...(r.people==null ? ['',''] : [area.after,area.gain]))
    }
    return values
  })
  const quote=v=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"'
  return '\uFEFF'+[header,...rows].map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n'
}
