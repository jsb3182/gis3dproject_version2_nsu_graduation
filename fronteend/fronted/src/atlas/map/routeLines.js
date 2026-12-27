// 두 연령층과 이웃 건물이 함께 걷는 구간은 화면에 한 번만 그린다.
// 배정과 시간 보간에 쓰는 원래 경로는 유지하고, 서로 다른 범례의 선은 합치지 않는다.
const cache = new WeakMap()
export function routeLines(tracks) {
  if (cache.has(tracks)) return cache.get(tracks)
  const lines = {road:[],added:[],access:[]}
  const seen = {road:new Set(),added:new Set(),access:new Set()}
  function append(coords,kind) {
    let current
    for (let i=1;i<coords.length;i++) {
      const a = String(coords[i-1]), b = String(coords[i])
      if (a===b) continue
      const key = a<b ? a+'|'+b : b+'|'+a
      if (seen[kind].has(key)) {
        current = undefined
        continue
      }
      seen[kind].add(key)
      if (!current) {
        current = [coords[i-1]]
        lines[kind].push(current)
      }
      current.push(coords[i])
    }
  }
  for (const {track,added} of tracks) {
    append(track.road,added ? 'added' : 'road')
    for (const pair of track.access) append(pair,'access')
  }
  cache.set(tracks,lines)
  return lines
}
