import {VWorldBounds} from './basemap.js'

export const METERS_PER_FLOOR = 3
export const BUILDING_ZOOM = 14
const MAX_BUILDINGS = 2200
const CACHE_SIZE = 16

export function buildingCenter(building) {
  if (!building.polygons.length) return {lon:building.lon,lat:building.lat}
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity
  for (const [outer] of building.polygons) {
    for (const [x,y] of outer) {
      west = Math.min(west,x)
      east = Math.max(east,x)
      south = Math.min(south,y)
      north = Math.max(north,y)
    }
  }
  return {lon:(west+east)/2, lat:(south+north)/2}
}

export function sameView(a,b) {
  return Math.abs(a.lon - b.lon) < 1e-7 && Math.abs(a.lat - b.lat) < 1e-7 &&
    Math.abs(a.zoom - b.zoom) < 1e-4
}

// 실제 입체모형은 선택한 건물의 타일 하나만 조회한다.
export function footprintTile(lon,lat) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || !buildingTiles({lon,lat,zoom:16}).length) return null
  const x = Math.floor((lon+180)*65536/360)
  const y = Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)*32768)
  return '16/'+x+'/'+y
}

// 층수 기반 추정 모형을 그릴 때만 카메라 중심 주변의 네 타일을 쓴다.
export function buildingTiles({lon,lat,zoom}) {
  const [west,south,east,north] = VWorldBounds
  if (!(zoom >= BUILDING_ZOOM && lon >= west && lon <= east && lat >= south && lat <= north)) return []
  const x = Math.round((lon + 180) * 65536 / 360)
  const y = Math.round((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * 32768)
  return [x-1,x].flatMap(i => [y-1,y].map(j => `16/${i}/${j}`))
}

export function combineBuildings(tiles,center) {
  const unique = new Map()
  for (const tile of tiles) {
    for (const b of tile?.buildings || []) unique.set(b.id,b)
  }
  const buildings = [...unique.values()]
  const partial = tiles.some(t => !t || t.partial) || buildings.length > MAX_BUILDINGS
  if (buildings.length > MAX_BUILDINGS) {
    const cos = Math.cos(center.lat * Math.PI / 180)
    const distance = b => {
      const [x,y] = b.polygons[0][0][0]
      return ((x-center.lon)*cos)**2 + (y-center.lat)**2
    }
    buildings.sort((a,b) => distance(a) - distance(b))
    buildings.length = MAX_BUILDINGS
  }
  return {buildings,partial}
}

// 시뮬레이션 프레임마다 조회하지 않는다. 느린 이전 요청은 새 화면을 덮어쓸 수 없다.
export function buildingLoader(endpoint, publish, get = fetch) {
  const cache = new Map()
  let current = '', pending, timer
  async function tile(path, signal) {
    const saved = cache.get(path)
    if (saved && saved.expires > Date.now()) {
      cache.delete(path)
      cache.set(path,saved)
      return saved.data
    }
    const res = await get(`${endpoint}/${path}?forceFunctionRegion=ap-northeast-2`,{signal})
    if (!res.ok) throw Error()
    const data = await res.json()
    if (!Array.isArray(data.buildings) || signal.aborted) throw Error()
    cache.set(path,{data,expires:Date.now() + 300000})
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value)
    return data
  }
  function cancel() {
    clearTimeout(timer)
    pending?.abort()
    current = ''
  }
  function update(center, enabled, retry = false) {
    const paths = enabled ? buildingTiles(center) : []
    const key = !enabled ? 'off' : paths.join(',') || (center.zoom < BUILDING_ZOOM ? 'zoom' : 'outside')
    if (key === current && !retry) return
    cancel()
    current = key
    if (!paths.length) return publish(key,[])
    publish('loading',[])
    timer = setTimeout(async () => {
      pending = new AbortController()
      const {signal} = pending
      const tiles = await Promise.all(paths.map(path => tile(path,signal).catch(() => null)))
      if (signal.aborted) return
      const {buildings,partial} = combineBuildings(tiles,center)
      const state = !buildings.length ? (partial ? 'error' : 'empty') : partial ? 'partial' : 'ready'
      publish(state, buildings)
    },220)
  }
  async function at(lon,lat,signal) {
    const path=footprintTile(lon,lat)
    if(!path) return []
    const data=await tile(path,signal)
    return data.buildings
  }
  return {update, cancel, at}
}
