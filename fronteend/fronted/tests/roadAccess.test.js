import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accessCsv, accessLayer, accessRoute, accessSeries, roadAccess, speeds } from '../src/atlas/roadAccess.js'
import { noData } from '../src/atlas/districts.js'

const line=[[127,36],[127.001,36]]
const point=(...paths)=>({lon:127,lat:36,paths:paths.map(([id,m])=>[id,m,line])})
const area=(name,...points)=>({name,code:'44131000',district:'동남구',points})
const rows=[area('가동',point(['s',510],['s',500],['s',499]),point(['s',500.1]),point()),
  area('나동',point(['t',400],['s',300])),area('다동')]

test('거리 경계·중복 경로·무경로·분모 없음과 전체 격자 가중치를 구분한다',()=>{
  const study=roadAccess(rows,3,10)
  assert.equal(study.limit,500)
  assert.deepEqual(study.sum,{within:2,n:4,single:1,multiple:1,longer:1,missing:1,rate:50})
  assert.equal(study.areas[0].rate,100/3)
  assert.equal(study.areas[2].rate,null)
  assert.equal(study.areas[2].color,noData)
  const {areas:[zero],sum}=roadAccess([area('라동',point())])
  assert.equal(zero.rate,0)
  assert.notEqual(zero.color,noData)
  assert.equal(sum.missing,1)
  assert.equal(accessRoute(roadAccess([])),null)
  assert.throws(()=>roadAccess(rows,6,10))
  assert.throws(()=>roadAccess(rows,4,30))
})

test('단일 시설 연결 밀도와 3D 예시는 인원을 만들지 않는다',()=>{
  const study=roadAccess(rows,3,10)
  const heat=accessLayer(study,true)
  assert.equal(heat.metric,'heat')
  assert.deepEqual(heat.hot,[{lon:127,lat:36,heatWeight:1}])
  const site={lon:127.002,lat:36,name:'시설'}
  const route=accessRoute(study,new Map([['s',site]]))
  assert.equal(route.area,'가동')
  assert.equal(route.meters,499)
  assert.equal(route.seconds,599)
  assert.deepEqual(route.track.road,line)
  assert.equal(route.people,undefined)
})

test('속도별 누적 연결 수는 감소하지 않으며 비교표는 계산 불가를 빈칸으로 보존한다',()=>{
  for (const speed of speeds) {
    const series=accessSeries(rows,speed)
    assert.deepEqual(series.map(item=>item.minutes),[5,10,15,20])
    let previous=0
    for (const {sum} of series) {
      assert.equal(sum.n,sum.longer+sum.missing+sum.single+sum.multiple)
      assert.ok(sum.within>=previous)
      previous=sum.within
    }
    const csv=accessCsv(series)
    assert.ok(csv.startsWith('\uFEFF'))
    assert.doesNotMatch(csv,/인구|배정/)
    const records=csv.trim().split('\r\n')
    assert.equal(records.length,4)
    assert.equal(records[3].split(',')[7],'""')
    assert.ok(records.every(row=>row.split(',').length===26))
  }
})
