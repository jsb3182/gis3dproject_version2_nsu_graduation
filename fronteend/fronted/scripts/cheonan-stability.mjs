// node scripts/cheonan-stability.mjs
// 각 실행에서 공통 후보 선별은 1번만 수행한다. 알고리즘별 시간에 이를 중복 합산하지 않는다.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {decodeCity} from '../src/atlas/cityData.js'
import {computeCity,presets} from '../src/atlas/cityEngine.js'
import {combination,describe,frequency,meanWalking} from './lib/stability.mjs'

const methods={nsga:'NSGA-II',ga:'단일 GA',greedy:'탐욕법',random:'무작위',median:'P-Median 근사',mclp:'MCLP 근사'}
const seeds=[42,73,101,257,509,887,1223,2687,4001,6173,9973,15731,27103,44131,65537,99181,131071,196613,524287,1048573]
const scenarios=[
  ['기본',3887,0],
  ['고령층 우선',3887,100],
  ['정원 확대',10000,0]
]
const metrics={served:'설치 후 배정(명)',older:'설치 후 고령층(명)',gain:'신규 배정(명)',aged:'신규 고령층(명)',
  seconds:'신규 인원 가중 평균 보행(초)',ms:'개별 탐색(ms)',prepMs:'공통 후보 준비(ms)',tests:'개별 평가 수'}
const stats={n:'유효 시드 수',min:'최소',q1:'25백분위',median:'중앙값',q3:'75백분위',max:'최대',mean:'평균',sd:'모표준편차'}
const metricKeys=Object.keys(metrics)
const statKeys=Object.keys(stats)

function csv(rows) {
  const quote=v=>{
    let text=String(v??'').replace(/[\r\n\t]/g,' ')
    if(typeof v==='string'&&/^[\s\p{Cf}\p{Cc}]*[=+@-]/u.test(text.normalize('NFKC'))) text="'"+text
    return '"'+text.replaceAll('"','""')+'"'
  }
  assert.ok(rows.every(row=>row.length===rows[0].length))
  return '\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n'
}

function trial(graph,options) {
  const start=performance.now()
  const result=computeCity(graph,options)
  const elapsed=performance.now()-start
  const {plans,before,settings,people,older,eligible}=result
  assert.equal(settings.seed,options.seed)
  assert.deepEqual(plans.map(p=>p.id).sort(),Object.keys(methods).sort())
  const records=plans.map(p=>{
    assert.equal(p.ids.length,settings.count)
    assert.equal(combination(p.ids),combination(p.pins.map(pin=>pin.id)))
    assert.ok(p.pins.every(pin=>pin.assigned>=0 && pin.assigned<=settings.capacity))
    assert.ok(p.flows.every(t=>t.time<=settings.minutes*60))
    assert.equal(p.pins.reduce((s,pin)=>s+pin.assigned,0),p.gain)
    assert.equal(p.served,before.served+p.gain)
    assert.equal(p.older,before.older+p.flows.reduce((s,t)=>s+t.key%2*t.n,0))
    assert.equal(p.prepMs,plans[0].prepMs)
    assert.equal(p.prepTests,plans[0].prepTests)
    assert.equal(p.pool,plans[0].pool)
    const {id,served,older,gain,ms,prepMs,tests}=p
    return {id,served,older,gain,aged:older-before.older,ms,prepMs,tests,
      seconds:meanWalking(p.flows,p.gain),combo:combination(p.ids),
      sites:[...p.pins].sort((a,b)=>a.id-b.id).flatMap(pin=>[
        pin.id,graph.areas[pin.code].gu+' '+pin.name,pin.lon,pin.lat,pin.assigned])}
  })
  const common=[people,older,before.served,before.older,eligible,plans[0].pool,plans[0].prepTests]
  return {common,records,elapsed}
}

const root=new URL('../../../',import.meta.url)
const bytes=readFileSync(new URL('.tmp/atlas-city/city.json',root))
const hash=createHash('sha256').update(bytes).digest('hex')
const graph=await decodeCity(JSON.parse(bytes.toString('utf8')))
const header=['시나리오','기법','제한시간(분)','시설 수','정원(명/곳)','고령 가중치(%)','토지 기준','신호 대기(초)',
  '혼잡 가중치(%)','분석 인구','65세 이상','설치 전 배정','설치 전 고령층','검토 후보 수','공통 후보 수','공통 사전 평가 수']
const raw=[[...header,'시드',...Object.values(metrics),'6기법 포함 전체 실행(ms)','후보 조합(노드 순)',
  ...[1,2,3].flatMap(i=>['노드','구역','경도','위도','배정 인원'].map(name=>i+'번 '+name)),
  '주민등록 기준일','보행망 기준일','입력 SHA-256','Node.js 버전']]
const summary=[[...header,'전체 시드 수','서로 다른 조합 수','최다 선택 횟수','최다 선택 비율(%)','공동 최다 조합 수','최다 조합(노드 순)',
  ...metricKeys.flatMap(key=>statKeys.map(s=>metrics[key]+' '+stats[s]))]]
assert.equal(new Set(seeds).size,20)

for(const [scenario,capacity,priority] of scenarios) {
  const options={...presets,minutes:10,count:3,capacity,priority,land:'review',delay:15,crowd:0}
  const byMethod=new Map(Object.keys(methods).map(id=>[id,[]]))
  const prefix=id=>[scenario,methods[id],options.minutes,options.count,capacity,priority,
    options.land,options.delay,options.crowd,...shared]
  let shared
  for(const seed of seeds) {
    const {common,records,elapsed}=trial(graph,{...options,seed})
    shared??=common
    assert.deepEqual(common,shared,'시드별 분석 인구 또는 공통 후보 조건 불일치')
    for(const row of records) {
      byMethod.get(row.id).push(row)
      raw.push([...prefix(row.id),seed,...metricKeys.map(k=>row[k]),elapsed,row.combo,...row.sites,
        graph.registration,graph.osm,hash,process.version])
    }
  }
  for(const [id,rows] of byMethod) {
    assert.equal(rows.length,seeds.length)
    const {unique,peak,modes}=frequency(rows.map(r=>r.combo))
    const distributions=metricKeys.flatMap(k=>{
      const distribution=describe(rows.map(row=>row[k]))
      return statKeys.map(s=>distribution[s])
    })
    summary.push([...prefix(id),seeds.length,unique,peak,100*peak/seeds.length,modes.length,modes.join(' | '),...distributions])
    const range=k=>describe(rows.map(r=>r[k]))
    console.log(scenario,methods[id],'배정 중앙값',range('served').median,'고령층',range('older').median,
      '조합 수',unique,'최다 선택',peak,'개별 탐색 중앙값(ms)',range('ms').median.toFixed(3))
  }
}

assert.equal(raw.length,361)
assert.equal(summary.length,19)
const files=[['원시.csv',csv(raw)],['요약.csv',csv(summary)]]
const output=new URL('output/pdf/',root)
mkdirSync(output,{recursive:true})
for(const [name,contents] of files) writeFileSync(new URL('천안시-다중시드-'+name,output),contents)
