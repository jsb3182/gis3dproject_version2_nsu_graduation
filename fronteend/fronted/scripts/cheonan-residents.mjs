// 로컬 연구용 내보내기. 공개 지도와 같은 검산을 통과한 집계값만 사용한다.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {prepareHourly} from '../src/atlas/hourly.js'
import {prepareResidents, residentsCsv} from '../src/atlas/residents.js'

const root = new URL('../../../', import.meta.url)
const read = path => JSON.parse(readFileSync(new URL(path, root), 'utf8'))
const asset = key => read('supabase/functions/atlas-hourly/assets/'+key+'.json')
const shelters = read('fronteend/fronted/public/data/shelters.json')
const {rows} = prepareHourly(asset('grid'), asset('roads'), shelters)
const detailed=process.argv.includes('--homes')
const timed = detailed || process.argv.includes('--relief')
const study = prepareResidents(rows,detailed ? read('.tmp/atlas-homes/homes.json') : asset(timed?'relief':'residents'),shelters)
const {plans, cells, model, options:choices} = study
const keys = Object.keys(choices)
const columns = keys.map(k => choices[k].label)
const sites = new Map()
for (const k of keys) {
  for (const p of plans[k].pins) {
    if (!sites.has(p.id)) {
      sites.set(p.id, {
        type:'Feature',
        geometry:{type:'Point', coordinates:[p.lon, p.lat]},
        properties:{
          osm_node:String(p.id), 법정리코드:p.code, 법정리:p.area, 가정정원:p.capacity,
          구분:'현장 검토용 교차점', ...Object.fromEntries(columns.map(name => [name, null]))
        }
      })
    }
    sites.get(p.id).properties[choices[k].label] = p.gain
    if(timed) sites.get(p.id).properties[choices[k].label+' 고령층'] = p.older
  }
}

const header = ['GRID_CD','법정리코드','격자중심경도','격자중심위도','기준일','추정인구','설치 전 추정 배정',
  ...columns.map(name => name+' 설치 후')]
const grid = [header]
if(timed) header.push('65세 이상 추정인구')
if(detailed) {
  header.splice(0,4,'연구용 번호 또는 격자','법정리코드','대표점 경도','대표점 위도')
  header.push('출발점 구분','기존 일반 최단초','기존 고령 최단초',...columns.flatMap(k=>[k+' 일반 최단초',k+' 고령 최단초']))
}
for (const c of cells.values()) {
  const count = map => c.people == null ? '' : (map.get(c.code) ?? 0)
  grid.push([c.code, c.owner, c.lon, c.lat, model.registration, c.people, count(plans.people.existing),
    ...keys.map(k => count(plans[k].assigned))])
  if(timed) grid.at(-1).push(c.older)
  if(detailed) {
    const pair=t=>t?t.map(tick=>tick/100):['','']
    const base=model.nearest[c.code]
    grid.at(-1).push(c.kind?'주거동':'보완 격자',...pair(base),...keys.flatMap(k=>pair(model.plans[k].nearest[c.code]??base)))
  }
}

const output = new URL('output/pdf/', root)
mkdirSync(output, {recursive:true})
const prefix = detailed?'천안시-건물기반-':timed?'천안시-경사보정-':'천안시-상주인구-'
const save = (filename, contents) => writeFileSync(new URL(prefix+filename, output), contents)
const csv = rows => '\uFEFF'+rows.map(row=>row.join(',')).join('\r\n')+'\r\n'
save('설치전후.csv', residentsCsv(study))
save(detailed?'출발지별시간.csv':'500m.csv', csv(grid))
if(detailed) save('상세분석.json',JSON.stringify(model))
save('후보지.geojson', JSON.stringify({
  type:'FeatureCollection', attribution:model.attribution, features:[...sites.values()]
}, null, 2)+'\n')
if (timed) {
  const history = [['구','연도','전체 화재','건축·구조물 화재','장소가 주거인 화재']]
  for(const d of study.history.districts) {
    for(const y of d.years) history.push([d.name,y.year,y.total,y.structural,y.housing])
  }
  save('화재이력.csv',csv(history))
  const summary = [['목표','후보 A','후보 B','후보 C','설치 전','설치 후','추가 인원','고령층 설치 전','고령층 설치 후',
    '고령층 증가','배정률 10%p 이상 개선 리','화재 이력 가중 개선(%p)','시간 절감(인·분)']]
  const features=[]
  for(const k of keys) {
    const p=plans[k], name=choices[k].label
    summary.push([name,...p.pins.map(pin=>pin.area),p.before,p.after,p.gain,p.oldBefore,p.oldBefore+p.older,
      p.older,p.fair,p.exposure.toFixed(2),(model.plans[k].scores[3]/6000).toFixed(2)])
    for(const [code,n,id,meters,start,road,group,ticks,ascent] of model.plans[k].routes) {
      const pin=p.candidates.get(id)
      features.push({type:'Feature',properties:{배치안:name,후보:pin.area,[detailed?'출발번호':'GRID_CD']:code,연령:group?'65세 이상':'65세 미만',
        배정인원:n,연결포함거리m:meters,누적상승m:ascent,도착초:ticks.at(-1)/100,좌표별누적초:ticks.map(t=>t/100)},
        geometry:{type:'LineString',coordinates:[start,...(detailed?road.map(i=>model.vertices[i]):road),[pin.lon,pin.lat]]}})
    }
  }
  save('배치안.csv',csv(summary))
  save('신규경로.geojson',JSON.stringify({type:'FeatureCollection',attribution:model.attribution,features})+'\n')
}
console.log('법정리', plans.people.areas.length, '출발점', cells.size, '후보 교차점', sites.size)
