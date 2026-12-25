import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeTrack,along,attachRoads,showcase} from '../src/atlas/roads.js'
import {simulate,movementFrame,frame} from '../src/atlas/simulation.js'
import {distance} from '../src/atlas/locations.js'

const load = name => JSON.parse(readFileSync('public/data/'+name+'.json'))
const sites = load('shelters')
const data = load('road-routes')
const regions = attachRoads(load('simulation').regions,data)

test('도로 중간 점은 두 끝점을 잇는 직선 대신 누적 길이에 맞춰 꺾인다',()=>{
  const from = {lon:127,lat:36}, to = {lon:127.003,lat:36.001}
  const path = makeTrack(from,to,[[127,36],[127.003,36],[127.003,36.001]])
  assert.equal(along(path,0.5).lat,36)
  assert.equal(along(path,0.9).lon,127.003)
  assert.deepEqual(along(path,0),from)
  assert.deepEqual(along(path,1),to)
  assert.throws(()=>attachRoads({a:{cells:[from]}},{version:1,regions:{a:[[125,36,[]]]}}))
})

for (const [code,area] of Object.entries(regions)) {
  const local = sites.filter(site=>site.region===code)
  const byId = new Map(local.map(s=>[s.id,s]))
  test(area.name+' 공개 경로의 격자·연결 거리·총거리 및 후보지 일치',()=>{
    area.roads.forEach((rows,i)=>{
      const start = area.cells[i]
      for (const [id,meters,road] of rows) {
        const end = byId.get(id) || area.cells[Number(id.split('-')[1])]
        assert.ok(end)
        if (!meters) {
          assert.equal(id,'candidate-'+i)
          assert.equal(road.length,0)
          continue
        }
        assert.ok(road.length>=2 && meters<=1666.7)
        const point = p=>({lon:p[0],lat:p[1]})
        assert.ok(distance(start,point(road[0]))<=251 && distance(end,point(road.at(-1)))<=251)
        const total = makeTrack(start,end,road).lengths.at(-1)
        assert.ok(Math.abs(total-meters)<Math.max(2,meters*.015))
      }
    })
  })
  test(area.name+' 도로 단절, 폐쇄, 수용 한도와 시간별 모의 인구를 검산한다',()=>{
    const original = simulate(area,local)
    assert.ok(showcase(original).track.road.length>2)
    assert.equal(original.assigned,original.road)
    for (const strategy of ['capacity','huff']) {
      const closed = showcase(original).id
      const r = simulate(area,local,{strategy,candidates:true,closed,week:4,minutes:20,speed:5})
      assert.ok(!r.occupancy.has(closed))
      assert.ok(r.arrivals[0]>0)
      for (const s of [...r.additions,...local]) assert.ok((r.occupancy.get(s.id)||0)<=s.capacity)
      for (const [i,cell] of r.cells.entries()) if(!area.roads[i].length) assert.equal(cell.served,0)
      for (const [t,value] of r.arrivals.entries()) {
        const moving=movementFrame(r,[...local,...r.additions],t)
        assert.equal(moving.reduce((sum,g)=>sum+g.people,0)+r.unassigned+value,r.total)
        assert.equal(frame(r,t).reduce((sum,c)=>sum+c.arrived,0),value)
      }
    }
  })
}
