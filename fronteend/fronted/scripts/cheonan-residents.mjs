// 로컬 연구용 내보내기. 공개 지도와 같은 검산을 통과한 집계값만 사용한다.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {prepareHourly} from '../src/atlas/hourly.js'
import {choices, prepareResidents, residentsCsv} from '../src/atlas/residents.js'

const root = new URL('../../../', import.meta.url)
const read = path => JSON.parse(readFileSync(new URL(path, root), 'utf8'))
const asset = key => read('supabase/functions/atlas-hourly/assets/'+key+'.json')
const shelters = read('fronteend/fronted/public/data/shelters.json')
const {rows} = prepareHourly(asset('grid'), asset('roads'), shelters)
const study = prepareResidents(rows, asset('residents'), shelters)
const {plans, cells, model} = study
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
  }
}

const header = ['GRID_CD','법정리코드','격자중심경도','격자중심위도','기준일','추정인구','설치 전 추정 배정',
  ...columns.map(name => name+' 설치 후')]
const grid = [header]
for (const c of cells.values()) {
  const count = map => c.people == null ? '' : (map.get(c.code) ?? 0)
  grid.push([c.code, c.owner, c.lon, c.lat, model.registration, c.people, count(plans.people.existing),
    ...keys.map(k => count(plans[k].assigned))])
}

const output = new URL('output/pdf/', root)
mkdirSync(output, {recursive:true})
const save = (filename, contents) => writeFileSync(new URL('천안시-상주인구-'+filename, output), contents)
save('설치전후.csv', residentsCsv(study))
save('500m.csv', '\uFEFF'+grid.map(row => row.join(',')).join('\r\n')+'\r\n')
save('후보지.geojson', JSON.stringify({
  type:'FeatureCollection', attribution:model.attribution, features:[...sites.values()]
}, null, 2)+'\n')
console.log('법정리', plans.people.areas.length, '격자', cells.size, '후보 교차점', sites.size)
