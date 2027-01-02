// 동일한 그래프와 시드를 3회 사용한다. 탐색시간과 공통 준비시간은 따로 기록한다.
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {decodeCity} from '../src/atlas/cityData.js'
import {computeCity,presets} from '../src/atlas/cityEngine.js'
import {cityCSV,cityReportHTML} from '../src/atlas/cityReport.js'

const methods={nsga:'NSGA-II',ga:'단일 GA',greedy:'탐욕법',random:'무작위',median:'P-Median 근사',mclp:'MCLP 근사'}
const seed=42
const repeats=3
const sum=(rows,value)=>rows.reduce((total,row)=>total+value(row),0)
const round=n=>Number(n.toFixed(3))
const middle=times=>{
  assert.ok(times.length===repeats && times.every(ms=>Number.isFinite(ms)&&ms>=0))
  return [...times].sort((a,b)=>a-b)[1]
}

function check(result) {
  const {settings,before,plans,people,older}=result
  assert.deepEqual(plans.map(p=>p.id).sort(),Object.keys(methods).sort())
  assert.equal(before.served,sum(result.beforeTrips,t=>t.n))
  assert.equal(before.older,sum(result.beforeTrips,t=>t.key%2*t.n))
  assert.ok(result.beforeTrips.every(t=>t.time<=settings.minutes*60))
  if(settings.fire) {
    assert.ok(result.blocked>0,'재난 차단 구간 누락')
    assert.ok(result.beforeTrips.every(t=>result.sites[-t.site-1].id!==settings.closedId),'폐쇄 시설 배정 감지')
  }
  for(const p of plans) {
    assert.ok(p.pins.length<=settings.count && new Set(p.ids).size===p.pins.length)
    assert.ok(p.pins.every(pin=>pin.assigned<=settings.capacity && pin.assigned>=0))
    assert.ok(p.flows.every(t=>t.time<=settings.minutes*60))
    assert.equal(sum(p.pins,pin=>pin.assigned),p.gain)
    assert.equal(sum(p.flows,t=>t.n),p.gain)
    assert.equal(p.served,before.served+p.gain)
    assert.equal(p.older,before.older+sum(p.flows,t=>t.key%2*t.n))
    assert.equal(sum(p.areas,a=>a.served),p.served)
    assert.equal(sum(p.areas,a=>a.servedOlder),p.older)
    assert.equal(sum(p.areas,a=>a.people??0),people)
    assert.equal(sum(p.areas,a=>a.older??0),older)
    for(const a of p.areas) {
      assert.equal(a.served+sum(Object.values(a.reasons),n=>n),a.people??0)
      assert.ok(a.servedOlder<=(a.older??0) && a.servedOlder<=a.served)
    }
  }
  // 소요시간을 제외한 배정·후보·평가 수는 반복마다 같아야 한다.
  return {before,blocked:result.blocked,eligible:result.eligible,
    choices:plans.map(({id,ids,served,older,tests,prepTests,pool,equity,saved})=>
      ({id,ids,served,older,tests,prepTests,pool,equity,saved}))}
}

function measure(graph,overrides) {
  const settings={...presets,minutes:10,count:3,seed,...overrides}
  let baseline,record
  const trials=[]
  for(let iteration=0;iteration<repeats;iteration++) {
    const start=performance.now()
    const result=computeCity(graph,settings)
    const total=performance.now()-start
    const snapshot=check(result)
    if(!baseline) {
      baseline=result
      record=snapshot
    } else assert.deepEqual(snapshot,record,'같은 시드의 배치 결과가 바뀌었습니다.')
    trials.push({total,prep:result.plans[0].prepMs,ms:Object.fromEntries(result.plans.map(p=>[p.id,p.ms]))})
  }
  // 기본안 HTML도 동일한 중앙값을 사용한다.
  for(const plan of baseline.plans) {
    plan.ms=middle(trials.map(t=>t.ms[plan.id]))
    plan.prepMs=middle(trials.map(t=>t.prep))
  }
  return {baseline,trials}
}

function incident(result) {
  const pin=result.plans.find(p=>p.id==='nsga').pins[0]
  assert.ok(pin,'기본 NSGA-II 1번 후보 누락')
  const use=new Map()
  for(const t of result.beforeTrips) use.set(t.site,(use.get(t.site)??0)+t.n)
  const [id]=[...use.keys()].sort((a,b)=>use.get(b)-use.get(a)||b-a)
  const site=result.sites[-id-1]
  assert.ok(site?.id && site.name,'기본안의 최다 배정 시설 누락')
  return {closedId:site.id,closed:site.name,fire:{lon:pin.lon,lat:pin.lat,radius:250}}
}

function quote(v) {
  let text=String(v??'').replace(/[\r\n\t]/g,' ')
  if(typeof v==='string' && /^[\s\p{Cc}\p{Cf}]*[=+@-]/u.test(text.normalize('NFKC'))) text="'"+text
  return '"'+text.replaceAll('"','""')+'"'
}

export function benchmark(graph) {
  const rows=[['실험','기법','시드','반복 수','제한시간(분)','신규 정원(명/곳)','고령 가중치(%)','토지 기준',
    '신호 대기(초)','혼잡 가중치(%)','폐쇄 시설','재난 경도','재난 위도','반경(m)','차단 구간 수',
    '분석 인구','65세 이상 인구','설치 전 배정','설치 후 배정','전체 증가','배정률(%)','설치 전 고령층','설치 후 고령층','고령층 증가',
    '10%p 이상 개선 구역','미배정','추가 배정 평균 보행(초)','정원 미적용 추가 도달','검토 후보 수','공통 후보 수',
    '공통 사전 평가 수','개별 평가 수','공통 준비 중앙값(ms)','개별 탐색 중앙값(ms)',
    '개별 탐색 1회(ms)','개별 탐색 2회(ms)','개별 탐색 3회(ms)','시나리오 전체 중앙값(ms)','실제 추가 수',
    ...[1,2,3].flatMap(i=>['구역','경도','위도','추가 배정'].map(s=>i+'번 '+s))]]
  let base
  for(const [label,settings] of [
    ['기본',{}],['20분',{minutes:20}],['고령층 우선',{priority:100}],
    ['시설 폐쇄 및 화재',null],['토지 우선 검토',{land:'priority'}]
  ]) {
    const {baseline:r,trials}=measure(graph,settings??incident(base))
    base??=r
    const s=r.settings
    const elapsed=round(middle(trials.map(t=>t.total)))
    for(const p of r.plans) {
      rows.push([label,methods[p.id],seed,repeats,s.minutes,s.capacity,s.priority,s.land,s.delay,s.crowd,
        s.closed,s.fire?.lon,s.fire?.lat,s.fire?.radius,r.blocked,r.people,r.older,
        r.before.served,p.served,p.gain,round(100*p.served/r.people),r.before.older,p.older,p.older-r.before.older,
        p.equity,r.people-p.served,p.gain?round(sum(p.flows,t=>t.time*t.n)/p.gain):null,p.coverage,
        r.eligible,p.pool,p.prepTests,p.tests,round(p.prepMs),round(p.ms),...trials.map(t=>round(t.ms[p.id])),elapsed,
        p.pins.length,...[0,1,2].flatMap(i=>{
          const pin=p.pins[i]
          if(!pin) return [null,null,null,null]
          return [graph.areas[pin.code].gu+' '+pin.name,pin.lon,pin.lat,pin.assigned]
        })])
    }
    console.log(label,'설치 전',r.before.served,'NSGA-II 배정',r.plans.find(p=>p.id==='nsga').served,
      '전체 계산 중앙값',elapsed,'ms')
  }
  assert.equal(rows.length,31)
  assert.ok(rows.every(row=>row.length===rows[0].length))
  const csv='\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n'
  return {csv,report:cityReportHTML(base,'nsga'),areas:cityCSV(base,'nsga')}
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const root=new URL('../../../',import.meta.url)
  const file=new URL('.tmp/atlas-city/city.json',root)
  const graph=await decodeCity(JSON.parse(readFileSync(file,'utf8')))
  const {csv,report,areas}=benchmark(graph)
  const output=new URL('output/pdf/',root)
  mkdirSync(output,{recursive:true})
  for(const [name,content] of [['성능비교.csv',csv],['기본.html',report],['기본.csv',areas]]) {
    writeFileSync(new URL('천안시-통합-'+name,output),content)
  }
}
