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

// Keep the selected pin out of the cluster count so it can be picked at every zoom.
export function makePins(shelters, selectedId, closedIds) {
  const selected = shelters.find(item => item.id === selectedId && validPoint(item))
  const features = shelters.filter(item => item !== selected && validPoint(item)).map(pointFeature)
  const closed = new Set(closedIds)
  const clusters = new Cluster({
    source: new VectorSource({ features, wrapX: false }),
    distance: 32,
    minDistance: 19,
    wrapX: false,
    createCluster(geometry, members) {
      const points = members.map(member => member.get('point'))
      return new Feature({ geometry, points, closed: points.every(p => closed.has(p.id)) })
    }
  })
  return { clusters, selected, selectedClosed: closed.has(selectedId) }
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
