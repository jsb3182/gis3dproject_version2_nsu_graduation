import test from 'node:test'
import assert from 'node:assert/strict'
import {cityFrame,cityLayer,tripsFor} from '../src/atlas/cityPlayback.js'

const track={code:'a',coords:[[0,0],[1,0],[1,1],[2,1]],times:[0,5,15,20]}
const result={tracks:[track,{...track,code:'b'}],beforeTrips:[{key:0,site:-1,n:7,time:20,path:0}]}
const plan={flows:[{key:1,site:15,n:3,time:20,path:0},{key:2,site:23,n:9,time:20,path:1}]}

test('설치 전후와 고령층·지역 필터가 같은 시간축의 구간별 위치와 도착 인원을 사용한다',()=>{
  const local=tripsFor(result,plan,'a',false)
  assert.deepEqual(local[0].track.access,[[[0,0],[1,0]],[[1,1],[2,1]]])
  const mid=cityFrame(local,10,false)
  assert.equal(mid.dots.length,1)
  assert.deepEqual([mid.dots[0].lon,mid.dots[0].lat],[1,.5])
  assert.equal(cityFrame(local,10,true).dots.length,2)
  assert.deepEqual(cityFrame(local,20,false),{before:7,total:10,dots:[]})
  assert.equal(cityFrame(tripsFor(result,plan,'',true),20,true).total,3)
  assert.equal(cityFrame(tripsFor(result,plan,'',false),20,true).total,19)
})

test('원인별 색상은 지역 총인구 기준으로 계산하고 미집계·0·100%를 구분한다',()=>{
  const areas=[{code:'a',people:10,before:0,served:8,reasons:{time:1,slow:0}},{code:'b',people:null,reasons:{time:0}}]
  const layer=(metric,after)=>cityLayer(areas,{areas},metric,after).areas
  assert.deepEqual(layer('time',true).map(a=>a.value),[10,null])
  assert.equal(layer('all',true)[0].value,20)
  assert.equal(layer('all',false)[0].value,100)
  assert.notEqual(layer('slow',true)[0].color,layer('slow',true)[1].color)
})
