import { cellBounds, GRID_COLORS } from './atlasData.js'

// 표고가 바뀌어도 격자가 지표를 따라가도록 위경도 단일 영상으로 지형에 입힌다.
// 격자별 객체 수백 개를 매 분 다시 만들지 않고, 색 등급이 달라질 때만 영상을 교체한다.
export function terrainGrid(C, layers, canvas = document.createElement('canvas')) {
  let layer, key, entries = []
  function update(cells) {
    const next = []
    let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity
    for (const cell of cells || []) {
      const bounds = cellBounds(cell)
      if (!bounds) continue
      const [w,s,e,n] = bounds.extent
      west = Math.min(west,w)
      east = Math.max(east,e)
      south = Math.min(south,s)
      north = Math.max(north,n)
      next.push({cell,w,s,e,n,level:bounds.level})
    }
    entries = next
    const signature = entries.map(({cell,level})=>[cell.lon,cell.lat,cell.size,level].join(',')).join('|')
    if (signature === key) return
    if (layer) layers.remove(layer)
    layer = undefined
    key = signature
    if (!next.length) return

    const sample = next[0]
    const pixels = count => Math.min(1536,Math.max(32,Math.ceil(count*24)))
    const tileWidth = canvas.width = pixels((east-west)/(sample.e-sample.w))
    const tileHeight = canvas.height = pixels((north-south)/(sample.n-sample.s))
    const sx = tileWidth/(east-west), sy = tileHeight/(north-south)
    const ctx = canvas.getContext('2d')
    ctx.strokeStyle = '#ffffff99'
    ctx.lineWidth = 0.6
    for (const {w,s,e,n,level} of next) {
      const x = (w-west)*sx, y = (north-n)*sy
      const width = (e-w)*sx, height = (n-s)*sy
      ctx.fillStyle = GRID_COLORS[level]
      ctx.fillRect(x,y,width,height)
      ctx.strokeRect(x,y,width,height)
    }
    const provider = new C.SingleTileImageryProvider({
      url:canvas.toDataURL(), tileWidth, tileHeight, rectangle:C.Rectangle.fromDegrees(west,south,east,north)
    })
    layer = layers.addImageryProvider(provider)
    layer.alpha = 0.41
  }
  function pick(lon,lat) {
    return entries.find(({w,s,e,n})=>lon>=w && lon<e && lat>=s && lat<n)?.cell
  }
  return {update,pick}
}
