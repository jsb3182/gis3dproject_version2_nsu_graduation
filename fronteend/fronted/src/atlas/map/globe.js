import { TILE_URL, WORLD_RESOLUTION, GRID_COLORS, cellBounds, clampZoom } from './atlasData.js'

export async function createGlobe(element, onView, onSelect, onCell) {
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
  scene.globe.baseColor = C.Color.fromCssColorString('#dce6ef')
  scene.screenSpaceCameraController.minimumZoomDistance = 70
  scene.screenSpaceCameraController.maximumZoomDistance = 4000000
  const color = C.Color.fromCssColorString
  const position = C.Cartesian3.fromDegrees
  const point = (x, y, h = 0) => position(x, y, h)
  const centerPixel = () => new C.Cartesian2(element.clientWidth / 2, element.clientHeight / 2)
  const rangeFactor = lat => WORLD_RESOLUTION * Math.cos(lat * Math.PI / 180) *
    Math.max(1, element.clientHeight) / (2 * Math.tan(camera.frustum.fovy / 2))
  let input, lastView
  const items = new Map()
  function go(pos) {
    lastView = pos
    camera.lookAt(point(pos.lon, pos.lat), new C.HeadingPitchRange(0, -Math.PI * 0.28,
      rangeFactor(pos.lat) / 2 ** pos.zoom))
    camera.lookAtTransform(C.Matrix4.IDENTITY)
    if (input) draw(input)
    onView(pos)
  }
  function draw(props) {
    input = props
    if (!lastView) return
    const step = 360 * 42 / (256 * 2 ** lastView.zoom)
    const latStep = step * Math.cos(lastView.lat * Math.PI / 180)
    // 화면 전환 직후에는 이전 프레임의 투영 행렬이 남는다. 중심과 축척으로 가시 후보를 정한다.
    const radius = Math.hypot(element.clientWidth, element.clientHeight) * step / 24
    const inBounds = p => Math.abs(p.lon - lastView.lon) <= radius && Math.abs(p.lat - lastView.lat) <= radius
    entities.suspendEvents()
    try {
      entities.removeAll()
      items.clear()
      if (props.showGrid) for (const cell of props.cells) {
        const b = cellBounds(cell)
        if (!b || !inBounds(cell)) continue
        const entity = entities.add({rectangle: {
          coordinates: C.Rectangle.fromDegrees(...b.extent), height: 0,
          material: color(GRID_COLORS[b.level]).withAlpha(0.5)
        }})
        items.set(entity.id, {cell})
      }
      const bins = new Map(), closed = new Set(props.closedIds)
      if (props.showShelters) for (const s of props.shelters) {
        if (!inBounds(s)) continue
        const key = s.id === props.selectedId || s.virtual ? s.id :
          Math.round(s.lon / step) + ':' + Math.round(s.lat / latStep)
        if (!bins.has(key)) bins.set(key, [])
        bins.get(key).push(s)
      }
      for (const group of bins.values()) {
        const s = group[0], selected = s.id === props.selectedId
        const multi = group.length > 1
        const c = color(s.virtual ? '#ae5700' : closed.has(s.id) ? '#6b7280' : selected ? '#09234a' : '#1855d8')
        const height = multi || !s.capacity ? 0 : Math.min(320, Math.sqrt(s.capacity) * 2.5)
        const entity = entities.add({
          position: point(s.lon, s.lat, height || 1),
          point: multi ? undefined : {pixelSize: selected ? 22 : 14, color: c, outlineColor: C.Color.WHITE,
            outlineWidth: 2.5, disableDepthTestDistance: Number.POSITIVE_INFINITY},
          label: multi || selected ? {text: multi ? String(group.length) : s.name,
            font: 'bold 14px sans-serif', showBackground: true, backgroundColor: c,
            backgroundPadding: new C.Cartesian2(8, 6), horizontalOrigin: C.HorizontalOrigin.CENTER,
            pixelOffset: new C.Cartesian2(0, multi ? 0 : -30),
            disableDepthTestDistance: Number.POSITIVE_INFINITY} : undefined,
          polyline: height ? {positions: [point(s.lon, s.lat), point(s.lon, s.lat, height)],
            arcType: C.ArcType.NONE, width: selected ? 10 : 6, material: c.withAlpha(0.82)} : undefined
        })
        items.set(entity.id, {group})
      }
      if (props.userLocation) entities.add({
        position: point(props.userLocation.lon, props.userLocation.lat, 1),
        point: {pixelSize: 19, color: color('#00a7aa'), outlineColor: C.Color.WHITE, outlineWidth: 3}
      })
    } finally {
      entities.resumeEvents()
      scene.requestRender()
    }
  }

  camera.moveEnd.addEventListener(() => {
    const p = camera.pickEllipsoid(centerPixel())
    if (!p) return
    const q = C.Cartographic.fromCartesian(p)
    const lat = C.Math.toDegrees(q.latitude)
    const zoom = clampZoom(Math.log2(rangeFactor(lat) / C.Cartesian3.distance(p, camera.positionWC)))
    lastView = {lon: C.Math.toDegrees(q.longitude), lat, zoom}
    onView(lastView)
    if (input) draw(input)
  })
  viewer.screenSpaceEventHandler.setInputAction(e => {
    const target = items.get(scene.pick(e.position)?.id?.id)
    if (target?.group) onSelect(target.group)
    else if (target?.cell) onCell(target.cell)
  }, C.ScreenSpaceEventType.LEFT_CLICK)
  return {go, draw, destroy: () => viewer.destroy()}
}
