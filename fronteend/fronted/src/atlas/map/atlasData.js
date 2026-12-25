import Feature from 'ol/Feature.js'
import Point from 'ol/geom/Point.js'
import { createEmpty, extendCoordinate, getCenter, getHeight, getWidth, isEmpty } from 'ol/extent.js'
import { fromLonLat, toLonLat } from 'ol/proj.js'
import Cluster from 'ol/source/Cluster.js'
import VectorSource from 'ol/source/Vector.js'

// Both renderers use a 256 px Web Mercator zoom scale and WGS84 positions.
export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
export const WORLD_RESOLUTION = 2 * Math.PI * 6378137 / 256
export const clampZoom = zoom => Math.max(3, Math.min(19, zoom))
// 2D와 3D 모두 시점의 중심을 바꾸기 전에 확대 한도를 적용한다.
export function wheelStep(delta,mode=0) {
  if(!Number.isFinite(delta)) return 0
  const pixels=delta*(mode===1 ? 40 : mode===2 ? 300 : 1)
  return Math.min(2,Math.max(-2,-pixels/300))
}

export function zoomAround(view,delta,anchor) {
  const zoom=clampZoom(view.zoom+delta)
  if(Math.abs(zoom-view.zoom)<1e-7) return view
  if(!validPoint(anchor)) return {...view,zoom}
  const weight=1-2**(view.zoom-zoom)
  const next={lon:view.lon+(anchor.lon-view.lon)*weight,lat:view.lat+(anchor.lat-view.lat)*weight,zoom}
  return validPoint(next) ? next : {...view,zoom}
}
export const motionDuration = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420
export const validPoint = p => Number.isFinite(p?.lon) && Math.abs(p.lon) <= 180 &&
  Number.isFinite(p.lat) && Math.abs(p.lat) <= 85.05

export function fitView(points, element, maxZoom = 16) {
  const extent = createEmpty()
  for (const point of points) {
    if (validPoint(point)) extendCoordinate(extent, fromLonLat([point.lon, point.lat]))
  }
  if (isEmpty(extent)) return null
  const [lon, lat] = toLonLat(getCenter(extent))
  const resolution = Math.max(
    getWidth(extent) / Math.max(80, element.clientWidth - 130),
    getHeight(extent) / Math.max(80, element.clientHeight - 145)
  )
  return { lon, lat, zoom: clampZoom(Math.min(maxZoom, Math.log2(WORLD_RESOLUTION / resolution))) }
}

export function pointFeature(point) {
  return new Feature({ geometry: new Point(fromLonLat([point.lon, point.lat])), point })
}

// 폐쇄 시설과 후보지는 일반 시설에 묻히지 않도록 두 지도에서 똑같이 분리한다.
export function splitPins(shelters, selectedId, closedIds) {
  const regular = [], special = []
  const closed = new Set(closedIds)
  for (const item of shelters) {
    if (!validPoint(item)) continue
    if (item.id === selectedId || closed.has(item.id) || item.virtual) special.push(item)
    else regular.push(item)
  }
  return {regular, special, closed}
}

export function makePins(shelters, selectedId, closedIds) {
  const {regular, special, closed} = splitPins(shelters, selectedId, closedIds)
  const features = regular.map(pointFeature)
  const clusters = new Cluster({
    source: new VectorSource({ features, wrapX: false }),
    distance: 32,
    minDistance: 19,
    wrapX: false,
    createCluster(geometry, members) {
      const points = members.map(member => member.get('point'))
      return new Feature({ geometry, points })
    }
  })
  const highlights = special.map(item => {
    const pin = pointFeature(item)
    pin.setProperties({points: [item], selected: item.id === selectedId, closed: closed.has(item.id)})
    return pin
  })
  return { clusters, highlights }
}

export const GRID_COLORS = ['#259d91', '#f4c550', '#ef8843', '#d84053']

// Approximate the local side length at the cell's latitude for display only.
export function cellBounds(cell) {
  if (!validPoint(cell) || !(cell.size > 0) || !Number.isFinite(cell.size) ||
      !Number.isFinite(cell.value)) return null
  const { lon, lat, size } = cell
  const dy = size / (2 * 111320)
  const dx = dy / Math.cos(lat * Math.PI / 180)
  const value = Math.min(1, Math.max(0, cell.value))
  const level = Math.min(GRID_COLORS.length - 1, Math.floor(value * GRID_COLORS.length))
  return { extent: [lon - dx, lat - dy, lon + dx, lat + dy], level, value }
}
