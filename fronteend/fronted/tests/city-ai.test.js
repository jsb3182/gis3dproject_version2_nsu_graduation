import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {analyzeCityAI,aiValidation} from '../src/atlas/cityAI.js'
import {collectAI} from '../src/atlas/cityAIFeatures.js'
import {weights} from '../src/atlas/cityAIWeights.js'
import {decodeCity} from '../src/atlas/cityData.js'

const code='44131101', outside='4413125012'
const point=(node,x)=>({node,lon:127+x/1e6,lat:36,access:0})
const city={
  areas:{[code]:{},[outside]:{}},
  cells:[{...point(0,0),code,people:55},{...point(-1,9200),code:outside,people:200}],
  sites:[point(2,4600),point(3,9600)],
  nodes:[0,0,500,0,4600,0,9600,0],
  links:[0,1,4600,4600,0, 1,2,50000,50000,0, 2,3,50000,50000,0],
  controls:[[2,2]]
}

test('두 번째 홉의 신호가 GNN 메시지에 들어가고 거리 특성과 기준 도달 판정은 같다',()=>{
  const plain={...city,controls:[]}
  const [a]=collectAI(plain), [b]=collectAI(city)
  assert.deepEqual(a.x,b.x)
  assert.deepEqual(a.edges[0].z,b.edges[0].z)
  assert.equal(b.edges[0].children.length,1)
  assert.notDeepEqual(a.edges[0].children,b.edges[0].children)
  assert.equal(a.reached,b.reached)
  const x=analyzeCityAI(plain), y=analyzeCityAI(city)
  assert.notEqual(x.gnn,y.gnn)
  assert.equal(x.logistic,y.logistic)
  assert.equal(x.missed,1)
  assert.equal(y.missed,0)
})

test('탐색 시간만 바꾸면 정답과 오탐 수만 바뀌며 정원과 출발 인구는 예측에 관여하지 않는다',()=>{
  const slower={...city,links:[0,1,4600,4600,0, 1,2,62000,62000,0, 2,3,50000,50000,0]}
  const a=analyzeCityAI(city), b=analyzeCityAI(slower)
  assert.equal(a.reachable,1)
  assert.equal(b.reachable,0)
  assert.equal(a.gnn,b.gnn)
  assert.equal(a.logistic,b.logistic)
  assert.equal(b.falsePositive,1)
  assert.equal(a.total,1)
  assert.equal(a.unlinked,1)
  assert.equal(a.areas[outside].total,0)
  assert.equal(a.areas[outside].unlinked,1)
  const changed={...city,cells:city.cells.map(c=>({...c,people:1000})),
    sites:city.sites.map(s=>({...s,capacity:0})),candidates:[point(0,0)]}
  assert.deepEqual(analyzeCityAI(changed),a)
})

test('미연결 시설, 반경 밖 출발점, 빈 권역은 거짓 도달로 기록하지 않는다',()=>{
  const withoutClose={...city,sites:[point(-1,0),city.sites[1]]}
  for(const sites of [[],withoutClose.sites]) {
    const result=analyzeCityAI({...city,sites,cells:city.cells.slice(0,1)})
    assert.equal(result.total,1)
    assert.equal(result.unlinked,0)
    assert.equal(result.gnn+result.logistic+result.reachable,0)
    assert.ok(Object.values(result.areas[outside]).every(v=>v===0))
  }
})

test('14개 권역별 계수를 저장하고 교차검증 F1은 출발점의 혼동행렬에서 계산한다',()=>{
  assert.equal(Object.keys(weights).length,14)
  assert.equal(aiValidation.gnn,342/(342+39+42))
  assert.equal(aiValidation.logistic,336/(336+43+45))
  assert.equal(aiValidation.distance,376/(376+64+25))
  const [row]=collectAI({...city,cells:[{...city.cells[0],code:outside}]})
  assert.equal(row.group,'44131250')
  assert.ok(weights[row.group])
})

const local=new URL('../../../.tmp/atlas-city/city.json',import.meta.url)
test('로컬 v5 자료에서 JS 추론과 NumPy 교차검증 집계가 일치한다',{skip:!existsSync(local)},async()=>{
  const data=await decodeCity(JSON.parse(readFileSync(local)))
  const {areas,...result}=analyzeCityAI(data)
  assert.equal(Object.keys(areas).length,179)
  assert.deepEqual(result,{total:2488,unlinked:550,gnn:210,logistic:211,reachable:213,missed:42,falsePositive:39})
  for(const a of Object.values(areas)) {
    assert.equal(a.gnn-a.falsePositive,a.reachable-a.missed)
    assert.ok(a.reachable+a.falsePositive<=a.total)
    assert.ok(a.logistic<=a.total)
  }
})
