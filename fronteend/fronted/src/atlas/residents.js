import {distance} from './locations.js'
import {homeOrigins} from './homes.js'
import {comparisonMap, limit} from './siting.js'

export const choices = {
  people: {label:'인구 우선', description:'10분 안에 새로 배정할 수 있는 인원이 가장 많은 안입니다.'},
  older: {label:'고령층 우선', description:'새로 배정되는 65세 이상 추정 인원이 가장 많은 안입니다.'},
  equity: {label:'지역 분산', description:'배정률이 10%p 이상 오르는 리가 가장 많은 안입니다.'},
  balanced: {label:'절충안', description:'인원·고령층·지역 분산·시간 절감의 목표값에 고르게 가까운 안입니다.'}
}
export const terrainChoices = {
  people:choices.people,
  older:choices.older,
  equity:choices.equity,
  fire:{label:'화재 이력',description:'각 리의 배정률 개선에 주건축물 수와 구별 건물 화재 이력을 반영한 안입니다.'},
  balanced:{label:'절충안',description:'인원·고령층·지역 분산·시간 절감·화재 이력의 다섯 목표를 함께 고려합니다.'}
}
const check = value => {if (!value) throw Error('상주인구와 배정 경로의 검산에 실패했습니다.')}
const integer = n => Number.isSafeInteger(n) && n>=0
const coord = p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite) &&
  p[0]>126.9 && p[0]<127.5 && p[1]>36.5 && p[1]<37.1
const point = ([lon,lat])=>({lon,lat})
const sum = (arr,key)=>arr.reduce((s,r)=>s+(r[key]??0),0)

function checkLedger(d) {
  check(d && ['entries','main','housing','highRise','residentialArea'].every(k=>integer(d[k])))
  check(d.entries>=d.main && d.main>=d.housing && d.housing>=d.highRise)
}

export function historyRows(model) {
  const districts=['44131','44133'].map((code,i)=>{
    const gu=model.districts[code]
    checkLedger(gu)
    const years=[2020,2021,2022,2023,2024].map(year=>{
      const values=gu.years[year]
      check(values?.length===3 && values.every(integer) && values[0]>0 &&
        values[1]<=values[0] && values[2]<=values[0])
      return {year,total:values[0],structural:values[1],housing:values[2]}
    })
    check(gu.main>0 && gu.structural===sum(years,'structural'))
    return {...gu,code,name:i?'서북구':'동남구',years,total:sum(years,'total'),homeFires:sum(years,'housing')}
  })
  return {districts,events:sum(districts,'total'),entries:sum(districts,'entries'),
    structural:sum(districts,'structural'),housing:sum(districts,'homeFires')}
}

function exposureScore(rows,districts) {
  let base=0, delta=0
  for (const r of rows) {
    if(!r.total) continue
    const d=districts[r.code.slice(0,5)]
    const weight=r.ledger.main*d.structural/d.main
    base+=weight
    delta+=weight*r.gain/r.total
  }
  return 10000*delta/base
}

export function prepareResidents(rows,model,shelters) {
  const grouped=model.version===4
  const buildings=model.version===3 || grouped
  const timed=buildings || model.version===2
  const options=timed ? terrainChoices : choices
  const history=timed ? historyRows(model) : null
  check((timed || model.version===1) && model.speed===4 && model.minutes===10 && model.access===100 &&
    model.clearance===300 && integer(model.size) && model.size>0 && /^\d{4}-\d{2}-\d{2}$/.test(model.registration))
  if(timed) check(model.speeds[0]===4/3.6 && model.speeds[1]===.85 && model.ledgerMonth===model.registration.slice(0,7))
  const base=new Map(shelters.map(s=>[s.id,s]))
  const regions=rows.filter(r=>r.code.length===10).map(r=>({...r}))
  const {cells,homes}=model.version===3 ? homeOrigins(model,regions) :
    {cells:new Map(),homes:null}
  const areas=regions.map(row=>{
    const data=model.areas[row.code]
    check(data && (data.people===null ? data.older===null : integer(data.people) && integer(data.older) && data.older<=data.people))
    let count=0,seniors=0
    if(timed) checkLedger(data.ledger)
    if(grouped) {
      check(integer(data.matched) && data.matched<=data.ledger.housing)
      cells.set(row.code,{code:row.code,owner:row.code,...point(row.center),people:data.people,older:data.older})
    }
    for(const p of buildings ? [] : row.points) {
      const people=model.population[p.code]
      check(!cells.has(p.code) && (people===null || (data.people!==null && integer(people))))
      count+=people??0
      const older=timed ? model.olderPopulation[p.code] : null
      if(timed) check(people===null ? older===null : integer(older) && older<=people)
      seniors+=older??0
      cells.set(p.code,{...p,people,older,owner:row.code})
    }
    if(!buildings) {
      check(count===(data.people??0))
      if(timed) check(seniors===(data.older??0))
    }
    return {...row,...data,total:data.people,before:0,gain:0,after:0,oldBefore:0,oldGain:0}
  })
  check(areas.length===Object.keys(model.areas).length)
  if(grouped) check(sum(areas,'matched')===model.audit.matched &&
    sum(areas,'people')===model.audit.mappedPeople+model.audit.gridPeople)
  if(!buildings) check(cells.size===Object.keys(model.population).length)
  const plans={}
  if(timed && !buildings) check(cells.size===Object.keys(model.olderPopulation).length)
  for (const mode of Object.keys(options)) {
    const {routes,pins:raw,scores}=model.plans[mode]
    const sites=new Map(base), candidates=new Map(), samples=[]
    const byCode=new Map(areas.map(row=>[row.code,{...row}]))
    const assigned=new Map(), existing=new Map(), received=new Map(), seniorCounts=new Map()
    check(raw.length===3 && new Set(raw.map(p=>p.code)).size===3)
    const pins=raw.map(({code,id,xy},i)=>{
      check(integer(id) && !sites.has(id) && coord(xy) && byCode.has(code))
      const pin={code,id,letter:'ABC'[i],area:byCode.get(code).name,...point(xy),capacity:model.size,gain:0,
        older:0,climb:0,benefits:new Set()}
      sites.set(id,pin)
      candidates.set(id,pin)
      return pin
    })
    let saving=0
    function assign([key,n,id,meters,xy,line,group,ticks,rise],added,bin=null) {
      const cell=cells.get(key), dest=sites.get(id)
      check(cell?.people>0 && dest && candidates.has(id)===added && integer(n) && n>0)
      if(!grouped) {
        if(buildings) line=line.map(i=>integer(i) && model.vertices[i])
        check(coord(xy) && distance(cell,point(xy))<(buildings ? 0.2 : 357) && line.length>=2 && line.every(coord))
        check(distance(point(xy),point(line[0]))<=102 && distance(dest,point(line.at(-1)))<=102 &&
          Number.isFinite(meters) && meters>0 && meters<=limit)
      }
      const row=byCode.get(cell.owner)
      assigned.set(key,(assigned.get(key)??0)+n)
      received.set(id,(received.get(id)??0)+n)
      check(assigned.get(key)<=cell.people && received.get(id)<=dest.capacity)
      if(timed) {
        check(group===0 || group===1)
        if(!grouped) check(Array.isArray(ticks) && ticks.length===line.length+2 &&
          ticks[0]===0 && ticks.every((t,i)=>integer(t) && (!i || t>=ticks[i-1])) &&
          ticks.at(-1)>0 && ticks.at(-1)<=60000 && Number.isFinite(rise) && rise>=0 &&
          meters<=ticks.at(-1)/100*model.speeds[group]+.06)
        seniorCounts.set(key,(seniorCounts.get(key)??0)+group*n)
        check(seniorCounts.get(key)<=cell.older && assigned.get(key)-seniorCounts.get(key)<=cell.people-cell.older)
        row[added?'oldGain':'oldBefore']+=group*n
        if(added) {
          dest.older+=group*n
          dest.climb+=rise*n
        }
      }
      if(added) {
        dest.gain+=n
        dest.benefits.add(row.name)
        row.gain+=n
        saving+=grouped ? 60000*n-bin.duration : n*(60000-(timed?ticks.at(-1):9*Math.round(meters*10)))
      } else {
        row.before+=n
        existing.set(key,assigned.get(key))
      }
      row.after+=n
      if(grouped) {
        const path=[id,0,line]
        samples.push({origin:{...point(line[0]||[dest.lon,dest.lat]),code:key},people:n,senior:group===1,
          old:added ? null : path,next:path,bins:bin.counts})
        return
      }
      const path=timed ? [id,meters,line,ticks] : [id,meters,line]
      samples.push({origin:{...point(xy),code:key},people:n,senior:timed && group===1,old:added ? null : path,next:path})
    }
    function assignGroups(data,added) {
      for(const [code,id,group,duration,rise,counts] of data.arrivals) {
        const line=data.paths[id]??[]
        check(Array.isArray(line) && line.every(coord) && (!line.length ||
          distance(point(line.at(-1)),sites.get(id))<103))
        check(counts.length>0 && counts.every(([t,n],i)=>integer(t) && t>0 && t<=600 && t%5===0 &&
          (!i || t>counts[i-1][0]) && integer(n) && n>0))
        const n=sum(counts,1), ceiling=counts.reduce((s,[t,k])=>s+100*t*k,0)
        check(integer(duration) && duration<=ceiling && duration>ceiling-500*n && Number.isFinite(rise) && rise>=0)
        assign([code,n,id,0,null,line,group,null,rise/n],added,{duration,counts})
      }
    }
    if(grouped) {
      assignGroups(model.before,false)
      assignGroups(model.plans[mode],true)
    } else {
      for(const rec of model.before) assign(rec,false)
      for(const rec of routes) assign(rec,true)
    }
    const list=[...byCode.values()]
    const older=timed ? sum(list,'oldGain') : list.reduce((s,r)=>s+(r.total ? r.gain*r.older/r.total : 0),0)
    const fair=list.filter(r=>r.total>0 && r.gain*10>=r.total).length
    const gain=sum(list,'gain')
    check(gain===scores[0] && gain<=model.bound && Math.abs(older-scores[1])<=.500001 &&
      fair===scores[2] && saving===scores[3] && pins.every(p=>p.gain>0))
    if(timed) check(integer(scores[4]) && Math.abs(scores[4]-exposureScore(list,model.districts))<=.500001)
    check(scores.length===(timed ? 5 : 4) && model.frontier.some(x=>x.length===scores.length && x.every((n,i)=>n===scores[i])))
    plans[mode]={sites,candidates,samples,pins,assigned,existing,areas:list,byCode,before:sum(list,'before'),
      oldBefore:sum(list,'oldBefore'),oldTotal:sum(list,'older'),exposure:timed?scores[4]/100:null,
      after:sum(list,'after'),gain,n:sum(list,'total'),older:scores[1],fair,covered:list.filter(r=>r.total!=null).length}
  }
  return {plans,cells,model,options,timed,history,homes,grouped}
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
  const list=Object.keys(study.options)
  const header=['구','법정리','법정리코드','기준일','주민등록인구','65세 이상','주거건물 수','보정 격자','설치 전 추정 배정',
    ...list.flatMap(k=>[study.options[k].label+' 설치 후',study.options[k].label+' 증가'])]
  if(study.timed) {
    header[6]='OSM 주거건물 수'
    header.push('표제부 건수','주건축물','주거용 주건축물','6층 이상 주거용 주건축물','주거용 연면적 합(㎡)',
      '65세 이상 설치 전',...list.map(k=>study.options[k].label+' 65세 이상 증가'))
  }
  if(study.homes) header.splice(6,2,'대장 일대일 연결 주거동','건물 출발 추정 인구')
  if(study.grouped) header.splice(6,2,'대장 일대일 연결 주거동')
  const rows=study.plans.people.areas.map(r=>{
    const values=[r.district,r.name,r.code,study.model.registration,r.people,r.older,r.buildings,r.anchored,
      r.people==null ? '' : r.before]
    if(study.homes) values.splice(6,2,r.matched,r.people==null?'':r.mapped)
    if(study.grouped) values.splice(6,2,r.matched)
    for (const mode of list) {
      const area=study.plans[mode].byCode.get(r.code)
      values.push(...(r.people==null ? ['',''] : [area.after,area.gain]))
    }
    if(study.timed) values.push(r.ledger.entries,r.ledger.main,r.ledger.housing,r.ledger.highRise,
      r.ledger.residentialArea,r.people==null?'':r.oldBefore,
      ...list.map(k=>r.people==null?'':study.plans[k].byCode.get(r.code).oldGain))
    return values
  })
  const quote=v=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"'
  return '\uFEFF'+[header,...rows].map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n'
}
