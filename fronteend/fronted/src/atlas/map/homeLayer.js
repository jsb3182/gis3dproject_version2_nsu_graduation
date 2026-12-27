import Feature from 'ol/Feature.js'
import MultiPolygon from 'ol/geom/MultiPolygon.js'
import {Circle, Fill, Stroke, Style} from 'ol/style.js'
import {pointFeature} from './atlasData.js'
import {METERS_PER_FLOOR} from './buildings.js'

export const HOME_ZOOM = 15
const colors = {served:'#006e79', added:'#6343ac', waiting:'#985016', empty:'#687784', active:'#ff861b'}
const tint = (home,active) => active ? colors.active : colors[home.status] || colors.empty

// 회전한 화면의 대각선과 기울어진 3D 원경까지 여유를 둔다. 재생 프레임마다 필터링하지 않는다.
export function visibleHomes(homes, view, width, height, globe=false) {
  if (!homes?.length || view.zoom < HOME_ZOOM || !width || !height) return []
  const span = Math.hypot(width,height) * (globe ? 1.5 : .5)
  const dx = span * 360 / (256 * 2**view.zoom) + .0015
  const dy = dx * Math.cos(view.lat * Math.PI / 180)
  return homes.filter(home=>Math.abs(home.lon-view.lon)<=dx && Math.abs(home.lat-view.lat)<=dy)
}

// 모형 표면에서 누른 지점이 정확히 한 동의 외곽선 안에 있을 때만 연결한다.
// 단순 근접, 안뜰, 겹치는 동, 깊이를 얻지 못한 화면 좌표는 매칭하지 않는다.
export function homeAt(homes,lon,lat) {
  let picked = null
  for (const home of homes) {
    if (!home.polygons?.length || !new MultiPolygon(home.polygons).intersectsCoordinate([lon,lat])) continue
    if (picked) return null
    picked = home
  }
  return picked
}

// 배정안 전환으로 같은 외곽선의 색만 바뀌면 기존 판독을 유지한다.
// 타일 도착을 기다리는 동안 다른 동을 선택하거나 3D를 닫으면 이전 판독을 취소한다.
export function roofProbe(read,publish) {
  let previous, timer
  function clear() {
    clearTimeout(timer)
    previous = null
  }
  function update(rows,id,home,view) {
    if (id==null) return clear()
    const same = previous?.id===id && previous.home?.polygons===home?.polygons &&
      previous.home?.lon===home?.lon && previous.home?.lat===home?.lat
    if (same && previous.rows===rows && (previous.state!=='unknown' || previous.view===view)) return
    const unique = home && homeAt(rows,home.lon,home.lat)===home
    if (unique && same && previous.state!=='unknown') {
      previous.rows=rows
      return
    }
    clear()
    previous={rows,id,home,view}
    function send(state,height=null) {
      previous.state=state
      publish({id,height,state})
    }
    if (!unique) return send('unknown')
    if (!same) send('loading')
    // 상태를 갱신하려고 별도의 렌더를 요청하지 않는다. 최대 약 16초만 기다린다.
    let attempts=0
    function check() {
      const height=read(home)
      if (height===undefined && ++attempts<40) timer=setTimeout(check,400)
      else if (Number.isFinite(height)) send('ready',height)
      else send('unknown')
    }
    timer=setTimeout(check,200)
  }
  return {update,clear}
}

const styles = new Map()
function styleFor(color,active) {
  if (!styles.has(color)) {
    const stroke = new Stroke({color,width:active ? 3 : 1.5})
    const fill = new Fill({color:color+(active ? 'bb' : '78')})
    const image = new Circle({radius:active ? 7 : 3.5,fill:new Fill({color}),
      stroke:new Stroke({color:'#fff',width:active ? 2.5 : 1.2})})
    styles.set(color,new Style({stroke,fill,image,zIndex:active ? 2 : 1}))
  }
  return styles.get(color)
}

export function homeFeatures(homes,selected,zoom) {
  return homes.map(home=>{
    const active = home.id===selected
    const feature = home.polygons?.length && (active || zoom>=16)
      ? new Feature(new MultiPolygon(home.polygons).transform('EPSG:4326','EPSG:3857'))
      : pointFeature(home)
    feature.set('home',home)
    feature.setStyle(styleFor(tint(home,active),active))
    return feature
  })
}

// 모형을 다시 돌출하지 않고 대장 높이만큼 올린 위치에 배정 상태를 표시한다.
export function drawRoofPoints(C, collection, point, homes, selected, showBuildings) {
  collection.removeAll()
  for (const home of homes) {
    const active = home.id===selected
    const height = home.height>0 ? home.height : (home.floors || 0)*METERS_PER_FLOOR
    collection.add({id:{home},position:point(home.lon,home.lat,showBuildings ? height+1 : 1),
      color:C.Color.fromCssColorString(tint(home,active)),pixelSize:active ? 13 : 7,
      outlineColor:C.Color.WHITE,outlineWidth:active ? 2.5 : 1.25,disableDepthTestDistance:Infinity})
  }
}
