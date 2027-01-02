import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import ImageLayer from 'ol/layer/Image.js'
import ImageSource from 'ol/source/Image.js'
import { transformExtent } from 'ol/proj.js'
import Feature from 'ol/Feature.js'
import MultiPolygon from 'ol/geom/MultiPolygon.js'
import { Style, Fill, Stroke, Text } from 'ol/style.js'
import { pointFeature } from './atlasData.js'
import { heatColors } from '../districts.js'
import { activityImage } from './activityHeat.js'

export function districtLayer(map) {
  let heat, active, previous, selected, disposed=false
  const source=new VectorSource({wrapX:false})
  const shade=new VectorLayer({source,zIndex:0.6,declutter:true,style:styleFor})
  const activity=new ImageLayer({zIndex:0.5})
  map.addLayer(activity)
  map.addLayer(shade)
  function styleFor(feature,resolution) {
    const row=feature.get('area')
    const chosen=selected===row.code
    const show=chosen || Math.sqrt(row.area)*1000/resolution>(active.activity ? 120 : 72)
    const tint=active.activity ? 'transparent' :
      row.color+((active.metric==='siting'||active.metric==='city') && resolution<12 ? '56' : active.metric==='heat' ? (row.n ? '09':'6b') : chosen?'db':'b8')
    const title=row.name.split(' ').at(-1)
    return new Style({
      fill:new Fill({color:tint}),
      stroke:new Stroke({color:chosen?'#093797':active.activity?'#24405b75':'#ffffffde',width:chosen?3:active.activity?1:1.35}),
      text:show ? new Text({text:title,font:'bold 13px sans-serif',overflow:true,
        fill:new Fill({color:chosen?'#083781':'#152c3e'}),stroke:new Stroke({color:'#fffffff0',width:3})}) : undefined,
      zIndex:chosen?2:1
    })
  }
  function rescale() {
    if (!heat?.getVisible()) return
    // 한 격자가 차지하는 픽셀 폭에 맞춰 여러 격자가 한 색으로 포화되는 현상을 줄인다.
    const radius=Math.round(Math.max(2,Math.min(17,352/map.getView().getResolution())))
    if (heat.getRadius()===radius) return
    heat.setRadius(radius)
    heat.setBlur(Math.ceil(radius*1.12))
  }
  map.getView().on('change:resolution',rescale)
  async function draw(layer,code) {
    if(previous===layer && selected===code) return
    selected=code
    if(previous===layer) { shade.changed();return }
    const reuse=active?.activity && layer?.activity && active.areas===layer.areas
    previous=active=layer
    const frame=activityImage(layer)
    if(frame) activity.setExtent(transformExtent(frame.extent,'EPSG:4326','EPSG:3857'))
    activity.setSource(frame ? new ImageSource({projection:'EPSG:4326',loader:()=>frame}) : null)
    // 같은 179개 경계는 재생 시각마다 다시 투영하지 않는다.
    if(reuse) { shade.changed(); return }
    source.clear(true)
    if(heat) { heat.setVisible(false);heat.getSource().clear(true) }
    if(!layer) return
    source.addFeatures(layer.areas.map(area=>new Feature({area,
      geometry:new MultiPolygon(area.polygons).transform('EPSG:4326','EPSG:3857')
    })))
    if(layer.metric!=='heat' || !layer.peak) return
    if(!heat) {
      const {default:Heatmap}=await import('ol/layer/Heatmap.js')
      if(disposed || layer!==active) return
      heat=new Heatmap({source:new VectorSource({wrapX:false}),zIndex:.5,gradient:heatColors,
        radius:5,blur:6,opacity:.9,weight:f=>f.get('weight')})
      map.addLayer(heat)
    }
    heat.getSource().addFeatures(layer.hot.map(cell=>{
      const f=pointFeature(cell)
      f.set('weight',(cell.heatWeight ?? (cell.population-cell.served))/layer.peak)
      return f
    }))
    heat.setVisible(true)
    rescale()
  }
  return {draw, canPick:layer=>layer!==heat && layer!==activity, dispose(){
    disposed=true
    map.getView().un('change:resolution',rescale)
    if(heat) {map.removeLayer(heat);heat.dispose()}
    map.removeLayer(activity)
    activity.dispose()
    map.removeLayer(shade)
    shade.dispose()
  }}
}
