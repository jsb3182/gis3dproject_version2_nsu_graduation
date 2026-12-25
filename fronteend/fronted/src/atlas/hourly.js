import { atLevel, classify, validateDistricts } from './districts.js'
import { attachRoads, makeTrack } from './roads.js'
import { simulate } from './simulation.js'

export const HEADER = 'GRID_CD,date,hour,population'
export const clockHours = Array.from({length:24},(_,i)=>String(i).padStart(2,'0'))
const validDate = s => /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s+'T')

export function parseHourlyCSV(text,codes) {
  // 네 개의 정형 필드에 쉼표나 줄바꿈은 허용하지 않는다.
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/)
  const fields=line=>line.split(',').map(v=>v.trim().replace(/^"([^"]*)"$/,'$1'))
  if (fields(lines[0]).join(',')!==HEADER) throw Error('첫 줄은 '+HEADER+' 순서로 작성하세요.')
  const hours={}, seen=new Set()
  for (let i=1;i<lines.length;i++) {
    if (!lines[i].trim()) continue
    const row=fields(lines[i])
    const [code,date,hour,value]=row
    const where=(i+1)+'행 '
    if (row.length!==4) throw Error(where+'열은 4개여야 합니다.')
    if (!codes.has(code)) throw Error(where+'천안시 500m 격자 코드를 확인하세요.')
    if (!date && !hour && !value) continue // 다운로드한 양식에서 채우지 않은 코드 행
    if (!validDate(date) || !/^(?:[01]?\d|2[0-3])$/.test(hour)) throw Error(where+'날짜와 시각을 확인하세요.')
    const stamp=date+'T'+hour.padStart(2,'0')
    if (seen.has(code+stamp)) throw Error(where+'같은 격자와 시각이 중복됩니다.')
    seen.add(code+stamp)
    if (!value) continue
    if (!/^\d{1,7}$/.test(value)) throw Error(where+'인구는 0 이상 7자리 이하 정수로 입력하세요.')
    const counts=hours[stamp] ??= {}
    counts[code]=Number(value)
  }
  if (!Object.keys(hours).length) throw Error('인구가 입력된 행이 없습니다.')
  return hours
}

export function validateHour(record,stamp,codes) {
  if (record?.stamp!==stamp || record.timezone!=='Asia/Seoul' || !record.counts ||
      !Object.keys(record.counts).length || Object.entries(record.counts).some(([code,n])=>
        !codes.has(code) || !Number.isInteger(n) || n<0 || n>9999999)) throw Error('시간대별 집계 오류')
  return record.counts
}

export function prepareHourly(grid,roads,sites) {
  if (grid?.size!==500 || grid.crs!=='EPSG:5179' || roads?.access!==250) throw Error('격자·도로 기준 오류')
  const codes=new Set(), regions={}, byId=new Map(sites.map(s=>[s.id,s]))
  for (const [zone,record] of Object.entries(grid.regions)) {
    if (record.grid.length!==grid.codes[zone].length || record.excluded) throw Error('격자 수 오류')
    regions[zone]={cells:record.grid.map(([lon,lat],i)=>{
      const code=grid.codes[zone][i]
      if (!/^[가-힣]{2}\d{2}[ab]\d{2}[ab]$/.test(code) || codes.has(code)) throw Error('격자 코드 오류')
      codes.add(code)
      return {lon,lat,code}
    })}
  }
  attachRoads(regions,roads)
  validateDistricts(grid,regions,sites)
  const rows=[], districts=[]
  for (const [zone,record] of Object.entries(grid.regions)) {
    const district=record.rows.find(r=>atLevel(r,'gu')).name
    districts.push({zone,name:district})
    for (const row of record.rows.filter(r=>atLevel(r,'leaf'))) {
      const points=row.cells.map(i=>{
        const paths=regions[zone].roads[i]
        if (paths.some(([id,m,line])=>byId.get(id)?.region!==zone || !Number.isFinite(m) || m<0 ||
          !Array.isArray(line) || line.length<2)) throw Error('도로와 대피시설 불일치')
        return {...regions[zone].cells[i],paths}
      })
      const connected=points.filter(p=>p.paths.length).length
      rows.push({...row,district,zone,points,connected})
    }
  }
  return {rows:rows.sort((a,b)=>a.name.localeCompare(b.name,'ko')),codes,districts,byId}
}

export function countScope(points,counts) {
  let total=0,n=0,peak=0
  for (const {code} of points) {
    if (!Object.hasOwn(counts,code)) continue
    n++
    total+=counts[code]
    peak=Math.max(peak,counts[code])
  }
  return {n,total:n ? total : null,peak}
}

// 빈 합계와 실제 0인 합계를 CSV에서도 구별한다.
export function hourlySummary(rows,day,date) {
  const lines=['날짜,한국시각,법정구역코드,구,리·동,전체격자,관측격자,관측인구합계']
  for (const hour of clockHours) {
    if (!day[hour]) continue
    for (const r of rows) {
      const {n,total}=countScope(r.points,day[hour])
      lines.push([date,hour,r.code,r.district,r.name,r.points.length,n,total].join(','))
    }
  }
  return '\uFEFF'+lines.join('\r\n')
}

// 해당 날짜와 시간에 존재하는 관측값만 표시한다. 배정 인원은 히트맵 가중치에 영향을 주지 않는다.
export function hourlyLayer(rows,counts,peak) {
  if (!counts) {
    const layer=classify(rows.map(r=>({...r,n:r.points.length,demand:r.points.length||null})),'demand')
    return {...layer,meta:{title:'500m 격자 수',unit:'개'}}
  }
  const areas=rows.map(r=>{
    const {n,total}=countScope(r.points,counts)
    return {...r,n,demand:total}
  })
  const hot=rows.flatMap(r=>r.points.filter(p=>counts[p.code]>0).map(p=>({...p,heatWeight:counts[p.code]})))
  return {...classify(areas,'demand'),metric:'heat',meta:{title:'유동인구 히트맵',unit:'명'},hot,peak}
}

export function observedScenario(points,counts,sites,{speed,minutes,strategy}) {
  const cells=counts ? points.filter(p=>Object.hasOwn(counts,p.code)) : []
  if (!cells.length) return null
  const zone={cells,roads:cells.map(p=>p.paths)}
  return simulate(zone,sites,{speed,minutes,strategy,observations:cells.map(p=>counts[p.code])})
}

// 인구 없이도 원본 도로 형상 한 건을 검토할 수 있다. 배정·이동 인원은 만들지 않는다.
export function roadPreview(rows,byId) {
  let best
  for (const row of rows) for (const p of row.points) {
    for (const [id,meters,line] of p.paths) {
      const site=byId.get(id)
      if (!best || line.length>best.track.road.length) {
        best={id,meters,area:row.name,site:site.name,code:p.code,track:makeTrack(p,site,line)}
      }
    }
  }
  return best
}
