import {STORAGE} from './endpoints.js'

export const studyRoot=STORAGE+'v4/'
export const homesURL=studyRoot+'summary.json'
const check=ok=>{if(!ok) throw Error('건물 출발점과 대장·인구 합계를 확인하세요.')}
const count=n=>Number.isSafeInteger(n) && n>=0

async function get(url) {
  const res=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(30000)})
  if(!res.ok) throw Error('건물 자료 조회 실패')
  return res.json()
}
export const readHomes=()=>get(homesURL)
export const readAccess=()=>get(studyRoot+'access.json')

function outline(polygons,x,y) {
  check(polygons.length>0)
  return polygons.map(poly=>{
    check(poly.length>0)
    return poly.map(offsets=>{
      check(offsets.length>=6 && offsets.length%2===0 &&
        offsets.every(v=>Number.isSafeInteger(v) && Math.abs(v)<30000))
      const ring=[]
      for(let i=0;i<offsets.length;i+=2) ring.push([x+offsets[i]/1e6,y+offsets[i+1]/1e6])
      return [...ring,ring[0]]
    })
  })
}

export function homeOrigins(model,rows) {
  const cells=new Map(), homes=[]
  const {audit,origins}=model
  let total=0, assigned=0, grid=0
  check(/^\d{4}-\d\d-\d\d$/.test(audit.gisDate) && rows.length===Object.keys(origins).length)
  for (const row of rows) {
    const area=model.areas[row.code], grids=new Set(row.points.map(p=>p.code))
    let people=0, older=0, housing=0, mapped=0
    total+=area.ledger.housing
    for (const origin of origins[row.code]) {
      const [id,lon,lat,n,seniors,kind,floors,height,units,floorArea,shape]=origin
      check(!cells.has(id) && lon>126.9 && lon<127.5 && lat>36.5 && lat<37.1)
      check(area.people==null ? n===null && seniors===null : count(n) && count(seniors) && seniors<=n)
      const cell={id,code:id,lon,lat,people:n,older:seniors,owner:row.code}
      if(/^B\d+$/.test(id)){
        check(origin.length===11 && ['01000','02000'].includes(kind) &&
          [floors,height,units,floorArea].every(x=>x==null || (Number.isFinite(x) && x>=0)))
        Object.assign(cell,{kind,floors,height,units,floorArea,polygons:outline(shape,lon,lat),area:row.name})
        homes.push(cell)
        housing++
        mapped+=n??0
      } else {
        check(origin.length===5 && grids.has(id) && n>0)
        grid+=n
      }
      cells.set(id,cell)
      people+=n??0
      older+=seniors??0
    }
    check(people===(area.people??0) && older===(area.older??0) && housing<=area.ledger.housing)
    assigned+=mapped
    Object.assign(row,{matched:housing,mapped})
  }
  check(homes.length>0 && homes.length===audit.matched && total===audit.ledgerHousing &&
    assigned===audit.mappedPeople && grid===audit.gridPeople)
  for (const table of [model.nearest,...Object.values(model.plans).map(plan=>plan.nearest)]) {
    for (const [key,pair] of Object.entries(table)) {
      check(cells.has(key) && pair.length===2 && pair.every(count) && pair[0]<=pair[1])
    }
  }
  return {cells,homes}
}

export function homeMarkers(study,result,after) {
  return study.homes.map(home=>{
    const before=result.existing.get(home.id)??0
    const added=(result.assigned.get(home.id)??0)-before
    const status=!home.people?'empty':after && added?'added':before?'served':'waiting'
    return {...home,before,added,status}
  })
}

export function homeReport(study,mode,home) {
  if(home.public) return {before:home.prior,after:home.changes[mode]??home.prior,trips:[]}
  const {model,plans}=study, plan=plans[mode]
  const trips=plan.samples.filter(s=>s.origin.code===home.id).map(s=>{
    const [id,meters,,ticks]=s.next
    const site=plan.sites.get(id)
    return {people:s.people,senior:s.senior,added:!s.old,meters,seconds:ticks.at(-1)/100,
      name:s.old ? site.name : '후보 '+site.letter+' · '+site.area}
  })
  const before=model.nearest[home.id]
  const after=model.plans[mode].nearest[home.id]??before
  return {trips,before,after}
}

// 공개 건물에는 실제 배정 결과와 관계없이, 일정한 두 속도에서의 최단 시간만 연결한다.
export function prepareAccess(study,data) {
  const {model,plans}=study
  check(study.grouped && data.version===1 && data.date===model.audit.gisDate &&
    data.features.length===model.audit.matched)
  const counts=new Map()
  const features=data.features.map((entry,i)=>{
    const [lon,lat,code,kind,floors,height,floorArea,shape,prior,changes]=entry
    const area=plans.people.byCode.get(code)
    check(entry.length===10 && area && lon>126.9 && lon<127.5 && lat>36.5 && lat<37.1 &&
      ['01000','02000'].includes(kind) && [floors,height,floorArea].every(v=>Number.isFinite(v) && v>=0))
    counts.set(code,(counts.get(code)||0)+1)
    check(Object.keys(changes).every(mode=>Object.hasOwn(plans,mode)))
    for(const pair of [...Object.values(changes),...(prior?[prior]:[])]) {
      check(pair.length===2 && pair.every(count) && pair[0]<=pair[1] && (!prior || pair[0]<=prior[0]))
    }
    return {lon,lat,owner:code,id:'G'+(i+1),kind,floors,height,floorArea,polygons:outline(shape,lon,lat),
      area:area.name,prior,changes,public:true}
  })
  for(const area of plans.people.areas) check((counts.get(area.code)||0)===area.matched)
  return features
}

export function accessMarkers(features,mode,after) {
  return features.map(f=>{
    const old=f.prior?.[0], time=after ? (f.changes[mode]?.[0]??old) : old
    const status=time==null?'empty':time>60000?'waiting':old<=60000?'served':'added'
    return {...f,status}
  })
}
