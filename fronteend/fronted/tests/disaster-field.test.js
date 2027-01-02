import assert from 'node:assert/strict'
import test from 'node:test'
import {disasterField} from '../src/atlas/disasterField.js'
import {cityRouter} from '../src/atlas/cityRouter.js'
import {presets} from '../src/atlas/cityEngine.js'

const grid={bounds:[127,36,127.004,36.003],width:4,height:3,n:12,dx:.001,dy:.001}
const xy=(col,row=.5)=>({lon:grid.bounds[0]+col*grid.dx,lat:grid.bounds[3]-row*grid.dy})
function layer(kind,items) {
  const arrival=new Int32Array(grid.n).fill(-1),level=new Uint8Array(grid.n)
  for(const [i,t,value=1] of items) {
    arrival[i]=t
    level[i]=value
  }
  return {kind,arrival,level}
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} ≠ ${b}`)

test('겹친 재난은 가장 빠른 도달 시점부터 차단하며 빈 칸과 영역 밖은 안전하게 둔다',()=>{
  const f=disasterField(grid,[layer('fire',[[1,30],[4,0]]),layer('flood',[[1,20]])])
  assert.equal(f.unsafe(xy(1),19),false)
  assert.equal(f.unsafe(xy(1),20),true)
  assert.equal(f.unsafe(xy(0,1),0),true)
  assert.equal(f.unsafe(xy(0,3),900),false)
  assert.equal(f.unsafe(xy(4),900),false)
  assert.equal(f.unsafe(xy(-.1),900),false)
  assert.equal(f.unsafe(xy(2),900),false)
  assert.equal(f.segment(xy(1),xy(1),0,20),true)
  assert.equal(f.excluded({id:'기존'}),false)
})

test('경계 밖에서 출발한 도로의 칸별 진출 시각과 방향을 실제 전체 구간에서 계산한다',()=>{
  const f=disasterField(grid,[layer('fire',[[1,35]])])
  // 처음 두 지점 모두 영역 밖이다. 정방향일 때 20~30초, 역방향일 때 30~40초에 1번 칸을 지난다.
  assert.equal(f.segment(xy(-1),xy(5),0,60),false)
  assert.equal(f.segment(xy(5),xy(-1),0,60),true)
  assert.equal(f.segment(xy(-1),xy(5),5,65),true)
  assert.equal(f.segment(xy(-1),xy(5),35,35),true)
  assert.equal(f.segment(xy(-1),xy(5),34,34),false)
  assert.equal(f.segment(xy(-1),xy(-2),0,100),false)
})

test('대각선의 모서리 통과와 가로·세로 격자선 위 경로에서 인접 칸을 중복 계산하지 않는다',()=>{
  const f=disasterField(grid,[layer('quake',[[1,0],[4,0],[6,0],[9,0]])])
  assert.equal(f.segment(xy(0,0),xy(3,3),0,20),false)
  assert.equal(f.segment(xy(3,3),xy(0,0),0,20),false)
  const crowd=disasterField(grid,[layer('crowd',[[1,0,3],[5,0,1],[9,0,2],[4,0,2]])])
  near(crowd.penalty(xy(1,0),xy(1,3)),2)
  near(crowd.penalty(xy(0,1),xy(4,1)),.75)
  near(crowd.penalty(xy(3,3),xy(0,0)),1/3)
  near(crowd.penalty(xy(1,1),xy(1,1)),0)
})

test('군중은 위험 노출에는 포함하고 영구 차단에서는 제외하며 도로 겹침 길이에만 시간을 가산한다',()=>{
  const f=disasterField(grid,[layer('crowd',[[1,0,2],[2,0,1]]),layer('crowd',[[1,0,3]])])
  assert.ok(f.exposed(xy(1.2),0))
  assert.ok(!f.unsafe(xy(1.2),600))
  assert.ok(!f.segment(xy(-1),xy(5),0,600))
  near(f.penalty(xy(-1),xy(5)),4/6)
  near(f.penalty(xy(5),xy(-1)),4/6)
  near(f.penalty(xy(1.5),xy(3.5)),1.25)
  near(f.penalty(xy(2.5),xy(2.7)),1)
})

test('교차로 도착 시각에 포함된 혼잡 지연을 칸별로 나눠 확산 중의 실제 통과 시각을 판정한다',()=>{
  const fire=layer('fire',[[1,40]])
  const early=disasterField(grid,[fire,layer('crowd',[[0,0,3]])])
  const late=disasterField(grid,[fire,layer('crowd',[[3,0,3]])])
  // 총 70초에서 1번 칸 진출 시각은 앞 병목 50초, 뒤 병목 20초다.
  assert.equal(early.segment(xy(0),xy(4),0,70),true)
  assert.equal(late.segment(xy(0),xy(4),0,70),false)
  assert.equal(early.segment(xy(4),xy(0),0,70),false)
  const net={nodes:[0,2500,4000,2500],links:[0,1,4444,4444,0],controls:[]}
  const r=cityRouter(net,presets,early)
  const start={...xy(0),access:0,people:3,node:0}
  r.search(start,0)
  assert.equal(r.dist[1],Infinity)
  const b=r.withField(late)
  b.search(start,0)
  near(b.dist[1],44.44*.9*1.75)
})

test('빈 재난 비교의 통행은 유지하고 엄격한 시설 적합성 조건은 기존 시설에만 적용한다',()=>{
  const f=disasterField(grid,[],true)
  assert.ok(!f.exposed(xy(1),0))
  assert.ok(!f.segment(xy(0),xy(1),0,50))
  assert.equal(f.penalty(xy(0),xy(1)),0)
  assert.ok(f.excluded({id:'A'}))
  assert.ok(!f.excluded({id:12}))
  assert.throws(()=>disasterField(grid,[layer('fire',[[1,45,4]])]),/강도/)
  assert.throws(()=>disasterField({...grid,n:0},[]),/크기/)
})
