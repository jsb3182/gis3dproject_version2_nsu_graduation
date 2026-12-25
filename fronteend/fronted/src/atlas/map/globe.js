import { TILE_URL, WORLD_RESOLUTION, GRID_COLORS, cellBounds, clampZoom, splitPins } from './atlasData.js'
import { nativeLayers } from './vworld3d.js'
import { buildingLayer } from './globeBuildings.js'
import coverage from './network.json'
import { VWorldBounds } from './basemap.js'

export async function createGlobe(element, onView, onSelect, onCell, onBuilding, onNetworkError, onImageryError, wms, endpoint, onState, onFootprint) {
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
    url: import.meta.env.BASE_URL + 'data/network/{z}/{x}/{y}.png',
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
  let terrainTimer, commanded
  function onSurface() {
    clearTimeout(terrainTimer)
    terrainTimer = setTimeout(()=>{
      if (!lastView || viewer.isDestroyed()) return
      previousPins = []
      previousTracks = previousMovements = undefined
      go(lastView)
    },420)
  }
  const native = nativeLayers(C,scene,endpoint,onState,onSurface)
  // 건물의 명암은 접속 시각에 따른 태양 위치에 영향을 받지 않도록 고정한다.
  scene.light = new C.DirectionalLight({direction:new C.Cartesian3(0.9, -0.4, -0.6)})
  scene.globe.baseColor = C.Color.fromCssColorString('#dce6ef')
  scene.screenSpaceCameraController.minimumZoomDistance = 70
  scene.screenSpaceCameraController.maximumZoomDistance = 4000000
  const color = C.Color.fromCssColorString
  const position = C.Cartesian3.fromDegrees
  const elevation = (x,y) => input?.useNative ? scene.globe.getHeight(C.Cartographic.fromDegrees(x,y)) || 0 : 0
  const point = (x,y,h=0) => position(x,y,elevation(x,y)+h)
  const centerPixel = () => new C.Cartesian2(element.clientWidth / 2, element.clientHeight / 2)
  const rangeFactor = lat => WORLD_RESOLUTION * Math.cos(lat * Math.PI / 180) *
    Math.max(1, element.clientHeight) / (2 * Math.tan(camera.frustum.fovy / 2))
  let input, lastView, live = !!wms
  // 격자는 시각별로 갱신하고, 대피소는 카메라와 시설 조건이 바뀔 때만 다시 묶는다.
  const trails = scene.primitives.add(new C.PolylineCollection())
  const travellers = scene.primitives.add(new C.PointPrimitiveCollection())
  const poles = scene.primitives.add(new C.PolylineCollection())
  const points = scene.primitives.add(new C.PointPrimitiveCollection())
  const labels = scene.primitives.add(new C.LabelCollection())
  let previousMovements,previousTracks
  function updateTracks(tracks) {
    if (tracks === previousTracks) return
    previousTracks = tracks
    trails.removeAll()
    const line = (coords,access=false) => {
      const positions = coords.map(([x,y])=>point(x,y,3))
      if (positions.length < 2 || positions.every(p=>C.Cartesian3.equals(p,positions[0]))) return
      const material = access
        ? C.Material.fromType('PolylineDash',{color:color('#cb5413'),dashLength:12})
        : C.Material.fromType('Color',{color:color('#007580')})
      trails.add({positions,width:access ? 2.5 : 3,material})
    }
    for (const {track} of tracks) {
      line(track.road)
      track.access.forEach(pair=>line(pair,true))
    }
  }
  function updateMovements(groups) {
    if (groups === previousMovements) return
    previousMovements = groups
    travellers.removeAll()
    for (const {lon,lat,people} of groups) {
      travellers.add({position:point(lon,lat,5),color:color('#006776'),disableDepthTestDistance:Infinity,
        pixelSize:people < 100 ? 7 : people < 500 ? 10 : 13,outlineColor:C.Color.WHITE,outlineWidth:1.5})
    }
  }
  const rectangles = []
  const pickedCells = new Map()
  let previousGrid, previousPins = [], pending
  function draw(props, useServer = live) {
    live = useServer
    input = props
    if (pending == null) pending = requestAnimationFrame(render)
  }
  function updateCells(cells) {
    if (cells === previousGrid) return
    previousGrid = cells
    pickedCells.clear()
    entities.suspendEvents()
    try {
      let index = 0
      for (const cell of cells || []) {
        const b = cellBounds(cell)
        if (!b) continue
        const key = b.extent.join(',')
        let entry = rectangles[index]
        if (!entry || entry.key !== key) {
          if (entry) entities.remove(entry.entity)
          const entity = entities.add({rectangle: {
            coordinates: C.Rectangle.fromDegrees(...b.extent), classificationType:C.ClassificationType.TERRAIN,
            material: color(GRID_COLORS[b.level]).withAlpha(0.5)
          }})
          rectangles[index] = entry = {entity, key, level: b.level}
        } else if (entry.level !== b.level) {
          entry.entity.rectangle.material = color(GRID_COLORS[b.level]).withAlpha(0.5)
          entry.level = b.level
        }
        pickedCells.set(entry.entity.id, cell)
        index++
      }
      while (rectangles.length > index) entities.remove(rectangles.pop().entity)
    } finally {
      entities.resumeEvents()
    }
  }
  let heading = 0, pitch = -C.Math.toRadians(47)
  function go(pos) {
    lastView = pos
    viewer.resize()
    camera.lookAt(point(pos.lon, pos.lat), new C.HeadingPitchRange(heading, pitch,
      rangeFactor(pos.lat) / 2 ** pos.zoom))
    camera.lookAtTransform(C.Matrix4.IDENTITY)
    commanded = C.Cartesian3.clone(camera.positionWC)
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
  function render() {
    pending = null
    if (!lastView || !input) return
    const {showGrid, cells, shelters, selectedId, closedIds, showShelters, userLocation} = input
    setImagery(input.imagery)
    network.show = input.showNetwork && !live
    if (remote) remote.show = input.showNetwork && live
    native.update(!!endpoint && input.useNative,input.showBuildings && lastView.zoom >= 14)
    updateCells(showGrid ? cells : null)
    updateTracks(input.tracks)
    updateMovements(input.movements)
    scene.requestRender()
    const signature = [lastView, shelters, selectedId, closedIds, showShelters, userLocation]
    if (signature.every((part, index) => part === previousPins[index])) return
    previousPins = signature
    points.removeAll()
    labels.removeAll()
    poles.removeAll()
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
      const c = color(s.virtual ? '#ae5700' : closed.has(s.id) ? '#6b7280' : selected ? '#09234a' : '#1855d8')
      const height = multi || !s.capacity ? 0 : Math.min(320, Math.sqrt(s.capacity) * 2.5)
      const id = {group}
      const top = {id, position: point(s.lon, s.lat, height || 1), disableDepthTestDistance: Infinity}
      if (!multi) points.add({...top, pixelSize: selected ? 22 : 14,
        color: c, outlineColor: C.Color.WHITE, outlineWidth: 2.5})
      if (multi || selected) labels.add({...top, text: multi ? String(group.length) : s.name,
        font: 'bold 14px sans-serif', showBackground: true, backgroundColor: c,
        backgroundPadding: new C.Cartesian2(8, 6), horizontalOrigin: C.HorizontalOrigin.CENTER,
        pixelOffset: new C.Cartesian2(0, multi ? 0 : -30)})
      if (height) poles.add({id, positions: [point(s.lon, s.lat), top.position], width: selected ? 10 : 6,
        material: C.Material.fromType('Color', {color: c.withAlpha(0.82)})})
    }
    if (userLocation) points.add({position: point(userLocation.lon, userLocation.lat, 1),
      disableDepthTestDistance: Infinity, pixelSize: 19, color: color('#00a7aa'), outlineColor: C.Color.WHITE, outlineWidth: 3})
  }

  camera.moveEnd.addEventListener(() => {
    if (commanded && C.Cartesian3.distance(commanded,camera.positionWC) < 0.001) return
    commanded = null
    const pixel = centerPixel()
    const ray = camera.getPickRay(pixel)
    const p = (ray && scene.globe.pick(ray,scene)) || camera.pickEllipsoid(pixel)
    if (!p) return
    const q = C.Cartographic.fromCartesian(p)
    const lat = C.Math.toDegrees(q.latitude)
    const zoom = clampZoom(Math.log2(rangeFactor(lat) / C.Cartesian3.distance(p, camera.positionWC)))
    // 원점을 카메라가 바라보는 지점에 두어 직접 회전한 시점도 다음 이동에서 유지한다.
    const local = C.Matrix4.inverseTransformation(C.Transforms.eastNorthUpToFixedFrame(p), new C.Matrix4())
    const direction = C.Matrix4.multiplyByPointAsVector(local, camera.directionWC, new C.Cartesian3())
    heading = Math.atan2(direction.x, direction.y)
    pitch = C.Math.clamp(C.Math.asinClamped(direction.z), -1.55, -0.35)
    lastView = {lon: C.Math.toDegrees(q.longitude), lat, zoom}
    onView(lastView)
    if (input) draw(input)
  })
  viewer.screenSpaceEventHandler.setInputAction(e => {
    const picked = scene.pick(e.position)
    const target = picked?.id
    if (target?.group) onSelect(target.group)
    else if (pickedCells.has(target?.id)) onCell(pickedCells.get(target.id))
    else if (target?.building) onBuilding(target.building)
    else if (native.owns(picked)) {
      const hit = scene.pickPositionSupported && scene.pickPosition(e.position)
      if (hit) {
        const location = C.Cartographic.fromCartesian(hit)
        onFootprint(C.Math.toDegrees(location.longitude),C.Math.toDegrees(location.latitude))
      }
    }
    else onSelect([])
  }, C.ScreenSpaceEventType.LEFT_CLICK)
  const overlay = []
  function highlight(building) {
    for (const previous of overlay.splice(0)) entities.remove(previous)
    for (const [outer,...holes] of building?.polygons || []) {
      const coords = ring => C.Cartesian3.fromDegreesArray(ring.slice(0,-1).flat())
      const entity = entities.add({polygon:{
        hierarchy:new C.PolygonHierarchy(coords(outer),holes.map(h=>new C.PolygonHierarchy(coords(h)))),
        material:color('#ff861b').withAlpha(.72),classificationType:C.ClassificationType.BOTH
      }})
      entity.building = building
      overlay.push(entity)
    }
    scene.requestRender()
  }
  const resize = new ResizeObserver(() => {
    if (lastView && element.clientWidth && element.clientHeight) go(lastView)
  })
  resize.observe(element)
  return {go, draw, buildings, highlight, orient, destroy() {
    resize.disconnect()
    clearTimeout(terrainTimer)
    native.destroy()
    cancelAnimationFrame(pending)
    viewer.destroy()
  }}
}
