import Feature from 'ol/Feature.js'
import { circular } from 'ol/geom/Polygon.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { Fill, Stroke, Style } from 'ol/style.js'

// 기존 고정 화재 반경도 지원한다. 0 m에서 시작하면 예상 최대 경계만 그린다.
function hazardFrame(value) {
  if (!value) return null
  const {lon,lat,radius,kind,maxRadius} = value
  if (![lon,lat,radius].every(Number.isFinite) || Math.abs(lon)>180 || Math.abs(lat)>=90 || radius<0) return null
  const limit = Number.isFinite(maxRadius) ? Math.max(radius,maxRadius) : radius
  if (!limit) return null
  const color = kind==='flood' ? '#0968d8' : kind==='congestion' ? '#c56a04' : '#cc3424'
  return {lon,lat,radius,limit,color}
}

function sameArea(a,b) {
  return a?.lon===b?.lon && a?.lat===b?.lat && a?.limit===b?.limit && a?.color===b?.color
}

export function planarHazard() {
  const source = new VectorSource({wrapX:false})
  // 경로, 이동점, 대피소를 가리지 않도록 주제도 바로 위에 둔다.
  const layer = new VectorLayer({source,zIndex:1.1})
  const current = new Feature(), boundary = new Feature()
  let previous
  function update(value) {
    const next = hazardFrame(value)
    const unchanged = sameArea(previous,next)
    if (unchanged && previous?.radius===next?.radius) return
    previous = next
    if (!next) return source.clear(true)
    const {lon,lat,radius,limit,color} = next
    const circle = meters => circular([lon,lat],meters,96).transform('EPSG:4326','EPSG:3857')
    if (!unchanged) {
      current.setStyle(new Style({fill:new Fill({color:color+'40'}),stroke:new Stroke({color,width:2.5})}))
      boundary.setStyle(new Style({stroke:new Stroke({color,width:2,lineDash:[6,5]})}))
      boundary.setGeometry(circle(limit))
    }
    if (radius>0) current.setGeometry(radius===limit ? boundary.getGeometry() : circle(radius))
    for (const [feature,visible] of [[current,radius>0],[boundary,radius<limit]]) {
      if (visible && !source.hasFeature(feature)) source.addFeature(feature)
      if (!visible && source.hasFeature(feature)) source.removeFeature(feature)
    }
  }
  return {layer,update}
}

// 지형과 건물 표면에 최대 범위를 한 번만 투영하고 재생 중에는 반경 비율만 갱신한다.
// st는 원의 경계 상자에서 0~1이다. 확대하거나 기울여도 선 두께는 화면 픽셀에 맞춘다.
const surface = `
czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material m = czm_getDefaultMaterial(materialInput);
  vec2 delta = materialInput.st * 2.0 - 1.0;
  float d = length(delta);
  float pixel = max(0.00001, fwidth(d));
  float alpha = 0.0;
  if (fraction > 0.0) {
    float line = 1.0 - smoothstep(pixel, 2.0 * pixel, abs(d - fraction));
    alpha = max(0.28 * step(d, fraction), line * 0.95);
  }
  if (fraction < 1.0 && d > 0.0) {
    float dash = step(0.42, fract(atan(delta.y, delta.x) * 48.0 / czm_twoPi));
    alpha = max(alpha, dash * 0.84 * smoothstep(1.0 - 2.4 * pixel, 1.0 - pixel, d));
  }
  m.diffuse = czm_gammaCorrect(tint.rgb);
  m.alpha = alpha;
  return m;
}`

export function globeHazard(C,scene) {
  const materials = C.GroundPrimitive.supportsMaterials(scene)
  let previous, primitive
  function update(value) {
    const next = hazardFrame(value)
    if (sameArea(previous,next)) {
      if (previous?.radius===next?.radius) return
      if (materials) {
        primitive.appearance.material.uniforms.fraction = next.radius / next.limit
        previous = next
        return
      }
    }
    previous = next
    if (primitive) scene.groundPrimitives.remove(primitive)
    primitive = null
    if (!next || (!materials && !next.radius)) return
    const {lon,lat,radius,limit,color} = next
    const tint = C.Color.fromCssColorString(color)
    const geometry = new C.CircleGeometry({
      center:C.Cartesian3.fromDegrees(lon,lat), radius:materials ? limit : radius
    })
    // 깊이 텍스처가 없는 구형 장치는 현재 범위만 단색으로 표시한다.
    const geometryInstances = new C.GeometryInstance({geometry, attributes:materials ? {} :
      {color:C.ColorGeometryInstanceAttribute.fromColor(tint.withAlpha(.35))}})
    const appearance = materials ? new C.EllipsoidSurfaceAppearance({
      flat:true, material:new C.Material({fabric:{type:'AtlasHazard',source:surface,
        uniforms:{tint,fraction:radius/limit}},translucent:true})
    }) : new C.PerInstanceColorAppearance({flat:true})
    primitive = scene.groundPrimitives.add(new C.GroundPrimitive({
      geometryInstances,appearance,allowPicking:false,classificationType:C.ClassificationType.BOTH
    }))
  }
  // 선택용 버퍼에서 투영 범위가 뒤쪽 건물의 ID를 덮지 않도록 클릭 순간에만 제외한다.
  function pickThrough(pixel) {
    if (!primitive?.show) return scene.pick(pixel)
    primitive.show = false
    try { return scene.pick(pixel) }
    finally { primitive.show = true }
  }
  return {update,pickThrough}
}
