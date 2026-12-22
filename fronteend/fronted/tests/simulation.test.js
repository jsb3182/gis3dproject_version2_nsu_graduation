import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { simulate, frame } from '../src/atlas/simulation.js'
import { indexShelters, distance, km } from '../src/atlas/locations.js'

const read = name => JSON.parse(readFileSync(new URL('../public/data/' + name + '.json', import.meta.url)))
const sites = read('shelters')
const {regions} = read('simulation')
const fixture = {flow: [{index: 100}], cells: [{routes: [['A', 260, 1], ['B', 520, 1]]}]}
const options = [{id: 'A', capacity: 60}, {id: 'B', capacity: 30}]

test('시간 내 도달과 정원 내 배정을 구분하고 폐쇄를 반영한다', () => {
  for (const strategy of ['capacity', 'huff']) {
    const run = settings => simulate(fixture, options, {...settings, strategy, demand: 100})
    assert.equal(run({minutes: 5}).unassigned, 40)
    assert.equal(run({minutes: 10}).assigned, 90)
    assert.equal(run({closed: 'A'}).unassigned, 70)
    assert.equal(run({closed: 'A'}).reachable, 100)
  }
})

test('거리 0, 경로 없음, 교차 배정 가능한 경우를 처리한다', () => {
  const zone = {...fixture, cells: [...fixture.cells, {routes: [['A', 0, 0]]}, {routes: []}]}
  const r = simulate(zone, options, {demand: 45})
  assert.equal(r.unreachable, 45)
  assert.equal(r.assigned, 90)
  assert.equal(r.arrivals[0], 0)
  assert.equal(r.occupancy.get('A'), 60)
})

test('전국 시설 관리번호, 행정구역, 검색과 거리 단위를 확인한다', () => {
  const data = indexShelters(sites)
  assert.equal(new Set(data.map(s => s.id)).size, 17290)
  assert.equal(new Set(data.map(s => s.province)).size, 17)
  assert.equal(data.filter(s => s.district === '천안시 서북구').length, 87)
  assert.equal(data.filter(s => !s.capacity).length, 64)
  assert.equal(km(distance({lat: 0, lon: 0}, {lat: 0, lon: 0.009})), '1.0km')
})

for (const [key, zone] of Object.entries(regions)) {
  test(zone.name + ' 모의 인구 보존, 시간별 누적, 시설 정원 및 후보 추가 검증', () => {
    const local = sites.filter(s => s.region === key)
    const base = simulate(zone, local)
    const closed = [...base.occupancy.keys()][0]
    assert.ok(simulate(zone, local, {closed}).assigned <= base.assigned)
    assert.ok(simulate(zone, local, {candidates: true}).assigned >= base.assigned)
    assert.ok(simulate(zone, local, {minutes: 20}).assigned >= base.assigned)
    for (const strategy of ['capacity','huff']) for (const week of [-1,0,11]) {
      const run = simulate(zone, local, {strategy, week, candidates: true, closed, demand: 2000})
      assert.ok(!run.occupancy.has(closed))
      for (const s of [...local, ...run.additions]) {
        assert.ok((run.occupancy.get(s.id) || 0) <= s.capacity)
      }
      assert.equal(run.total,run.assigned + run.unassigned)
      assert.ok(run.assigned <= run.reachable && run.reachable <= run.total)
      assert.equal(run.arrivals.at(-1),run.assigned)
      run.arrivals.forEach((value, t) => {
        assert.ok(!t || value >= run.arrivals[t-1])
        const cells = frame(run,t)
        assert.ok(cells.every(c => c.value >= 0 && c.value <= 1))
        assert.equal(cells.reduce((n, c) => n + c.arrived, 0), value)
      })
    }
  })
}
