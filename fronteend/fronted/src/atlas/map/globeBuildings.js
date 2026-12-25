import {METERS_PER_FLOOR} from './buildings.js'

// 건물마다 Entity를 만들지 않고 한 묶음으로 워커에서 삼각분할한다.
export function buildingLayer(C, scene) {
  let batch
  const colors = ['#acb5bc','#e9e7dc','#d5e3ed','#b4cde2','#95b8d5'].map(hex =>
    C.Color.fromCssColorString(hex))
  const ring = coords => C.Cartesian3.fromDegreesArray(coords.slice(0,-1).flat())
  const hierarchy = ([outer,...holes]) => new C.PolygonHierarchy(
    ring(outer),holes.map(h => new C.PolygonHierarchy(ring(h)))
  )
  function draw(buildings) {
    if (batch) scene.primitives.remove(batch)
    batch = undefined
    const instances = []
    for (const building of buildings) {
      const {floors,polygons} = building
      const shade = !floors ? 0 : floors <= 2 ? 1 : floors <= 5 ? 2 : floors <= 10 ? 3 : 4
      for (const polygon of polygons) {
        const geometry = new C.PolygonGeometry({
          polygonHierarchy:hierarchy(polygon), height:0.3,
          extrudedHeight:floors ? floors * METERS_PER_FLOOR : undefined,
          vertexFormat:C.PerInstanceColorAppearance.VERTEX_FORMAT
        })
        instances.push(new C.GeometryInstance({id:{building},geometry,
          attributes:{color:C.ColorGeometryInstanceAttribute.fromColor(colors[shade])}}))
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
  return draw
}
