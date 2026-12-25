import { distance } from './locations.js'
import { makeTrack, along } from './roads.js'

export const BASE = { speed: 4, minutes: 10, demand: 500, week: 0, strategy: 'capacity',
  closed: '', candidates: false }
export const EXTRA_CAPACITY = 2000

// 격자 원본에는 도형과 식별자만 있다. 관외 유입·유출 비율은 권역 단위로만 적용한다.
export function mobilityDemand(zone, demand, week) {
  const entry = zone.flow[week]
  const index = entry?.index ?? 100
  const population = Math.round(demand * index / 100)
  return {index, population, week:entry?.week ?? null,
    difference:(population - demand) * zone.cells.length}
}

export function candidateSites(zone) {
  return zone.candidates.map((i, n) => ({
    id: 'candidate-' + i, name: '가상 후보지 ' + (n + 1),
    lon: zone.cells[i].lon, lat: zone.cells[i].lat, capacity: EXTRA_CAPACITY,
    virtual: true, address: '추가 배치 효과를 보는 연구용 가상 위치'
  }))
}

// 정수 최대 유량. 잔여 그래프에서 기존 배정을 바꾸므로 근처 대피소 한 곳만
// 선택할 수 있는 격자가 다른 격자에 밀려 미배정되는 문제를 줄인다.
function allocate(cells, limits) {
  const source = 0, sink = cells.length + limits.size + 1
  const graph = Array.from({length: sink + 1}, () => [])
  const station = new Map()
  function edge(a, b, cap) {
    const f = {to: b, left: cap, rev: graph[b].length}
    graph[b].push({to: a, left: 0, rev: graph[a].length})
    graph[a].push(f)
    return f
  }
  for (const [id, cap] of limits) {
    const i = cells.length + station.size + 1
    station.set(id, i)
    edge(i, sink, cap)
  }
  cells.forEach((cell, i) => {
    edge(source, i + 1, cell.population)
    for (const r of cell.paths) r.edge = edge(i + 1, station.get(r.id), cell.population)
  })
  const level = new Int32Array(graph.length), next = new Int32Array(graph.length)
  function send(v, want) {
    if (v === sink) return want
    for (; next[v] < graph[v].length; next[v]++) {
      const e = graph[v][next[v]]
      if (!e.left || level[e.to] !== level[v] + 1) continue
      const sent = send(e.to, Math.min(want, e.left))
      if (sent) {
        e.left -= sent
        graph[e.to][e.rev].left += sent
        return sent
      }
    }
    return 0
  }
  for (;;) {
    level.fill(-1)
    level[source] = 0
    const queue = [source]
    for (const v of queue) {
      for (const e of graph[v]) if (e.left && level[e.to] === -1) {
        level[e.to] = level[v] + 1
        queue.push(e.to)
      }
    }
    if (level[sink] < 0) break
    next.fill(0)
    while (send(source, Infinity)) { /* 현재 단계의 잔여 유량 소진 */ }
  }
  for (const c of cells) for (const r of c.paths) r.people = c.population - r.edge.left
}

// Huff 모형에서 정원/거리²에 비례하는 첫 선택을 구한 뒤 정원을 초과한 수요는
// 같은 시간창의 다른 시설에 재분배한다. 처리 순서에 따른 차이가 생길 수 있다.
function huff(cells, limits) {
  const available = new Map(limits)
  for (const c of cells) {
    let rest = c.population
    while (rest > 0) {
      const options = c.paths.filter(p => available.get(p.id) > 0)
      if (!options.length) break
      const total = options.reduce((n, r) => n + r.weight, 0)
      const starting = rest
      for (const r of options) {
        const take = Math.min(rest, available.get(r.id), Math.round(starting * r.weight / total))
        r.people += take
        available.set(r.id, available.get(r.id) - take)
        rest -= take
      }
      if (rest === starting) {
        const first = options.reduce((a, b) => a.weight >= b.weight ? a : b)
        first.people++
        available.set(first.id, available.get(first.id) - 1)
        rest--
      }
    }
  }
}

export function simulate(zone, shelters, options = {}) {
  const cfg = {...BASE, ...options}
  const measured = Object.hasOwn(options,'observations')
  if (measured && (!Array.isArray(cfg.observations) || cfg.observations.length !== zone.cells.length ||
      !Array.isArray(zone.roads) || zone.roads.length !== zone.cells.length || cfg.candidates ||
      zone.cells.some((_,i)=>!Number.isSafeInteger(cfg.observations[i]) || cfg.observations[i]<0 ||
        !Array.isArray(zone.roads[i]) || zone.roads[i].some(([,meters,line])=>
          !Number.isFinite(meters) || meters<0 || !Array.isArray(line) || line.length<2)))) {
    throw Error('격자별 집계와 도로 연결 자료를 확인하세요.')
  }
  const additions = cfg.candidates ? candidateSites(zone) : []
  const limits = new Map([...shelters, ...additions]
    .filter(s => s.id !== cfg.closed && s.capacity > 0).map(s => [s.id, s.capacity]))
  const mobility = measured ? null : mobilityDemand(zone,cfg.demand,cfg.week)
  const index = mobility?.index ?? null
  const arrivals = Array(cfg.minutes + 1).fill(0)
  const occupancy = new Map()
  let reachable = 0, assigned = 0, road = 0
  const destinations = new Map([...shelters,...additions].map(s => [s.id,s]))
  const tracks = []
  const cells = zone.cells.map((point,i) => {
    const population = measured ? cfg.observations[i] : mobility.population
    const paths = []
    // 도로망이 있으면 단절 구간은 미배정한다. 구버전 자료를 직접 읽는 경우에만 이전 계산을 유지한다.
    const routes = zone.roads ? zone.roads[i] :
      point.routes.concat(additions.map(s => [s.id, 1.3 * distance(point, s), 0]))
    for (const [id, meters, geometry] of routes) {
      const duration = 60 * meters / (cfg.speed * 1000)
      const minutes = zone.roads && !meters ? 0 : Math.max(1, Math.ceil(duration))
      if (!limits.has(id) || minutes > cfg.minutes) continue
      const network = zone.roads ? geometry.length >= 2 : !!geometry
      paths.push({id, minutes, duration, network, geometry, meters, people: 0,
        weight: limits.get(id) / Math.max(1, meters) ** 2})
    }
    paths.sort((a, b) => a.meters - b.meters)
    if (paths.length) reachable += population
    return {lon: point.lon, lat: point.lat, size: 500, population, paths}
  })
  if (cfg.strategy === 'huff') huff(cells, limits)
  else allocate(cells, limits)
  for (const c of cells) {
    c.paths = c.paths.filter(p => p.people > 0)
    c.served = 0
    for (const r of c.paths) {
      c.served += r.people
      if (r.network) road += r.people
      if (zone.roads && r.network) {
        r.track = makeTrack(c,destinations.get(r.id),r.geometry)
        tracks.push(r)
      }
      delete r.geometry
      arrivals[r.minutes] += r.people
      occupancy.set(r.id, (occupancy.get(r.id) || 0) + r.people)
      delete r.edge
    }
    assigned += c.served
  }
  for (let t = 1; t < arrivals.length; t++) arrivals[t] += arrivals[t - 1]
  const total = cells.reduce((n,c)=>n+c.population,0)
  return {total, assigned, unreachable: total - reachable, unassigned: total - assigned, road, tracks,
    reachable, cells, arrivals, occupancy, additions, index, mobility,
    p90: assigned ? arrivals.findIndex(count => count >= assigned * 0.9) : null}
}

export function frame(result, minute) {
  return result.cells.map(({lon, lat, size, population, paths, served}) => {
    const arrived = paths.reduce((n, r) => n + (r.minutes <= minute ? r.people : 0), 0)
    return {lon, lat, size, value: population ? 1 - arrived / population : 0, population, arrived,
      travelling:served-arrived, unassigned:population-served, routes:paths.filter(p=>p.track)}
  })
}

// 화면의 도착 집계는 분 단위다. 두 집계 사이에는 정해진 속도로 도로 위에서 이동한다.
export function movementFrame(result, sites, minute) {
  const byId = new Map(sites.map(site => [site.id,site]))
  const movements = []
  for (const cell of result.cells) {
    for (const path of cell.paths) {
      if (minute >= path.minutes) continue
      const to = byId.get(path.id)
      if (!to) continue
      const progress = Math.min(1, Math.max(minute,0) / (path.track ? path.duration : path.minutes))
      const {lon,lat} = path.track ? along(path.track,progress) : {
        lon:cell.lon + (to.lon-cell.lon)*progress, lat:cell.lat + (to.lat-cell.lat)*progress
      }
      movements.push({from:cell, to, lon, lat, people:path.people, progress})
    }
  }
  return movements
}
