// 통계는 기존 배정 결과를 원래 출발 격자별로 집계한다. 구역 안 정원과 배정 대상 시설은 다를 수 있다.
export const measures = {
  missing:{title:'미배정 인구',unit:'명',gap:true},
  heat:{title:'미배정 히트맵',unit:'명',gap:true},
  rate:{title:'도로 배정률',unit:'%',limit:100},
  demand:{title:'모의 인구',unit:'명'},
  count:{title:'대피시설 수',unit:'곳'},
  capacity:{title:'시설 정원',unit:'명'},
  density:{title:'면적당 정원',unit:'명/km²'},
  walking:{title:'평균 이동 시간',unit:'분',gap:true}
}
export const gapColors = ['#fff1c7','#ffcf7a','#f98e49','#e44c36','#a51631']
export const supplyColors = ['#dbf1ed','#8fdacc','#39b7ae','#087e89','#16466d']
export const noData = '#bbc5d0'
export const heatColors = ['#fff0ac','#ffc943','#ff7b30','#e53530','#9d153c']
export const statistic = (value,unit='') => value == null ? '자료 없음' :
  value.toLocaleString('ko-KR',{maximumFractionDigits:1})+unit
const isLeaf = row=>row.code.length===10 || row.name.endsWith('동')
export const levels = {gu:'구',town:'읍면동',leaf:'리·동'}
export const atLevel = (row,level) => level==='gu' ? row.code.length===5 :
  level==='town' ? row.code.length===8 : isLeaf(row)

export function validateDistricts(data,regions,sites) {
  if (data?.version!==1 || !data.regions) throw Error('경계 자료 버전 오류')
  for (const zone of ['34011','34012']) {
    const record=data.regions[zone]
    const cells=regions[zone].cells
    const local=sites.filter(s=>s.region===zone)
    if (!record || record.grid.length!==cells.length || record.grid.some(([x,y],i)=>x!==cells[i].lon || y!==cells[i].lat)
      || Object.keys(record.facilities).length!==local.length || local.some(s=>{
        const p=record.facilities[s.id]
        return !p || s.lon!==p[0] || s.lat!==p[1]
      })) throw Error('경계와 분석 기준 불일치')
    const gu=record.rows.filter(r=>atLevel(r,'gu'))
    if (gu.length!==1 || gu[0].cells.length+record.excluded!==cells.length ||
      new Set(record.rows.map(r=>r.code)).size!==record.rows.length) throw Error('구역 코드 불일치')
    for (const level of Object.keys(levels)) {
      const rows=record.rows.filter(r=>atLevel(r,level))
      for (const field of ['cells','sites']) {
        const ids=rows.flatMap(r=>r[field])
        const unique=new Set(ids)
        const targets=field==='cells' ? gu[0].cells : local.map(s=>s.id)
        if (unique.size!==ids.length || ids.length!==targets.length || targets.some(id=>!unique.has(id)) ||
            (field==='cells' && ids.some(i=>!cells[i]))) throw Error('소속 중복 또는 누락')
      }
    }
  }
  return data
}

export function totals(rows) {
  const result={area:0,count:0,capacity:0,n:0,demand:0,assigned:0,minutes:0}
  for (const r of rows) for (const key of Object.keys(result)) result[key]+=r[key] ?? 0
  const {demand,assigned,capacity,area,minutes,n}=result
  return {...result,demand:n ? demand : null,assigned:n ? assigned : null,
    missing:n ? demand-assigned : null,rate:demand ? assigned/demand*100 : null,
    density:area ? capacity/area : null,walking:assigned ? minutes/assigned : null}
}

export function districtRows(data,comparisons,sites) {
  const lookup=new Map(sites.map(s=>[s.id,s]))
  const rows=[]
  for (const [zone,region] of Object.entries(data.regions)) {
    const {cells}=comparisons.find(c=>c.key===zone).stats
    const district=region.rows.find(r=>atLevel(r,'gu')).name
    for (const row of region.rows) {
      const points=row.cells.map(i=>cells[i])
      const facilities=row.sites.map(id=>lookup.get(id))
      const stats=totals([{area:row.area,count:facilities.length,
        capacity:facilities.reduce((n,s)=>n+(s.capacity||0),0),n:points.length},
        ...points.map(c=>({demand:c.population,assigned:c.served,
          minutes:c.paths.reduce((n,r)=>n+r.people*r.duration,0)}))])
      rows.push({...row,...stats,points,facilities,district,zone})
    }
  }
  return rows
}

// 표시 범위 안에서 같은 간격으로 5개 등급을 나눈다. 분모가 없는 배정률은 무자료로 보인다.
export function classify(rows,metric) {
  const meta=measures[metric]
  const field=metric==='heat' ? 'missing' : metric
  const range=Math.max(0,...rows.map(r=>r[field]??0))
  const ceiling=meta.limit ?? (range ? Math.ceil(range/5)*5 : 0)
  const colors=meta.gap ? gapColors : supplyColors
  const buckets=colors.map((color,i)=>({color,min:ceiling*i/5,max:ceiling*(i+1)/5}))
  const areas=rows.map(row=>{
    const value=row[field]
    const color=value==null ? noData : colors[ceiling ? Math.min(4,Math.floor(5*value/ceiling)) : 0]
    return {...row,value,color}
  }).sort((a,b)=>(b.value??-1)-(a.value??-1)||a.name.localeCompare(b.name,'ko'))
  const hot=metric==='heat' ? rows.flatMap(r=>r.points).filter(c=>c.population>c.served) : []
  const peak=Math.max(0,...hot.map(c=>c.population-c.served))
  return {metric,areas,meta,ceiling,buckets,hot,peak,summary:totals(rows)}
}

export function districtCSV(layer,cfg,week) {
  const rows=[['기준 주차','이동 한도(분)','속도(km/h)','격자당 기본 수요','배정 모형','법정구역 코드','구','구역명',
    '면적(km²)','시설 수','등록 정원','정원(명/km²)','격자 수','모의 인구','배정','미배정','배정률(%)','인원 가중 이동시간(분)'],
    ...layer.areas.map(r=>[week,cfg.minutes,cfg.speed,cfg.demand,cfg.strategy,r.code,r.district,r.name,
      r.area,r.count,r.capacity,r.density?.toFixed(2),r.n,r.demand,r.assigned,r.missing,r.rate?.toFixed(2),r.walking?.toFixed(2)])]
  return '\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v??'').replace(/^[=+\-@\t\r]/,m=>"'"+m).replaceAll('"','""')+'"').join(',')).join('\r\n')
}
