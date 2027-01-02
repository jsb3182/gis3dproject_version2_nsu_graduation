import { dataRoot } from '../endpoints.js'
import { TILE_URL, WORLD_RESOLUTION, clampZoom, splitPins, wheelStep, zoomAround } from './atlasData.js'
import { terrainGrid } from './terrainGrid.js'
import { globeActivity } from './activityHeat.js'
import { disasterImage } from './disasterLayer.js'
import { globeRaster } from './rasterOverlay.js'
import { nativeLayers } from './vworld3d.js'
import { buildingLayer } from './globeBuildings.js'
import { drawRoofPoints, homeAt, roofProbe, visibleHomes } from './homeLayer.js'
import { routeLines } from './routeLines.js'
import { globeHazard } from './hazardLayer.js'
import coverage from './network.json'
import { VWorldBounds } from './basemap.js'

export async function createGlobe(element, onView, onSelect, onCell, onBuilding, onNetworkError, onImageryError, wms, endpoint, onState, onFootprint, onHome, onRoof, onPlace, onDistrict) {
  const base = import.meta.env.BASE_URL + 'cesium/'
  window.CESIUM_BASE_URL = base
  if (!document.querySelector('[data-atlas-cesium]')) {
    const css = document.createElement('link')
    css.dataset.atlasCesium = ''
    css.rel = 'stylesheet'
    css.href = base + 'Widgets/widgets.css'
    document.head.append(css)
  }
  const C = await import(/* @vite-ignore */ base + 'index.js')
  C.Ion.defaultAccessToken = ''
  const viewer = new C.Viewer(element, {
    baseLayer: false, baseLayerPicker: false, geocoder: false, homeButton: false,
    infoBox: false, animation: false, selectionIndicator: false, timeline: false,
    sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
    skyBox: false, requestRenderMode: true, maximumRenderTimeChange: Infinity,
    shouldAnimate: false
  })
  const {camera, scene, entities} = viewer
  viewer.imageryLayers.addImageryProvider(new C.UrlTemplateImageryProvider({url: TILE_URL, maximumLevel: 19}))
  const options = {
    rectangle:C.Rectangle.fromDegrees(...coverage.extent),
    minimumLevel:coverage.minZoom, maximumLevel:coverage.maxZoom, enablePickFeatures:false
  }
  const networkProvider = new C.UrlTemplateImageryProvider({
    url: dataRoot + 'network/{z}/{x}/{y}.png',
    ...options
  })
  const network = viewer.imageryLayers.addImageryProvider(networkProvider)
  network.alpha = 0.62
  network.show = false
  networkProvider.errorEvent.addEventListener(() => { if (network.show) onNetworkError(false) })
  let remote
  if (wms) {
    const provider = new C.WebMapServiceImageryProvider({
      ...options,url:wms.url,layers:wms.layer,parameters:wms.params,srs:'EPSG:3857',
      tilingScheme:new C.WebMercatorTilingScheme()
    })
    remote = viewer.imageryLayers.addImageryProvider(provider)
    remote.alpha = network.alpha
    remote.show = false
    provider.errorEvent.addEventListener(() => { if (remote.show) onNetworkError(true) })
  }
  const layers = []
  let previousImagery
  function setImagery(sources) {
    if (sources === previousImagery) return
    previousImagery = sources
    for (const layer of layers.splice(0)) viewer.imageryLayers.remove(layer)
    for (const {url,minZoom,maxZoom} of sources) {
      const source = new C.UrlTemplateImageryProvider({url,
        rectangle:C.Rectangle.fromDegrees(...VWorldBounds),minimumLevel:minZoom,maximumLevel:maxZoom,
        enablePickFeatures:false})
      // Cesium은 타일의 상위 단계까지 탐색한다. 공급 범위 밖의 부모나 과거의 단발 오류는 제외한다.
      let lastFailure = -Infinity
      source.errorEvent.addEventListener(({level}) => {
        if (sources !== previousImagery || level < minZoom || level > maxZoom) return
        const now = performance.now()
        if (now - lastFailure < 3000) onImageryError()
        lastFailure = now
      })
      layers.push(viewer.imageryLayers.addImageryProvider(source,1 + layers.length))
    }
  }
  const buildings = buildingLayer(C, scene)
  let terrainTimer, commanded, targetElevation, width, height
  function onSurface() {
    clearTimeout(terrainTimer)
    terrainTimer = setTimeout(()=>{
      if (!lastView || viewer.isDestroyed()) return
      previousPins = []
      previousTracks = previousMovements = undefined
      // 지형 응답이 늦게 도착해도 직접 이동·회전한 카메라를 과거 시점으로 되돌리지 않는다.
      if (atCommand() && Math.abs(elevation(lastView.lon,lastView.lat)-targetElevation)>.5) go(lastView)
      else if (input) draw(input)
    },420)
  }
  const native = nativeLayers(C,scene,endpoint,onState,onSurface)
  const probe = roofProbe(native.roof,onRoof)
  // 건물의 명암은 접속 시각에 따른 태양 위치에 영향을 받지 않도록 고정한다.
  scene.light = new C.DirectionalLight({direction:new C.Cartesian3(0.9, -0.4, -0.6)})
  scene.globe.baseColor = C.Color.fromCssColorString('#dce6ef')
  const controller=scene.screenSpaceCameraController
  controller.minimumZoomDistance=2
  controller.maximumZoomDistance=4000000
  // 휠·핀치·오른쪽 드래그는 같은 축척으로 제한한다. 기본 관성 줌이 중복 적용되지 않게 한다.
  controller.enableZoom=false
  controller.inertiaZoom=0
  viewer.screenSpaceEventHandler.removeInputAction(C.ScreenSpaceEventType.LEFT_DOUBLE_CLICK)
  const color = C.Color.fromCssColorString
  const position = C.Cartesian3.fromDegrees
  const elevation = (x,y) => input?.useNative ? scene.globe.getHeight(C.Cartographic.fromDegrees(x,y)) || 0 : 0
  const point = (x,y,h=0) => position(x,y,elevation(x,y)+h)
  const centerPixel = () => new C.Cartesian2(element.clientWidth / 2, element.clientHeight / 2)
  const rangeFactor = lat => WORLD_RESOLUTION * Math.cos(lat * Math.PI / 180) *
    Math.max(1, element.clientHeight) / (2 * Math.tan(camera.frustum.fovy / 2))
  let input, lastView, live = !!wms
  // 격자는 시각별로 갱신하고, 대피소는 카메라와 시설 조건이 바뀔 때만 다시 묶는다.
  const trails = []
  const travellers = scene.primitives.add(new C.PointPrimitiveCollection())
  const roofs = scene.primitives.add(new C.PointPrimitiveCollection())
  let homes = []
  const points = scene.primitives.add(new C.PointPrimitiveCollection())
  const labels = scene.primitives.add(new C.LabelCollection())
  let previousMovements,previousTracks
  function updateTracks(tracks) {
    if (tracks === previousTracks) return
    previousTracks = tracks
    for (const trail of trails.splice(0)) scene.primitives.remove(trail)
    for (const [kind,lines] of Object.entries(routeLines(tracks))) {
      if (!lines.length) continue
      const access = kind==='access'
      const geometryInstances = lines.map(coords=>new C.GeometryInstance({
        geometry:new C.PolylineGeometry({
          positions:coords.map(([x,y])=>point(x,y,3)),arcType:C.ArcType.NONE,
          width:access ? 2.5 : 4.5,vertexFormat:C.PolylineMaterialAppearance.VERTEX_FORMAT
        })
      }))
      // 3D 건물 뒤의 경로는 옅게 표시하되 출발·도착 연결선은 점선으로 유지한다.
      const tint = color(access ? '#cb5413' : kind==='added' ? '#6343ac' : '#006e79')
      const appearance = hidden=>new C.PolylineMaterialAppearance({
        material:access
          ? C.Material.fromType(C.Material.PolylineDashType,{color:hidden ? tint.withAlpha(.55) : tint,dashLength:12})
          : C.Material.fromType(C.Material.PolylineOutlineType,{color:hidden ? tint.withAlpha(.55) : tint,
            outlineWidth:1.5,outlineColor:C.Color.WHITE.withAlpha(hidden ? 0 : .82)})
      })
      trails.push(scene.primitives.add(new C.Primitive({
        geometryInstances,appearance:appearance(false),depthFailAppearance:appearance(true),allowPicking:false
      })))
    }
  }
  function updateMovements(groups) {
    if (groups === previousMovements) return
    previousMovements = groups
    if (groups.length!==travellers.length) travellers.removeAll()
    for (const [index,{lon,lat,people,status,senior}] of groups.entries()) {
      const tint=status==='waiting' ? '#985016' : senior ? '#bc460a' : status==='added' ? '#6343ac' : '#006776'
      const dot = travellers.get(index) || travellers.add({disableDepthTestDistance:Infinity,outlineColor:C.Color.WHITE,outlineWidth:1.5})
      dot.position = point(lon,lat,5)
      dot.color = color(tint)
      dot.pixelSize = people==null ? 10 : people < 100 ? 7 : people < 500 ? 10 : 13
    }
  }
  const grid = terrainGrid(C,viewer.imageryLayers)
  const drawActivity = globeActivity(C,viewer.imageryLayers)
  const drawDisaster = globeRaster(C,viewer.imageryLayers,true)
  let previousGrid, previousPins = [], pending
  function draw(props, useServer = live) {
    live = useServer
    input = props
    if (pending == null) pending = requestAnimationFrame(render)
  }
  let heading = 0, pitch = -C.Math.toRadians(47)
  const atCommand=()=>commanded && C.Cartesian3.distance(commanded.position,camera.positionWC)<.001 &&
    C.Cartesian3.distance(commanded.direction,camera.directionWC)<1e-7
  function go(pos) {
    lastView = pos
    width=element.clientWidth
    height=element.clientHeight
    viewer.resize()
    targetElevation=elevation(pos.lon,pos.lat)
    camera.lookAt(point(pos.lon, pos.lat), new C.HeadingPitchRange(heading, pitch,
      rangeFactor(pos.lat) / 2 ** pos.zoom))
    camera.lookAtTransform(C.Matrix4.IDENTITY)
    commanded = {position:C.Cartesian3.clone(camera.positionWC),direction:C.Cartesian3.clone(camera.directionWC)}
    if (input) draw(input)
    scene.requestRender()
  }
  function orient(turn, tilt) {
    if (!lastView) return
    if (turn === 0) heading = 0
    else if (turn) heading += C.Math.toRadians(turn)
    if (tilt) pitch = -C.Math.toRadians(tilt)
    go(lastView)
  }
  const hazard = globeHazard(C,scene)
  function render() {
    pending = null
    if (!lastView || !input) return
    const {showGrid, cells, shelters, selectedId, closedIds, showShelters, userLocation} = input
    setImagery(input.globeImagery)
    network.show = input.showNetwork && !live
    if (remote) remote.show = input.showNetwork && live
    native.update(!!endpoint && input.useNative,input.showBuildings && lastView.zoom >= 14)
    const frame = showGrid && !input.districts?.activity && !input.disaster ? cells : null
    if (frame !== previousGrid) {
      grid.update(frame)
      previousGrid = frame
    }
    drawActivity(input.districts,!!input.disaster)
    drawDisaster(disasterImage(input.disaster))
    hazard.update(input.disaster ? null : input.fire)
    updateTracks(input.tracks)
    updateMovements(input.movements)
    scene.requestRender()
    const signature = [lastView, shelters, selectedId, closedIds, showShelters, userLocation,
      input.homes, input.activeHomeId, input.showBuildings, input.useNative, width, height]
    if (signature.every((part, index) => part === previousPins[index])) return
    previousPins = signature
    homes = visibleHomes(input.homes,lastView,width,height,true)
    const selectedHome = input.useNative && input.showBuildings ? homes.find(h=>h.id===input.activeHomeId) : null
    probe.update(input.homes,input.activeHomeId,selectedHome,lastView)
    drawRoofPoints(C,roofs,point,homes,input.activeHomeId,input.showBuildings)
    points.removeAll()
    labels.removeAll()
    const step = 360 * 42 / (256 * 2 ** lastView.zoom)
    const latStep = step * Math.cos(lastView.lat * Math.PI / 180)
    const radius = Math.hypot(element.clientWidth, element.clientHeight) * step / 24
    const inBounds = p => Math.abs(p.lon - lastView.lon) <= radius && Math.abs(p.lat - lastView.lat) <= radius
    const {regular, special, closed} = splitPins(showShelters ? shelters.filter(inBounds) : [], selectedId, closedIds)
    const bins = new Map()
    for (const s of regular) {
      const key = Math.round(s.lon / step) + ':' + Math.round(s.lat / latStep)
      if (!bins.has(key)) bins.set(key, [])
      bins.get(key).push(s)
    }
    for (const group of [...bins.values(), ...special.map(s => [s])]) {
      const s = group[0], selected = s.id === selectedId
      const multi = group.length > 1
      const c = color(s.letter ? '#6343ac' : s.virtual ? '#ae5700' : closed.has(s.id) ? '#6b7280' : selected ? '#09234a' : '#1855d8')
      const id = {group}
      const top = {id, position: point(s.lon, s.lat, 2), disableDepthTestDistance: Infinity}
      if (!multi) points.add({...top, pixelSize: selected ? 22 : 14,
        color: c, outlineColor: C.Color.WHITE, outlineWidth: 2.5})
      if (multi || selected || s.letter) labels.add({...top, text: multi ? String(group.length) : s.letter || s.name,
        font: 'bold 14px sans-serif', showBackground: true, backgroundColor: c,
        backgroundPadding: new C.Cartesian2(8, 6), horizontalOrigin: C.HorizontalOrigin.CENTER,
        pixelOffset: new C.Cartesian2(lastView.zoom<12 ? (s.shift || 0)*18 : 0, multi ? 0 : -30)})
    }
    if (userLocation) points.add({position: point(userLocation.lon, userLocation.lat, 1),
      disableDepthTestDistance: Infinity, pixelSize: 19, color: color('#00a7aa'), outlineColor: C.Color.WHITE, outlineWidth: 3})
  }

  function syncCamera() {
    if (atCommand()) return
    commanded = null
    const pixel = centerPixel()
    const ray = camera.getPickRay(pixel)
    const p = (ray && scene.globe.pick(ray,scene)) || camera.pickEllipsoid(pixel)
    if (!p) return
    const q = C.Cartographic.fromCartesian(p)
    const lat = C.Math.toDegrees(q.latitude)
    const actual = Math.log2(rangeFactor(lat) / C.Cartesian3.distance(p, camera.positionWC))
    const zoom = clampZoom(actual)
    // 원점을 카메라가 바라보는 지점에 두어 직접 회전한 시점도 다음 이동에서 유지한다.
    const local = C.Matrix4.inverseTransformation(C.Transforms.eastNorthUpToFixedFrame(p), new C.Matrix4())
    const direction = C.Matrix4.multiplyByPointAsVector(local, camera.directionWC, new C.Cartesian3())
    heading = Math.atan2(direction.x, direction.y)
    pitch = C.Math.clamp(C.Math.asinClamped(direction.z), -1.55, -0.35)
    lastView = {lon: C.Math.toDegrees(q.longitude), lat, zoom}
    if (Math.abs(actual-zoom)>.0001) go(lastView)
    onView(lastView)
    if (input) draw(input)
  }
  camera.moveEnd.addEventListener(syncCamera)
  function changeZoom(delta,pixel) {
    if (!lastView || !delta || !Number.isFinite(delta)) return
    if (!atCommand()) syncCamera()
    if (clampZoom(lastView.zoom+delta)===lastView.zoom) return
    const ray=pixel && camera.getPickRay(pixel)
    const hit=ray && scene.globe.pick(ray,scene)
    const location=hit && C.Cartographic.fromCartesian(hit)
    const next=zoomAround(lastView,delta,location && {
      lon:C.Math.toDegrees(location.longitude),lat:C.Math.toDegrees(location.latitude)
    })
    if (next===lastView) return
    go(next)
    onView(next)
  }
  function onWheel(event) {
    event.preventDefault()
    event.stopImmediatePropagation()
    const bounds=scene.canvas.getBoundingClientRect()
    changeZoom(wheelStep(event.deltaY,event.deltaMode),
      new C.Cartesian2(event.clientX-bounds.left,event.clientY-bounds.top))
  }
  scene.canvas.addEventListener('wheel',onWheel,{passive:false,capture:true})
  const handler=viewer.screenSpaceEventHandler
  const events=C.ScreenSpaceEventType
  let dragging=false
  handler.setInputAction(()=>{dragging=true},events.RIGHT_DOWN)
  handler.setInputAction(()=>{dragging=false},events.RIGHT_UP)
  handler.setInputAction(({startPosition,endPosition})=>{
    if (dragging) changeZoom((endPosition.y-startPosition.y)/140)
  },events.MOUSE_MOVE)
  handler.setInputAction(({distance})=>{
    const start=distance.startPosition.y, end=distance.endPosition.y
    if (start>0 && end>0) changeZoom(Math.log2(end/start))
  },events.PINCH_MOVE)
  viewer.screenSpaceEventHandler.setInputAction(e => {
    if(input?.placing) {
      const ray=camera.getPickRay(e.position)
      const sample=ray && scene.globe.pick(ray,scene)
      if(sample) {
        const loc=C.Cartographic.fromCartesian(sample)
        onPlace({lon:C.Math.toDegrees(loc.longitude),lat:C.Math.toDegrees(loc.latitude)})
      }
      return
    }
    const picked = hazard.pickThrough(e.position)
    const target = picked?.id
    if (target?.group) return onSelect(target.group)
    if (target?.home) return onHome(target.home)
    const surface = (target?.building || native.owns(picked)) && scene.pickPositionSupported && scene.pickPosition(e.position)
    if (surface && homes.length) {
      const p = C.Cartographic.fromCartesian(surface)
      const home = homeAt(homes,C.Math.toDegrees(p.longitude),C.Math.toDegrees(p.latitude))
      if (home) return onHome(home)
    }
    if (target?.building) onBuilding(target.building)
    else if (native.owns(picked)) {
      const ray=camera.getPickRay(e.position)
      const hit = surface || (ray && scene.globe.pick(ray,scene))
      if (hit) {
        const location = C.Cartographic.fromCartesian(hit)
        // 화면에서 누른 벽면 높이를 건물 높이로 오인하지 않도록 같은 경위도의 모형 표면을 따로 잰다.
        let modelHeight=null
        if (scene.sampleHeightSupported) {
          try {
            const ground=scene.globe.getHeight(location)
            const surface=scene.sampleHeight(location,overlay,.4)
            const height=surface-ground
            if (Number.isFinite(height) && height>1.5 && height<650) modelHeight=Math.round(height*10)/10
          } catch { /* 깊이 텍스처가 없는 기기는 층수 기반 추정만 제공한다. */ }
        }
        onFootprint(C.Math.toDegrees(location.longitude),C.Math.toDegrees(location.latitude),modelHeight)
      }
    } else {
      const ray = camera.getPickRay(e.position)
      const surface = ray && scene.globe.pick(ray,scene)
      const p = surface && C.Cartographic.fromCartesian(surface)
      if (p && (input?.districts?.activity || input?.disaster)) {
        return onDistrict(C.Math.toDegrees(p.longitude),C.Math.toDegrees(p.latitude))
      }
      const cell = p && grid.pick(C.Math.toDegrees(p.longitude),C.Math.toDegrees(p.latitude))
      if (cell) onCell(cell)
      else onSelect([])
    }
  }, C.ScreenSpaceEventType.LEFT_CLICK)
  const overlay = []
  function highlight(building,isHome=false) {
    for (const previous of overlay.splice(0)) entities.remove(previous)
    for (const [outer,...holes] of building?.polygons || []) {
      const coords = ring => C.Cartesian3.fromDegreesArray(ring.slice(0,-1).flat())
      const entity = entities.add({polygon:{
        hierarchy:new C.PolygonHierarchy(coords(outer),holes.map(h=>new C.PolygonHierarchy(coords(h)))),
        material:color('#ff861b').withAlpha(.72),classificationType:C.ClassificationType.BOTH
      }})
      if (isHome) entity.home = building
      else entity.building = building
      overlay.push(entity)
    }
    scene.requestRender()
  }
  const resize = new ResizeObserver(() => {
    if (lastView && element.clientWidth && element.clientHeight &&
        (element.clientWidth!==width || element.clientHeight!==height)) go(lastView)
  })
  resize.observe(element)
  return {go, draw, buildings, highlight, orient, destroy() {
    resize.disconnect()
    scene.canvas.removeEventListener('wheel',onWheel,true)
    clearTimeout(terrainTimer)
    probe.clear()
    native.destroy()
    cancelAnimationFrame(pending)
    viewer.destroy()
  }}
}
