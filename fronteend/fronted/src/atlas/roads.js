import {distance} from './locations.js'

// 이전 격자 자료와 서로 다른 시점의 경로를 실수로 결합하지 않는다.
export function attachRoads(regions,roads) {
  if (roads?.version !== 1) throw Error('도로 자료 버전 오류')
  for (const [code,zone] of Object.entries(regions)) {
    const rows = roads.regions[code]
    if (rows?.length !== zone.cells.length) throw Error('도로 자료 격자 수 불일치')
    zone.roads = rows.map(([lon,lat,paths],i)=>{
      if (lon !== zone.cells[i].lon || lat !== zone.cells[i].lat || !Array.isArray(paths)) {
        throw Error('도로 자료 격자 위치 불일치')
      }
      return paths
    })
  }
  return regions
}

const xy = p => [p.lon,p.lat]
const point = ([lon,lat]) => ({lon,lat})

export function makeTrack(start,end,road) {
  const coords = [xy(start),...road,xy(end)]
  const lengths = [0]
  for (let i=1;i<coords.length;i++) {
    lengths.push(lengths[i-1]+distance(point(coords[i-1]),point(coords[i])))
  }
  const access = road.length ? [[coords[0],road[0]],[road.at(-1),coords.at(-1)]] : []
  return {coords,lengths,road,access}
}

// 행정 격자 중심과 도로, 도로와 시설을 잇는 추정 구간도 이동 시간에 포함된다.
export function along(track,fraction) {
  const {coords,lengths} = track
  if (fraction <= 0) return point(coords[0])
  if (fraction >= 1 || !lengths.at(-1)) return point(coords.at(-1))
  const target = fraction * lengths.at(-1)
  let lo = 0, hi = lengths.length-1
  while (hi-lo > 1) {
    const mid = (hi+lo) >> 1
    if (lengths[mid] < target) lo = mid
    else hi = mid
  }
  const t = (target-lengths[lo]) / (lengths[hi]-lengths[lo])
  const [x,y] = coords[lo], [x2,y2] = coords[hi]
  return {lon:x + (x2-x)*t,lat:y + (y2-y)*t}
}

export function showcase(result) {
  const paths = result.tracks.filter(p=>p.track.road.length>2)
  return paths.sort((a,b) => b.track.road.length - a.track.road.length || b.people-a.people)[0]
    || result.tracks[0]
}
