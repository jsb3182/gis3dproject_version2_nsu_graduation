<script setup>
import { dataRoot } from '../endpoints.js'
import { nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import OlMap from 'ol/Map.js'
import View from 'ol/View.js'
import { defaults as defaultInteractions } from 'ol/interaction/defaults.js'
import TileLayer from 'ol/layer/Tile.js'
import VectorLayer from 'ol/layer/Vector.js'
import OSM from 'ol/source/OSM.js'
import XYZ from 'ol/source/XYZ.js'
import TileWMS from 'ol/source/TileWMS.js'
import { mapService } from './wms.js'
import coverage from './network.json'
import VectorSource from 'ol/source/Vector.js'
import { fromLonLat, toLonLat, transformExtent } from 'ol/proj.js'
import { fromExtent } from 'ol/geom/Polygon.js'
import MultiPolygon from 'ol/geom/MultiPolygon.js'
import MultiLineString from 'ol/geom/MultiLineString.js'
import MultiPoint from 'ol/geom/MultiPoint.js'
import { containsExtent } from 'ol/extent.js'
import Feature from 'ol/Feature.js'
import { Style, Circle, Fill, Stroke, Text, Icon } from 'ol/style.js'
import { makePins, pointFeature, fitView, cellBounds, GRID_COLORS, clampZoom, motionDuration } from './atlasData.js'
import { HOME } from '../locations.js'
import { buildingLoader, sameView } from './buildings.js'
import { visibleHomes, homeFeatures } from './homeLayer.js'
import { routeLines } from './routeLines.js'
import { planarHazard } from './hazardLayer.js'
import { disasterImage } from './disasterLayer.js'
import { planarRaster } from './rasterOverlay.js'
import { VWorldBounds } from './basemap.js'

const props = defineProps({
  disaster:Object,fire:Object,placing:Boolean,shelters: Array, selectedId: String, mode: String, focus: Object, imagery: Array, globeImagery:Array, movements:Array, tracks:Array,
  districts:Object,districtCode:String, homes:Array, activeHomeId:[String,Number],
  nativeUrl:String, useNative:Boolean, buildingUrl: String, showBuildings: Boolean, activeBuilding: Object,
  userLocation: Object, cells: Array, closedIds: Array, showShelters: Boolean, showGrid: Boolean, showNetwork: Boolean
})
const emit = defineEmits(['place','district','select', 'view', 'error', 'stack', 'cell', 'home', 'roof', 'building', 'buildingState', 'nativeState', 'networkError', 'imageryError'])
const planar = ref(null), globe = ref(null), busy = ref(false), tileError = ref(false)
const base = new OSM({crossOrigin: 'anonymous', maxZoom: 19})
const background = new TileLayer({source:base, className:'base-tiles'})
const imageryLayers = [new TileLayer(),new TileLayer()]
const korea = transformExtent(VWorldBounds,'EPSG:4326','EPSG:3857')
const outside = ref(false)
let districtMap
async function showDistricts() {
  if(!map || disposed) return
  refresh3D()
  if(!districtMap && props.districts) {
    const {districtLayer} = await import('./districtLayer.js')
    if(disposed) return
    districtMap ??= districtLayer(map)
  }
  districtMap?.draw(props.mode==='3d' ? null : props.districts,props.districtCode,!!props.disaster)
}
function pickDistrict(lon,lat) {
  const district=props.districts?.areas.find(area=>new MultiPolygon(area.polygons).intersectsCoordinate([lon,lat]))
  if(district) emit('district',district.code)
}
watch([()=>props.districts,()=>props.districtCode,()=>props.mode,()=>!!props.disaster],showDistricts)
function updateBackground() {
  const size = map?.getSize()
  outside.value = !!size && !containsExtent(korea,view.calculateExtent(size))
  background.setVisible(props.mode !== '3d' && (!props.imagery.length || outside.value))
}
function updateImagery() {
  const sources = props.imagery
  const enabled = props.mode !== '3d'
  updateBackground()
  tileError.value = false
  failed = 0
  imageryLayers.forEach((layer,i) => {
    const current = enabled && sources[i]
    layer.setVisible(!!current)
    layer.setSource(null)
    if (!current) return
    const source = new XYZ({...current,crossOrigin:'anonymous', wrapX:false})
    let errors = 0
    source.on('tileloaderror', () => {
      if (layer.getSource() === source && ++errors >= 2) emit('imageryError')
    })
    source.on('tileloadend', () => {errors = 0})
    layer.setExtent(korea)
    layer.setSource(source)
  })
  refresh3D()
}
const wms = mapService(import.meta.env.VITE_ATLAS_GEOSERVER_ORIGIN)
let live = !!wms
const saved = new XYZ({
  url: dataRoot + 'network/{z}/{x}/{y}.png',
  minZoom: coverage.minZoom, maxZoom: coverage.maxZoom, crossOrigin: 'anonymous', wrapX: false
})
const remote = wms && new TileWMS({
  url:wms.url,params:{...wms.params,LAYERS:wms.layer},crossOrigin:'anonymous',
  wrapX:false,hidpi:false,minZoom:coverage.minZoom,maxZoom:coverage.maxZoom
})
const network = new TileLayer({
  source:remote || saved, extent:transformExtent(coverage.extent,'EPSG:4326','EPSG:3857'),
  opacity:0.62, visible:false
})
function networkFailure(fromServer) {
  if (!props.showNetwork || disposed || live !== fromServer) return
  if (!live) return emit('networkError')
  live = false
  network.setSource(saved)
  refresh3D()
}
remote?.on('tileloaderror', () => networkFailure(true))
saved.on('tileloaderror', () => networkFailure(false))
const pins = new VectorLayer({zIndex: 2, style: markerStyle})
const selection = new VectorLayer({zIndex: 3, source: new VectorSource(), style: markerStyle})
const locate = new VectorLayer({zIndex: 4, source: new VectorSource()})
const grid = new VectorLayer({zIndex: 1, source: new VectorSource()})
const {layer:fireZone,update:drawHazard} = planarHazard()
const {layer:disasterZone,update:drawDisaster} = planarRaster(1.1)
function updateFire() {
  drawHazard(props.mode==='3d' || props.disaster ? null : props.fire)
  drawDisaster(props.mode==='3d' ? null : disasterImage(props.disaster))
  refresh3D()
}
const housing = new VectorLayer({zIndex:1.15,source:new VectorSource({wrapX:false})})
const paths = new VectorLayer({zIndex:1.3,source:new VectorSource()})
const traffic = new VectorLayer({zIndex:1.5,source:new VectorSource()})
const view = new View({center: fromLonLat([HOME.lon, HOME.lat]), zoom: HOME.zoom, minZoom: 3, maxZoom: 19,
  smoothResolutionConstraint:false, smoothExtentConstraint:false})
let map, scene, revision = 0, last = {...HOME}, disposed = false
let failed = 0
base.on('tileloaderror', () => { if (++failed >= 3) tileError.value = true })
base.on('tileloadend', () => { failed = 0; tileError.value = false })

const fill = color => new Fill({color})
const stroke = (color, width) => new Stroke({color, width})
const dot = (radius, color, outline, width) => new Style({
  image: new Circle({radius, fill: fill(color), stroke: stroke(outline, width)})
})
const styles = new Map()
function markerStyle(feature,resolution) {
  const points = feature.get('points')
  const count = points.length
  const selected = feature.get('selected')
  const closed = feature.get('closed')
  const virtual = points[0].virtual
  const letter = points[0].letter
  const offset=resolution>36 ? (points[0].shift || 0)*15 : 0
  const key = [count, selected, closed, virtual, letter,offset].join('-')
  if (styles.has(key)) return styles.get(key)
  const color = virtual ? '#9a5412' : closed ? '#5f6978' : selected ? '#102955' : '#1855d8'
  let style
  if (letter) {
    const badge=new Style({
      image:new Circle({radius:12,displacement:[offset,0],fill:fill('#6343ac'),stroke:stroke('white',2.5)}),
      text:new Text({text:letter,offsetX:offset,font:'bold 14px sans-serif',fill:fill('white')}),zIndex:6
    })
    style=offset ? [dot(4,'#6343ac','#fff',1.4),badge] : badge
  } else if (count > 1) {
    const radius = count < 10 ? 16 : count < 100 ? 19 : count < 1000 ? 22 : 26
    style = [dot(radius + 5, '#2463d932', 'transparent', 0), new Style({
      image: new Circle({radius, fill: fill(color), stroke: stroke('white', 2.5)}),
      text: new Text({text: String(count), fill: fill('#fff'), font: 'bold 13px sans-serif'})
    })]
  } else {
    const icon = virtual ? 'M13 18h12M19 12v12' : closed ? 'M13 12l12 12M25 12 13 24' : 'M11 17l8-7 8 7M13 16v9h4v-5h4v5h4v-9'
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="46" viewBox="0 0 38 44"><path fill="${color}" stroke="white" stroke-width="2.6" d="M19 42C15 38 2 27 2 18a17 17 0 1 1 34 0c0 9-13 20-17 24Z"/><path d="${icon}" fill="none" stroke="white" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.2"/></svg>`
    style = new Style({image: new Icon({anchor: [0.5, 1], scale: selected ? 1.14 : 0.81,
      src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)}), zIndex: selected ? 5 : 2})
  }
  styles.set(key, style)
  return style
}
const shades = GRID_COLORS.map(c => new Style({fill: fill(c + '80'), stroke: stroke('#ffffffaa', 1)}))
let buildings = [], selectionRequest
const loader = buildingLoader(props.buildingUrl, (state,items) => {
  buildings = items
  scene?.buildings.draw(props.useNative ? [] : items,props.activeBuilding?.id)
  syncSelected()
  emit('buildingState',{state,count:items.length})
})
function syncSelected() {
  if (!scene) return
  const home = props.activeHomeId!=null && props.homes?.find(h=>h.id===props.activeHomeId)
  scene.highlight(home || (props.useNative && props.activeBuilding),!!home)
}
let lastRoof
function reportRoof(result) {
  if (disposed || result.id!==props.activeHomeId) return
  if (result.id===lastRoof?.id && result.state===lastRoof.state && result.height===lastRoof.height) return
  lastRoof=result
  emit('roof',result)
}
function updateHomes() {
  if (props.activeHomeId==null) lastRoof=null
  else if (props.mode==='2d') reportRoof({id:props.activeHomeId,height:null,state:'unknown'})
  const source = housing.getSource()
  source.clear(true)
  if (props.mode==='3d' || !props.homes?.length) return
  const [width,height] = map.getSize() || []
  const visible = visibleHomes(props.homes,last,width,height)
  source.addFeatures(homeFeatures(visible,props.activeHomeId,last.zoom))
}
function pickHome(home) {
  selectionRequest?.abort()
  emit('home',home)
}
// 네이티브 3D 타일과 도로명주소 외곽선은 갱신 시점이 달라 가까운 다른 건물로 대체하지 않는다.
async function pickFootprint(lon,lat,modelHeight) {
  if (!props.showBuildings || !props.useNative) return
  selectionRequest?.abort()
  const controller=selectionRequest=new AbortController()
  const hit={lon,lat,modelHeight,polygons:[],pending:true}
  emit('building',hit)
  await nextTick()
  try {
    const items=await loader.at(lon,lat,controller.signal)
    const matches=items.filter(b=>new MultiPolygon(b.polygons).intersectsCoordinate([lon,lat]))
    const match=matches.length===1 ? matches[0] : null
    if (!disposed && !controller.signal.aborted && props.activeBuilding===hit)
      emit('building',{...hit,...match,pending:false,ambiguous:matches.length>1})
  } catch {
    if (!disposed && !controller.signal.aborted && props.activeBuilding===hit)
      emit('building',{...hit,pending:false,failed:true})
  }
}
function updateBuildings(retry = false) {
  loader.update(last,!props.useNative && props.showBuildings && !!props.buildingUrl,retry)
}
const roadStyle = [new Style({stroke:stroke('#ffffffc7',5)}), new Style({stroke:stroke('#006e79',2.6)})]
const addedStyle = [roadStyle[0],new Style({stroke:stroke('#6343ac',3.2)})]
const accessStyle = new Style({stroke:new Stroke({color:'#c05310',width:2.3,lineDash:[5,5]})})
const pathStyles = {road:roadStyle,added:addedStyle,access:accessStyle}
function updatePaths() {
  const source = paths.getSource()
  source.clear(true)
  if (props.mode !== '3d') {
    for (const [kind,lines] of Object.entries(routeLines(props.tracks))) {
      if (!lines.length) continue
      const feature = new Feature(new MultiLineString(lines).transform('EPSG:4326','EPSG:3857'))
      feature.setStyle(pathStyles[kind])
      source.addFeature(feature)
    }
  }
  refresh3D()
}
const groupDots = [3,4.5,6].map(radius=>dot(radius,'#006776','#fff',1.5))
const planDots = Object.fromEntries([['waiting','#985016'],['added','#6343ac'],['senior','#bc460a']].map(([status,color])=>
  [status,[3.5,5,6.5].map(radius=>dot(radius,color,'#fff',2))]))
function updateMovements() {
  if (props.mode === '3d') return refresh3D()
  const source = traffic.getSource()
  source.clear(true)
  // 같은 크기와 색의 이동 그룹을 한 도형으로 묶어 매 프레임 수천 개의 피처를 만들지 않는다.
  const batches = new Map()
  for (const group of props.movements) {
    const size=group.people==null ? 1 : group.people < 100 ? 0 : group.people < 500 ? 1 : 2
    const status=group.senior && group.status!=='waiting' ? 'senior' : group.status
    const style=(planDots[status] || groupDots)[size]
    if (!batches.has(style)) batches.set(style,[])
    batches.get(style).push([group.lon,group.lat])
  }
  for (const [style,coords] of batches) {
    const feature=new Feature(new MultiPoint(coords).transform('EPSG:4326','EPSG:3857'))
    feature.setStyle(style)
    source.addFeature(feature)
  }
  refresh3D()
}

function updatePins() {
  if (!map) return
  if (props.mode === '3d') return refresh3D()
  const {clusters, highlights} = makePins(props.shelters, props.selectedId, props.closedIds)
  pins.getSource()?.setSource(null)
  pins.setSource(clusters)
  selection.getSource().clear()
  selection.getSource().addFeatures(highlights)
  refresh3D()
}
function updateGrid() {
  if (props.mode === '3d') return refresh3D()
  grid.getSource().clear(true)
  // 2D 히트맵 위에는 미도착 격자를 겹치지 않고 3D에만 표시한다.
  if (props.showGrid && !props.districts) {
    grid.getSource().addFeatures(props.cells.flatMap(cell => {
      const bounds = cellBounds(cell)
      if (!bounds) return []
      const polygon = fromExtent(bounds.extent).transform('EPSG:4326', 'EPSG:3857')
      const f = new Feature({geometry: polygon, cell})
      f.setStyle(shades[bounds.level])
      return [f]
    }))
  }
  refresh3D()
}
function updateUser() {
  locate.getSource().clear()
  if (props.userLocation) {
    const p = pointFeature(props.userLocation)
    p.setStyle([dot(21, '#1a65ff28', '#1a65ff55', 1), dot(8, '#0079fd', 'white', 3)])
    locate.getSource().addFeature(p)
  }
  refresh3D()
}
function choose(points) {
  if (!points.length) return emit('select', null)
  if (points.length === 1) return emit('select', points[0].id)
  const f = fitView(points, planar.value, Math.min(19, last.zoom + 3))
  if (last.zoom > 18 || points.every(p => p.lon === points[0].lon && p.lat === points[0].lat)) emit('stack', points)
  else go({...f, zoom: Math.max(last.zoom + 1, f.zoom)})
}
function report(pos) {
  last = pos
  emit('view',pos)
  updateBuildings()
  updateHomes()
}
function movePlanar(pos,animate = false) {
  view.cancelAnimations()
  const center = fromLonLat([pos.lon,pos.lat])
  if (animate) view.animate({center,zoom:pos.zoom,duration:motionDuration()})
  else {
    view.setCenter(center)
    view.setZoom(pos.zoom)
  }
}
function fromGlobe(pos) {
  if (props.mode === '2d' || sameView(last,pos)) return
  report(pos)
  if (props.mode === 'split') movePlanar(pos)
}
function go(pos, animate = true) {
  if (!pos) return
  report({lon:pos.lon, lat:pos.lat, zoom:clampZoom(pos.zoom)})
  if (props.mode !== '3d') movePlanar(last,animate && props.mode === '2d')
  scene?.go(last)
}
function refresh3D() {
  scene?.draw(props,live)
}
async function switchMode() {
  const attempt = ++revision
  view.cancelAnimations()
  map?.updateSize()
  updateHomes()
  updateFire()
  if (props.mode !== '3d') {
    movePlanar(last)
    updatePins()
    updateGrid()
    updatePaths()
    updateMovements()
  }
  if (props.mode === '2d') {
    busy.value = false
    scene?.destroy()
    scene = null
    return
  }
  if (scene) {
    scene.go(last)
    refresh3D()
    return
  }
  busy.value = true
  try {
    const {createGlobe} = await import('./globe.js')
    if (disposed || attempt !== revision) return
    const next = await createGlobe(globe.value, fromGlobe, choose, cell => emit('cell', cell),
      building => emit('building',building), networkFailure, () => emit('imageryError','3d'), wms,
      props.nativeUrl, state => emit('nativeState',state), pickFootprint, pickHome, reportRoof, point=>emit('place',point),pickDistrict)
    if (disposed || attempt !== revision) { next.destroy(); return }
    scene = next
    scene.go(last)
    if (!props.useNative) scene.buildings.draw(buildings,props.activeBuilding?.id)
    syncSelected()
    refresh3D()
  } catch {
    if (attempt === revision && !disposed) emit('error', '이 기기에서는 3D 지도를 열 수 없어 2D로 돌아왔습니다.')
  } finally {
    if (attempt === revision) busy.value = false
  }
}

onMounted(() => {
  updateImagery()
  // 모드 버튼이나 옆 패널에 초점이 있어도 지도 위의 첫 휠과 드래그를 받는다.
  map = new OlMap({target: planar.value, controls: [], view,
    interactions:defaultInteractions({onFocusOnly:false}),
    layers: [background, ...imageryLayers, network, grid, housing, paths, traffic, fireZone, disasterZone, pins, selection, locate]})
  showDistricts()
  map.on('change:size', updateBackground)
  map.on('change:size', updateHomes)
  map.on('moveend', () => {
    if (props.mode === '3d' || view.getAnimating() || view.getInteracting()) return
    updateBackground()
    const [lon, lat] = toLonLat(view.getCenter())
    const pos = {lon, lat, zoom: view.getZoom()}
    if (sameView(last,pos)) return
    report(pos)
    if (props.mode === 'split') scene?.go(pos)
  })
  const layerFilter = layer => layer !== disasterZone && layer !== fireZone && layer !== traffic && layer !== paths && (!districtMap || districtMap.canPick(layer))
  map.on('pointermove', e => {
    if (!e.dragging) planar.value.style.cursor = map.hasFeatureAtPixel(e.pixel, {hitTolerance: 3,layerFilter}) ? 'pointer' : 'grab'
  })
  updateFire()
  map.on('singleclick', e => {
    if(props.placing) {
      const [lon,lat]=toLonLat(e.coordinate)
      emit('place',{lon,lat})
      return
    }
    const f = map.forEachFeatureAtPixel(e.pixel, feature => feature, {hitTolerance: 5,layerFilter})
    if (f?.get('points')) choose(f.get('points'))
    else if (f?.get('home')) pickHome(f.get('home'))
    else if (f?.get('area')) emit('district',f.get('area').code)
    else if (f?.get('cell')) emit('cell', f.get('cell'))
    else emit('select', null)
  })
  updatePins()
  updateHomes()
  updateGrid()
  updatePaths()
  updateMovements()
  updateUser()
  if (props.focus) go(props.focus, false)
  if (props.mode !== '2d') switchMode()
  updateBuildings()
})
watch(() => props.focus, pos => go(pos))
watch([()=>props.homes,()=>props.activeHomeId],()=>{
  updateHomes()
  syncSelected()
  refresh3D()
})
watch(() => props.mode, switchMode, {flush:'post'})
watch(() => props.showBuildings, () => { updateBuildings(); refresh3D() })
watch(() => props.useNative, enabled => {
  updateBuildings()
  scene?.buildings.draw(enabled ? [] : buildings,props.activeBuilding?.id)
  syncSelected()
  refresh3D()
})
watch(() => props.activeBuilding, building => {
  if (!building) selectionRequest?.abort()
  syncSelected()
  scene?.buildings.select(building?.id)
})
watch(() => props.globeImagery,refresh3D)
watch([() => props.imagery,() => props.mode !== '3d'], updateImagery)
watch(() => [props.shelters, props.selectedId, props.closedIds], updatePins)
watch(() => [props.showGrid, props.cells], updateGrid)
watch(() => props.tracks, updatePaths)
watch(()=>props.fire,updateFire,{deep:true})
watch([()=>props.disaster,()=>props.disaster?.seconds],updateFire)
watch(() => props.movements, updateMovements)
watch(() => props.userLocation, updateUser)
watch(() => [props.showNetwork, props.mode], ([visible, mode]) => {
  network.setVisible(visible && mode !== '3d')
  refresh3D()
}, {immediate: true})
watch(() => props.showShelters, visible => {
  pins.setVisible(visible)
  selection.setVisible(visible)
  refresh3D()
}, {immediate: true})
onBeforeUnmount(() => {
  disposed = true
  selectionRequest?.abort()
  loader.cancel()
  revision++
  scene?.destroy()
  pins.getSource()?.setSource(null)
  districtMap?.dispose()
  map?.dispose()
  disasterZone.dispose()
})
defineExpose({
  zoomBy(delta) {
    const zoom=clampZoom(last.zoom+delta)
    if (zoom!==last.zoom) go({...last,zoom})
  },
  resetNorth() {
    scene?.orient(0)
    view.animate({rotation: 0, duration: motionDuration()})
  },
  orient(turn,tilt) { scene?.orient(turn,tilt) },
  retryBuildings() { updateBuildings(true) },
  fitRegion(points = props.shelters, maxZoom = 16, route = false) {
    const next = fitView(points, props.mode === '3d' ? globe.value : planar.value, maxZoom)
    // 기울어진 지도 아래쪽은 원근과 재생 막대 때문에 평면보다 보이는 범위가 좁다.
    if (next && route && props.mode !== '2d') next.zoom -= 0.45
    go(next)
  }
})
</script>

<template>
  <div ref="planar" class="map-pane planar-pane" :class="{conceal: mode === '3d' && !busy, divided:mode === 'split'}" tabindex="0" aria-label="2D 대피소 지도"></div>
  <div ref="globe" class="map-pane globe-pane" :class="{conceal: mode === '2d', divided:mode === 'split'}" aria-label="3D 대피소 지도"></div>
  <div v-if="busy || (tileError && mode !== '3d')" class="map-message" role="status">
    {{ busy ? '3D 지도를 불러오는 중…' : '배경지도를 불러오지 못했습니다. 시설 목록은 계속 이용할 수 있습니다.' }}
  </div>
  <div class="map-credit">
    <a v-if="(mode!=='3d' && imagery.length) || (mode!=='2d' && globeImagery.length) || showBuildings || districts" href="https://www.vworld.kr/" target="_blank" rel="noopener">© 국토교통부 브이월드</a>
    <a v-if="!imagery.length || outside || mode !== '2d'" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>
  </div>
</template>
