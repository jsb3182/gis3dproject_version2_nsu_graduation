import {METERS_PER_FLOOR} from './buildings.js'

// 건물마다 Entity를 만들지 않고 한 묶음으로 워커에서 삼각분할한다.
export function buildingLayer(C, scene) {
  let batch, selected, stopWaiting
  const parts = new Map()
  const accent = C.Color.fromCssColorString('#ff861b')
  const colors = ['#acb5bc','#d1cfc4','#b8ccdb','#98b7d4','#7fa8cc'].map(hex =>
    C.Color.fromCssColorString(hex))
  const ring = coords => C.Cartesian3.fromDegreesArray(coords.slice(0,-1).flat())
  const hierarchy = ([outer,...holes]) => new C.PolygonHierarchy(
    ring(outer),holes.map(h => new C.PolygonHierarchy(ring(h)))
  )
  function select(id) {
    stopWaiting?.()
    stopWaiting = undefined
    if (!batch || selected === id) return
    if (!batch.ready) {
      // 비동기 삼각분할이 끝나야 개별 색상 값을 수정할 수 있다.
      stopWaiting = scene.postRender.addEventListener(() => {
        if (batch.ready) select(id)
      })
      return
    }
    for (const key of [selected,id]) {
      for (const part of parts.get(key) || []) {
        const attributes = batch.getGeometryInstanceAttributes(part)
        if (attributes) attributes.color = C.ColorGeometryInstanceAttribute.toValue(key === id ? accent : colors[part.shade])
      }
    }
    selected = id
    scene.requestRender()
  }
  function draw(buildings, selectedId) {
    stopWaiting?.()
    stopWaiting = undefined
    parts.clear()
    selected = selectedId
    if (batch) scene.primitives.remove(batch)
    batch = undefined
    const instances = []
    for (const building of buildings) {
      const {floors,polygons} = building
      const shade = !floors ? 0 : floors <= 2 ? 1 : floors <= 5 ? 2 : floors <= 10 ? 3 : 4
      const color = building.id === selected ? accent : colors[shade]
      const ids = []
      parts.set(building.id,ids)
      for (const polygon of polygons) {
        const geometry = new C.PolygonGeometry({
          polygonHierarchy:hierarchy(polygon), height:0.3,
          extrudedHeight:floors ? floors * METERS_PER_FLOOR : undefined,
          vertexFormat:C.PerInstanceColorAppearance.VERTEX_FORMAT
        })
        const id = {building,shade}
        ids.push(id)
        instances.push(new C.GeometryInstance({id,geometry,
          attributes:{color:C.ColorGeometryInstanceAttribute.fromColor(color)}}))
      }
    }
    if (instances.length) {
      batch = scene.primitives.add(new C.Primitive({
        geometryInstances:instances,
        appearance:new C.PerInstanceColorAppearance({closed:true, translucent:false})
      }))
    }
    scene.requestRender()
  }
  return {draw,select}
}
