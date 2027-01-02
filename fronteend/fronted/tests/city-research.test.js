import test from 'node:test'
import assert from 'node:assert/strict'
import {computeCity} from '../src/atlas/cityEngine.js'
import {researchLayer,riskShare,routeImpact} from '../src/atlas/cityResearch.js'
import {tripsFor,cityFrame} from '../src/atlas/cityPlayback.js'
import {cityReportHTML,cityCSV} from '../src/atlas/cityReport.js'

const xy=x=>({lon:127+x/1e6,lat:36})
const region=(name,people,older=0)=>({name,people,older,gu:'테스트'})
const stats=(total,gnn)=>({total,gnn,reachable:gnn,logistic:gnn,unlinked:0,missed:0,falsePositive:0})
const ai={...stats(2,1),areas:{A:stats(1,1),B:stats(1,0),C:stats(0,0)}}
const data={
  areas:{A:region('동',12,3),B:region('리',9,0),C:region('결측',null,null)},
  controls:[],nodes:[0,0,10000,0],links:[],sites:[],
  cells:[{code:'A',node:0,access:0,people:12,older:3,...xy(0)},{code:'B',node:1,access:0,people:9,older:0,...xy(10000)}],
  candidates:[{id:0,...xy(0),code:'A',land:{status:'review'}},{id:1,...xy(10000),code:'B',land:{status:'review'}}]
}
test('AI 목표는 별도 배치안만 바꾸고 기존 기법의 후보·평가 횟수·배정을 보존한다',()=>{
  const original=computeCity(data,{count:1}), updated=computeCity(data,{count:1},ai)
  const {plans}=updated, alt=plans.find(p=>p.id==='ai')
  assert.equal(plans.length,7)
  for(const [i,p] of original.plans.entries()) {
    assert.deepEqual(plans[i].ids,p.ids)
    assert.equal(plans[i].tests,p.tests)
    assert.equal(plans[i].served,p.served)
  }
  assert.deepEqual(plans[0].ids,[0])
  assert.deepEqual(alt.ids,[1])
  assert.equal(alt.vulnerable,9)
  assert.equal(alt.older,0)
  assert.equal(alt.gain,alt.pins[0].assigned)
  assert.equal(cityFrame(tripsFor(updated,alt,'',false),600,true).total,9)
  assert.equal(cityFrame(tripsFor(updated,alt,'',false),600,false).dots.length,0)
  const html=cityReportHTML(updated,'ai'), csv=cityCSV(updated,'ai')
  assert.match(html,/NSGA-II AI 연계안/)
  assert.match(html,/취약도 점수/)
  assert.doesNotMatch(html,/undefined|NaN|Infinity/)
  assert.match(csv,/GNN 누락/)
  assert.match(csv,/기본 10분 보행망 도달/)
  const [hdr,...rows]=csv.trim().split('\r\n')
  assert.ok(rows.every(row=>row.split('","').length===hdr.split('","').length))
})
test('미집계 구역은 지도에서 회색이며 미도달률과 오판·누락률이 구분된다',()=>{
  const sample={...stats(10,7),falsePositive:1,missed:1}
  assert.equal(riskShare(sample),.3)
  assert.equal(riskShare(sample,'mismatch'),.2)
  const layer=researchLayer(['A','B','C','X'].map(code=>({code})),ai,'gnn')
  assert.deepEqual(layer.areas.map(r=>r.value),[0,100,null,null])
  assert.equal(layer.areas[2].color,'#cbd2da')
})
test('동일 목적지에서 실제로 경로가 바뀐 인원만 우회 재생에 포함한다',()=>{
  const network={
    areas:{A:region('동',10)},cells:[{code:'A',node:0,people:10,older:0,access:0,...xy(0)}],
    sites:[{id:'s',name:'시설',capacity:10,node:1,access:0,...xy(2000)}],candidates:[],
    nodes:[0,0,2000,0,0,1000,2000,1000],controls:[],
    links:[0,1,18000,18000,0, 0,2,11200,11200,0, 2,3,18000,18000,0, 1,3,11200,11200,0],
  }
  for(const mode of ['fire','flood','congestion']) {
    const incident={...xy(1000),radius:50}
    const opt=mode==='congestion'?{bottleneck:{...incident,penalty:300}}:{fire:{...incident,kind:mode,growth:2,delay:60}}
    const r=computeCity(network,opt),plan=r.plans[0]
    const totals=routeImpact(r,plan)
    assert.equal(totals.diverted,10)
    assert.equal(totals.delayed,10)
    assert.equal(cityFrame(tripsFor(r,plan,'',false,true),600,true).before,10)
    assert.match(cityReportHTML(r,plan.id),/우회 10명/)
  }
  const delayed=computeCity(network,{bottleneck:{...xy(1000),radius:40,penalty:10}})
  const plan=delayed.plans[0]
  assert.equal(routeImpact(delayed,plan).delayed,10)
  assert.equal(routeImpact(delayed,plan).diverted,0)
  assert.equal(tripsFor(delayed,plan,'',false,true).length,0)
  assert.throws(()=>computeCity(network,{bottleneck:{...xy(1000),radius:40,penalty:-1}}),/혼잡/)
})
