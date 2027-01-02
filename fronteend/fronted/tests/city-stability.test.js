import assert from 'node:assert/strict'
import test from 'node:test'
import {combination,describe,frequency,meanWalking} from '../scripts/lib/stability.mjs'

test('짝수 시드의 중앙값과 선형 보간 사분위수, 모표준편차를 계산한다',()=>{
  const measurements=[4,1,3,2]
  assert.deepEqual(describe(measurements),{n:4,min:1,q1:1.75,median:2.5,q3:3.25,max:4,mean:2.5,sd:Math.sqrt(1.25)})
  assert.deepEqual(measurements,[4,1,3,2])
  assert.equal(describe([1,1,1,1]).sd,0)
  assert.equal(describe([0,null,4]).mean,2)
  assert.equal(describe([null,null]).median,null)
  assert.throws(()=>describe([NaN,Infinity]))
})

test('조합의 순열을 한 번으로 보고 공동 최다 선택을 모두 남긴다',()=>{
  const a=combination([10,2,15]), b=combination([3,2,9])
  assert.equal(a,'2 / 10 / 15')
  assert.deepEqual(frequency([a,b,combination([15,10,2]),b]),{unique:2,peak:2,modes:[a,b]})
  assert.throws(()=>combination([1,1,2]))
  assert.throws(()=>frequency([]))
})

test('추가 배정 평균시간은 인원으로 가중하고 배정 누락을 구분한다',()=>{
  assert.equal(meanWalking([{n:3,time:60},{n:1,time:120}],4),75)
  assert.equal(meanWalking([],0),null)
  assert.throws(()=>meanWalking([{n:5,time:60}],4))
  assert.throws(()=>meanWalking([{n:1,time:-1}],1))
})
