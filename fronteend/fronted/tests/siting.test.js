import {test} from 'node:test'
import assert from 'node:assert/strict'
import {nextTick, reactive} from 'vue'
import {prepareSiting, compareSiting, comparisonMap, comparisonRoutes, comparisonFrame,
  comparisonCsv, exclusion, palette} from '../src/atlas/siting.js'
import {useSiting} from '../src/atlas/useSiting.js'

function fixture() {
  const sites=[{id:'s',lon:127.001,lat:37}]
  const line=[[127,37],[127.001,37]]
  const keys=['4413111011','4413111012','4413111013','4413111014']
  const points=['a','b','c','d'].map((code,i)=>({code,lon:127,lat:37,paths:i===3 ? [['s',500,line]] : []}))
  const rows=keys.map((code,i)=>({code,district:'동남구',zone:'34011',name:'가나다라'[i]+'리',
    points:[points[i]],connected:i===3 ? 1 : 0}))
  const areas=Object.fromEntries(keys.map((code,i)=>[code,{total:1,before:i===3 ? 1 : 0,
    local:i===3 ? null : i+1,eligible:i===3 ? 0 : 1,junctions:1,clear:i===3 ? 0 : 1}]))
  const proposals=keys.slice(0,3).map((code,i)=>({id:i+1,code,lon:127.001,lat:37,
    paths:[[points[i].code,400,line]]}))
  proposals[1].paths.push(['a',200,line])
  const scores={optimal:3,genetic:3,greedy:2,newlyServed:3}
  const model={version:1,minutes:10,speed:4,clearance:300,areas,eligible:3,proposals,
    scores,spreadScores:scores,selected:[1,2,3],spread:[1,2,3]}
  return {sites,rows,model,load:()=>prepareSiting(rows,model,sites)}
}

test('공동 후보 경로 중 가장 짧은 하나만 배정하고 같은 시점의 전후를 비교한다',()=>{
  const f=fixture(), study=f.load()
  const result=compareSiting(study,'selected')
  assert.deepEqual([result.before,result.after,result.gain,result.restored],[1,4,3,3])
  assert.deepEqual(result.pins.map(p=>p.gain),[0,2,1])
  assert.equal(comparisonMap(result,false).areas[0].color,palette.zero)
  assert.equal(comparisonMap(result,true).areas[0].color,palette.gain)
  const routes=comparisonRoutes(study,result)
  assert.equal(routes.length,4)
  const old=comparisonFrame(routes,180,false)
  const next=comparisonFrame(routes,180,true)
  assert.equal(old.previous,0)
  assert.equal(next.current,1)
  assert.equal(old.movements[0].status,'waiting')
  assert.equal(next.movements[0].lon,127.001)
  assert.ok(next.movements.every(m=>!('people' in m)))
  assert.equal(comparisonFrame(routes,600,true).current,4)
  assert.equal(comparisonFrame(routes,600,false).previous,1)
  assert.equal(comparisonRoutes(study,result,2).length,2)
})

test('리 단독 검토는 해당 리의 격자만 세고 후보 없음과 수치 0을 구분한다',()=>{
  const f=fixture(),study=f.load()
  const one=compareSiting(study,'local',f.rows[1].code)
  assert.equal(one.gain,1)
  const none=compareSiting(study,'local',f.rows[3].code)
  assert.equal(none.pins.length,0)
  assert.equal(none.before,none.after)
  assert.match(exclusion(none.areas[0]),/300m/)
  const csv=comparisonCsv(study)
  assert.ok(csv.startsWith('\uFEFF'))
  assert.equal(csv.trim().split('\r\n').length,5)
  assert.match(csv,/기존 연결률/)
})

test('기존 격자 버전·교차점 중복·경로 기준·목적함수 불일치를 거부한다',()=>{
  for (const change of [
    f=>{f.model.selected[2]=1},
    f=>{f.model.areas[f.rows[1].code].total++},
    f=>{f.model.proposals[0].paths[0][1]=666.7},
    f=>{f.model.proposals[0].paths[0][0]='unknown'},
    f=>{f.model.proposals[0].lat=36},
    f=>{f.model.scores.optimal=10}
  ]) {
    const f=fixture()
    change(f)
    assert.throws(f.load)
  }
})

test('리 변경 시 재생을 종료하고 현재 시각을 보존하며 전후 지도를 전환한다',async()=>{
  const f=fixture()
  const h=reactive({status:'ready',rows:f.rows,load:async()=>{}})
  const p=useSiting({shelters:f.sites,pinsVisible:false},h,async()=>f.model)
  await p.load()
  await nextTick()
  assert.equal(p.status,'ready')
  p.start(2)
  p.seconds=350
  assert.equal(p.tracks.length,2)
  p.after=false
  assert.equal(p.tracks.length,0)
  assert.equal(p.seconds,350)
  assert.equal(p.movements.length,2)
  p.setMode('local',f.rows[3].code)
  assert.equal(p.running,false)
  assert.equal(p.seconds,0)
  assert.equal(p.sites.length,0)
})
