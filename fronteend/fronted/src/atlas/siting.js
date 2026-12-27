import { distance } from './locations.js'
import { along, makeTrack } from './roads.js'
import { noData } from './districts.js'

export const limit = 4000 / 6
export const schemes = {selected:'최대 연결', spread:'리별 분산', local:'한 리 검토'}
export const palette = {zero:'#f7cead', served:'#9edbce', gain:'#086d70'}
const check = flag => { if (!flag) throw Error('입지 자료와 기존 격자·도로가 일치하지 않습니다.') }
const nearest = paths => paths.reduce((best,path)=>path[1]<=limit && (!best || best[1]>path[1]) ? path : best,null)
const position = ([lon,lat]) => ({lon,lat})

export function prepareSiting(rows,model,shelters) {
  check(model?.version===1 && model.speed===4 && model.minutes===10 && model.clearance===300)
  const cells=new Map(), sites=new Map(shelters.map(s=>[s.id,s]))
  const areas=rows.filter(r=>r.code.length===10).map(row=>{
    const ref=model.areas[row.code]
    const points=row.points.map(point=>{
      check(!cells.has(point.code))
      const old=nearest(point.paths)
      const origin={...point,owner:row.code,zone:row.zone,old}
      cells.set(point.code,origin)
      return origin
    })
    check(ref?.total===points.length && ref.before===points.filter(p=>p.old).length)
    check(ref.junctions>=ref.clear && ref.clear>=ref.eligible && ref.eligible>=0)
    return {...row,...ref,points,missing:points.length-ref.before}
  })
  const byCode=new Map(areas.map(area=>[area.code,area]))
  check(areas.length===Object.keys(model.areas).length)
  check(areas.reduce((n,r)=>n+r.eligible,0)===model.eligible)
  const candidates=new Map()
  for (const site of model.proposals) {
    const area=byCode.get(site.code)
    check(area && Number.isInteger(site.id) && !candidates.has(site.id) && !sites.has(site.id))
    check(Number.isFinite(site.lon) && Number.isFinite(site.lat) && site.paths.length>0)
    const paths=new Map()
    for (const [key,meters,line] of site.paths) {
      const point=cells.get(key)
      check(point?.zone===area.zone && !paths.has(key) && Number.isFinite(meters) && meters>0 && meters<=limit)
      check(line.length>1 && line.every(pair=>pair.length===2 && pair.every(Number.isFinite)))
      check(distance(point,position(line[0]))<253 && distance(site,position(line.at(-1)))<17)
      paths.set(key,[site.id,meters,line])
    }
    check(area.points.some(p=>!p.old && paths.has(p.code)))
    const proposal={...site,area:area.name, district:area.district,paths}
    candidates.set(site.id,proposal)
    sites.set(site.id,proposal)
  }
  for (const r of areas) {
    check(r.eligible ? candidates.get(r.local)?.code===r.code : r.local===null)
    r.localGain=r.local==null ? 0 : r.points.filter(p=>!p.old && candidates.get(r.local).paths.has(p.code)).length
  }
  const study={model,areas,byCode,candidates,sites}
  for (const mode of ['selected','spread']) {
    const keys=model[mode], score=mode==='selected' ? model.scores : model.spreadScores
    check(keys.length===3 && new Set(keys).size===3 && keys.every(k=>candidates.has(k)))
    if (mode==='spread') check(new Set(keys.map(k=>candidates.get(k).code)).size===3)
    const {gain,restored}=compareSiting(study,mode)
    check(score.optimal===gain && score.newlyServed===restored && score.genetic<=gain && score.greedy<=score.genetic)
  }
  return study
}

export function compareSiting(study,mode,code='') {
  const local=mode==='local'
  const rows=local ? [study.byCode.get(code)] : study.areas
  const ids=local ? [rows[0].local].filter(k=>k!=null) : study.model[mode]
  const pins=ids.map((id,i)=>({...study.candidates.get(id),letter:'ABC'[i],gain:0,benefits:new Set()}))
  const samples=[]
  const areas=rows.map(area=>{
    let gain=0
    for (const p of area.points) {
      const extra=nearest(pins.map(pin=>pin.paths.get(p.code)).filter(Boolean))
      const next=extra && (!p.old || extra[1]<p.old[1]) ? extra : p.old
      if (!next) continue
      if (!p.old) {
        const pin=pins.find(pin=>pin.id===next[0])
        pin.gain++
        pin.benefits.add(area.name)
        gain++
      }
      samples.push({origin:p,old:p.old,next})
    }
    return {...area,gain,after:area.before+gain}
  })
  const sum=key=>areas.reduce((n,r)=>n+r[key],0)
  const before=sum('before'), after=sum('after'), n=sum('total')
  const zero=areas.filter(r=>r.total && !r.before).length
  const restored=areas.filter(r=>!r.before && r.after).length
  return {areas,samples,pins,before,after,n,gain:after-before,zero,restored}
}

export function comparisonMap(result,after) {
  const areas=result.areas.map(r=>{
    const value=after ? r.after : r.before
    const color=!r.total ? noData : !value ? palette.zero : after && r.gain ? palette.gain : palette.served
    return {...r,value,color,n:r.total}
  })
  return {metric:'siting',areas,meta:{title:after ? '추가 가정' : '설치 전',unit:'개'}}
}

// 전후를 동일한 출발점과 시계에서 비교한다. 경로가 없을 때는 출발점만 표시한다.
export function comparisonRoutes(study,result,focus=null) {
  const samples=focus==null ? result.samples : result.samples.filter(r=>!r.old && r.next[0]===focus)
  const route=(point,path)=>{
    if (!path) return null
    const [id,meters,line,ticks]=path
    const track=makeTrack(point,study.sites.get(id),line)
    // 고도 보정 경로에서는 누적 거리 대신 구간별 누적 시간으로 좌표 사이를 보간한다.
    if(ticks) track.lengths=ticks
    return {id,meters,duration:ticks ? ticks.at(-1)/100 : meters*.9,added:study.candidates.has(id),track}
  }
  return samples.flatMap(({origin,old,next,people,senior,bins})=>{
    if(bins) {
      // 공개 경로는 공통 도착 구간의 예시다. 도착 집계는 원래 5초 구간을 그대로 따른다.
      const shared=route(origin,next)
      shared.track.access=shared.track.access.slice(1)
      return bins.map(([duration,n])=>{
        const path={...shared,duration}
        return {origin,before:old?path:null,after:path,people:n,senior,hidden:!next[2].length}
      })
    }
    const before=route(origin,old)
    return {origin,before,after:old===next ? before : route(origin,next),people,senior}
  })
}

export function comparisonFrame(routes,seconds,after) {
  const time=Math.max(0,Math.min(600,seconds))
  let previous=0, current=0
  const movements=[]
  for(const row of routes) {
    if (row.before && row.before.duration<=time) previous+=row.people??1
    if (row.after.duration<=time) current+=row.people??1
    if(row.hidden) continue
    const weight=row.people==null ? {} : {people:row.people}
    if(row.senior) weight.senior=true
    const path=after ? row.after : row.before
    if (!path) movements.push({lon:row.origin.lon,lat:row.origin.lat,status:'waiting',...weight})
    else movements.push({...along(path.track,path.duration ? time/path.duration : 1),status:path.added ? 'added' : 'existing',...weight})
  }
  return {movements,previous,current}
}

export function exclusion(area) {
  if (!area.total) return '격자 중심 없음'
  if (area.eligible) return ''
  if (!area.junctions) return '선별 도로망에 세 갈래 이상 교차점 없음'
  if (!area.clear) return '모든 교차점이 기존 시설 300m 이내'
  return '거리 조건을 통과한 교차점에서 리 내부 신규 연결 없음'
}

export function comparisonCsv(study) {
  const joint=compareSiting(study,'selected'), spread=compareSiting(study,'spread')
  const labels=['구','법정리','구역코드','전체 격자','기존 10분 연결','기존 연결률(%)','기존 미연결',
    '최대 연결안 적용 후','최대 연결안 증가','분산안 적용 후','분산안 증가','교차점','300m 초과','적격 후보',
    '해당 리 단독 검토 증가','단독 후보 경도','단독 후보 위도','단독 후보 제외 사유']
  const records=joint.areas.map((r,i)=>{
    const pin=study.candidates.get(r.local)
    return [r.district,r.name,r.code,r.total,r.before,r.total ? (100*r.before/r.total).toFixed(2) : '',r.missing,
      r.after,r.gain,spread.areas[i].after,spread.areas[i].gain,r.junctions,r.clear,r.eligible,
      pin ? r.localGain : '',pin?.lon ?? '',pin?.lat ?? '',exclusion(r)]
  })
  const quote=v=>'"'+String(v).replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"'
  return '\uFEFF'+[labels,...records].map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n'
}
