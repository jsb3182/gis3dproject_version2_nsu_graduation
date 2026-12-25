import MultiPolygon from 'ol/geom/MultiPolygon.js'
import {getArea} from 'ol/sphere.js'
import {cellBounds} from './map/atlasData.js'
import {buildingCenter,METERS_PER_FLOOR} from './map/buildings.js'
import {distance} from './locations.js'
import {atLevel} from './districts.js'

export function describeBuilding(building) {
  const {polygons,floors,modelHeight,lon,lat}=building
  const point=Number.isFinite(lon) && Number.isFinite(lat) ? {lon,lat} : buildingCenter(building)
  const area=polygons.length ? getArea(new MultiPolygon(polygons),{projection:'EPSG:4326'}) : null
  const measured=Number.isFinite(modelHeight) && modelHeight>0
  return {point,area,height:measured ? modelHeight : floors ? floors*METERS_PER_FLOOR : null,
    method:measured ? 'surface' : floors ? 'floors' : null}
}

// 사용자가 고른 지점에 대한 거리다. 실제 출입구까지의 보행 거리가 아니다.
export function surrounding(point,sites,closed=[]) {
  let closest=null, meters=Infinity, count=0, capacity=0, unknown=0
  for (const s of sites) {
    if (closed.includes(s.id) || s.virtual) continue
    const d=distance(point,s)
    if (d<meters) { closest=s;meters=d }
    if (d<=500) {
      count++
      if (s.capacity>0) capacity+=s.capacity
      else unknown++
    }
  }
  return {closest,meters,count,capacity,unknown}
}

export function containingArea(point,rows) {
  const xy=[point.lon,point.lat]
  return rows.find(row=>atLevel(row,'leaf') && new MultiPolygon(row.polygons).intersectsCoordinate(xy))
}

export function containingCell(point,comparisons,area) {
  let match=null, best=Infinity
  for (const {key,stats} of comparisons) {
    if (area && area.zone!==key) continue
    for (const [i,cell] of stats.cells.entries()) {
      const box=cellBounds({...cell,value:0})
      if (!box || (area && !area.cells.includes(i))) continue
      const [west,south,east,north]=box.extent
      if(point.lon<west || point.lon>=east || point.lat<south || point.lat>=north) continue
      const meters=distance(point,cell)
      if (meters<best) { best=meters;match=cell }
    }
  }
  if(!match) return null
  const {population,served,paths}=match
  return {demand:population,assigned:served,missing:population-served,
    walking:served ? paths.reduce((sum,p)=>sum+p.duration*p.people,0)/served : null}
}
