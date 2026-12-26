import { noData, supplyColors } from './districts.js'
import { makeTrack } from './roads.js'

export const windows = [5,10,15,20]
export const speeds = [3,4,5]
// 같은 색은 선택 범위·속도·시간과 무관하게 같은 연결률을 뜻한다.
export const accessBuckets = ['0','0 초과','10','25','50'].map((label,i)=>({
  label, min:[0,0,10,25,50][i], color:supplyColors[i]
}))
export function accessColor(rate) {
  if (rate==null) return noData
  if (rate===0) return accessBuckets[0].color
  return accessBuckets.findLast(step=>rate>=step.min).color
}

// 출발지는 격자 중심 한 곳이다. 여러 경로가 있어도 같은 시설은 한 번만 센다.
export function roadAccess(rows,speed=4,minutes=10) {
  if (!speeds.includes(speed) || !windows.includes(minutes)) throw Error('저장된 경로의 분석 범위를 벗어났습니다.')
  const limit=speed*minutes*1000/60
  const totals=()=>({n:0,within:0,single:0,multiple:0,longer:0,missing:0,rate:null})
  const sum=totals(), singles=[]
  let example=null
  const areas=rows.map(row=>{
    const stats=totals()
    for (const point of row.points) {
      stats.n++
      if (!point.paths.length) {stats.missing++; continue}
      const ids=new Set()
      let best=null
      for (const path of point.paths) {
        const [id,meters]=path
        if (meters>limit) continue
        ids.add(id)
        if (!best || meters<best[1]) best=path
      }
      if (!best) {stats.longer++; continue}
      if (ids.size===1) {
        stats.single++
        singles.push({lon:point.lon,lat:point.lat,heatWeight:1})
      } else stats.multiple++
      // 각 중심의 최단 경로 중 가장 긴 사례를 고른다. 인구나 시설 정원은 쓰지 않는다.
      if (!example || best[1]>example.path[1]) example={point,path:best,area:row.name}
    }
    stats.within=stats.single+stats.multiple
    for (const field of ['n','within','single','multiple','longer','missing']) sum[field]+=stats[field]
    stats.rate=stats.n ? stats.within*100/stats.n : null
    return {...row,...stats,value:stats.rate,color:accessColor(stats.rate)}
  })
  sum.rate=sum.n ? sum.within*100/sum.n : null
  return {areas,sum,example,singles,limit,minutes,speed}
}

export function accessLayer({areas,minutes,singles},heat) {
  const title=minutes+'분 내 '+(heat ? '단일 연결 격자 밀도' : '도로 연결률')
  return {areas,meta:{title,unit:'%'},metric:heat ? 'heat' : 'access',
    hot:heat ? singles : [],peak:heat && singles.length ? 1 : 0,ceiling:100,buckets:accessBuckets}
}

export function accessRoute({example,speed},byId) {
  if (!example) return null
  const {point,area,path:[id,meters,line]}=example
  const site=byId.get(id)
  return {id,area,meters,site:site.name,code:point.code,seconds:Math.round(meters*3.6/speed),
    track:makeTrack(point,site,line)}
}

export const accessSeries=(rows,speed)=>windows.map(m=>roadAccess(rows,speed,m))
export function accessCsv(series) {
  const header=['구','법정리·동','법정구역코드','보행속도(km/h)','500m 격자 중심 수','저장 경로 없음',
    ...series.flatMap(({minutes})=>['연결','연결률(%)','시설 1곳','시설 2곳 이상','시간 초과'].map(v=>minutes+'분 '+v))]
  const rows=series[0].areas.map((area,i)=>[area.district,area.name,area.code,series[0].speed,area.n,area.missing,
    ...series.flatMap(({areas})=>{
      const r=areas[i]
      return [r.within,r.rate?.toFixed(2) ?? '',r.single,r.multiple,r.longer]
    })])
  const quote=value=>'"'+String(value).replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"'
  return '\uFEFF'+[header,...rows].map(cols=>cols.map(quote).join(',')).join('\r\n')+'\r\n'
}
