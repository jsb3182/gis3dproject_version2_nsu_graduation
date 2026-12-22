import test from 'node:test'
import assert from 'node:assert/strict'
import { makePins, splitPins, cellBounds, fitView } from '../src/atlas/map/atlasData.js'

const p = {lon: 127.14, lat: 36.82}
const sites = ['open', 'selected', 'closed', 'candidate'].map(id => ({...p, id, virtual: id === 'candidate'}))

test('같은 좌표의 폐쇄 시설, 후보지, 선택 시설을 일반 군집에서 분리한다', () => {
  const input = [...sites, {id: 'missing'}]
  const {regular, special} = splitPins(input, 'selected', ['closed'])
  assert.deepEqual(regular, [sites[0]])
  assert.deepEqual(special, sites.slice(1))
  const {clusters, highlights} = makePins(input, 'selected', ['closed'])
  assert.equal(clusters.getSource().getFeatures().length, 1)
  assert.deepEqual(highlights.map(f => f.get('points')[0]), special)
  assert.ok(highlights[0].get('selected'))
  assert.ok(highlights[1].get('closed'))
  assert.equal(splitPins(sites, 'closed', ['closed']).special.length, 2)
})

test('격자 범례와 지도 확대 경계값을 확인한다', () => {
  const bounds = value => cellBounds({...p, size: 500, value})
  assert.deepEqual([0, .25, .5, .75, 1].map(v => bounds(v).level), [0,1,2,3,3])
  assert.equal(bounds(NaN), null)
  const viewport = {clientWidth: 390, clientHeight: 500}
  assert.equal(fitView([], viewport), null)
  assert.equal(fitView(sites, viewport).zoom, 16)
})
