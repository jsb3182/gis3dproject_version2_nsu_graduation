// 관외 주간 이동 건수와 격자 수요 가정은 별도로 처리한다. 예측치를 체류 인원으로 변환하지 않는다.
import {STORAGE} from './endpoints.js'

export const activityBase=STORAGE+'v6/'
export const uses={home:'상주 기준',work:'공장·업무',edu:'교육연구',retail:'근린·판매',mixed:'복합'}
export const weights={count:'건물 수 비례',sqrt:'건물 수 제곱근',equal:'대상 격자 균등'}
export const modelNames={lag1:'직전 주',mean4:'4주 평균',seasonal:'52주 전',ridge:'릿지 회귀',forest:'랜덤 포레스트',xgb:'XGBoost'}
const categories=['edu','retail','work']
const sum=list=>list.reduce((s,x)=>s+x,0)
const valid=n=>Number.isFinite(n)&&n>=0
const integer=n=>Number.isSafeInteger(n)&&n>=0
function keys(obj,expected) {
  return obj&&Object.keys(obj).length===expected.length&&expected.every(k=>Object.hasOwn(obj,k))
}
function check(test) {
  if(!test) throw Error('건물 용도와 이동량 분석 자료의 형식을 확인하세요.')
}
export function validateActivity(graph,study) {
  check(keys(study,['version','city','date','counts','audit','forecast'])&&study.version===1&&
    study.city==='v5'&&study.date==='2026-12-09'&&keys(study.counts,categories)&&keys(study.audit,categories))
  for(const key of categories) {
    const list=study.counts[key], stats=study.audit[key]
    check(Array.isArray(list)&&list.length===graph.cells.length&&list.every(integer)&&
      keys(stats,['ledger','matched','used'])&&Object.values(stats).every(integer)&&
      stats.ledger>=stats.matched&&stats.matched>=stats.used&&stats.used===sum(list)&&stats.used>0)
  }
  const f=study.forecast,week=s=>/^20\d\d\.(0[1-9]|1[012])\.[1-5]주차$/.test(s)
  check(keys(f,['version','source','weeks','last','next','validation','series'])&&f.version===1&&
    f.source==='통신 모바일 인구이동량 통계'&&integer(f.weeks)&&f.weeks>=205&&week(f.last)&&week(f.next)&&
    keys(f.validation,['start','end','weeks'])&&f.validation.weeks===48&&week(f.validation.start)&&week(f.validation.end)&&
    f.validation.start<f.validation.end&&f.validation.end<f.last&&f.last<f.next&&Array.isArray(f.series)&&f.series.length===4)
  const labels=new Set()
  for(const r of f.series) {
    check(keys(r,['gu','flow','selected','predicted','index','trend','models'])&&
      ['동남구','서북구'].includes(r.gu)&&['유입','유출'].includes(r.flow)&&valid(r.index)&&
      Array.isArray(r.trend)&&r.trend.length===12&&r.trend.every(valid)&&Array.isArray(r.models)&&
      r.models.length===6&&new Set(r.models.map(m=>m.id)).size===6)
    labels.add(r.gu+r.flow)
    for(const m of r.models) check(keys(m,['id','wape','mae','predicted'])&&Object.hasOwn(modelNames,m.id)&&
      valid(m.wape)&&valid(m.mae)&&integer(m.predicted)&&m.predicted%100===0)
    check(r.models.some(m=>m.id===r.selected&&r.predicted===m.predicted&&m.wape===Math.min(...r.models.map(x=>x.wape))))
  }
  check(labels.size===4)
  return study
}

export async function loadActivity(graph) {
  const response=await fetch(activityBase+'activity.json',{credentials:'omit',signal:AbortSignal.timeout(10000)})
  if(!response.ok) throw Error('주간 이동량과 건물 자료를 불러오지 못했습니다.')
  return validateActivity(graph,await response.json())
}

// 최대 잔여법. 동률이면 기존 출발점 순서로 배분해 모든 기기에서 정수 합계를 보존한다.
function allocate(n,shares) {
  const total=sum(shares)
  if(!(total>0)) throw Error('해당 구의 건축물 배분 근거가 없습니다.')
  const q=shares.map(v=>v*n/total), out=q.map(Math.floor)
  const order=q.map((_,i)=>i).sort((i,j)=>(q[j]-out[j])-(q[i]-out[i])||i-j)
  for(const i of order.slice(0,n-sum(out))) out[i]++
  return out
}

export function activityScenarios(graph,study,options={}) {
  const {activity='home',percent=5,weight='count',connected=false}=options
  if(!Object.hasOwn(uses,activity)||![5,10].includes(percent)||!Object.hasOwn(weights,weight)||typeof connected!=='boolean')
    throw Error('인구 집중 유형과 비율을 확인하세요.')
  const {cells,areas}=graph
  const home={id:'home',cells,areas,assigned:0,net:0}
  const next=categories.concat('mixed').map(id=>({id,cells:cells.map(c=>({...c})),
    areas:Object.fromEntries(Object.entries(areas).map(([k,r])=>[k,{...r}])),assigned:0,net:0}))
  for(const gu of ['44131','44133']) {
    const ids=cells.map((_,i)=>i).filter(i=>cells[i].code.startsWith(gu)&&(!connected||cells[i].node>=0))
    const young=ids.map(i=>cells[i].people-cells[i].older)
    const n=Math.round(sum(young)*percent/100)
    if(!n) continue
    const removed=allocate(n,young)
    const shares=categories.map(key=>ids.map(i=>{
      const v=study.counts[key][i]
      return weight==='count'?v:weight==='sqrt'?Math.sqrt(v):Number(v>0)
    }))
    const totals=shares.map(sum)
    if(totals.includes(0)) throw Error('활동 시설이 없는 구입니다.')
    // 복합 가정은 구별로 세 용도에 각 1/3씩 부여한다. 건물 수가 많은 용도의 독점을 피한다.
    shares.push(ids.map((_,i)=>sum(totals.map((total,k)=>shares[k][i]/total))))
    for(const [k,s] of next.entries()) {
      const added=allocate(n,shares[k])
      s.assigned+=n
      for(const [j,i] of ids.entries()) {
        const delta=added[j]-removed[j], cell=s.cells[i]
        cell.people+=delta
        s.areas[cell.code].people+=delta
        s.net+=Math.max(0,delta)
        if(cell.people<cell.older||!integer(cell.people)) throw Error('격자 연령별 배분 오류')
      }
    }
  }
  return [home,...next]
}

export function activitySummary(graph,study,scenario) {
  const {id,assigned,net,cells}=scenario
  const points=cells.map(({lon,lat,code,people,older},i)=>({lon,lat,code,people,older,home:graph.cells[i].people}))
  const baseline=Object.fromEntries(Object.entries(graph.areas).map(([code,a])=>[code,a.people]))
  return {id,assigned,net,points,baseline,forecast:study.forecast,audit:study.audit,
    unlinked:sum(cells.filter(c=>c.node<0).map(c=>c.people))}
}

// 출발지에 남은 인원으로 오해하지 않도록 이동 중인 사람과 미배정을 합친 누적 미도착을 표시한다.
export function remainingPoints(result,plan,seconds,after,seniors) {
  const points=result.activity.points.map(p=>({...p,people:seniors?p.older:p.people}))
  for(const trips of after?[result.beforeTrips,plan.flows]:[result.beforeTrips]) {
    for(const t of trips) if(t.time<=seconds&&(!seniors||t.key%2)) points[t.key>>1].people-=t.n
  }
  return points
}
