import test from 'node:test'
import assert from 'node:assert/strict'
import {wheelStep, zoomAround} from '../src/atlas/map/atlasData.js'

test('3D 확대 한도에서 반복 휠과 핀치가 시점과 중심을 다시 이동시키지 않는다',()=>{
  const anchor={lon:127.15,lat:36.81}
  const start={lon:127.14,lat:36.82,zoom:18.5}
  const end=zoomAround(start,wheelStep(-1350),anchor)
  assert.equal(end.zoom,19)
  assert.ok(end.lon>start.lon && end.lon<anchor.lon)
  for(const step of [wheelStep(-1350),wheelStep(-1,1),wheelStep(-1,2),.001,1]) {
    assert.equal(zoomAround(end,step,anchor),end)
  }
  const back=zoomAround(end,-.5,anchor)
  assert.ok(Math.abs(back.lon-start.lon)<1e-8 && Math.abs(back.lat-start.lat)<1e-8)
})

test('축소 하한과 휠 입력 단위, 유효하지 않은 지표 교차점을 처리한다',()=>{
  const view={lon:127,lat:37,zoom:3}
  assert.equal(zoomAround(view,-1),view)
  assert.equal(wheelStep(3,1),wheelStep(120))
  assert.equal(wheelStep(NaN),0)
  assert.deepEqual(zoomAround(view,1,{lon:Infinity,lat:0}),{...view,zoom:4})
})
