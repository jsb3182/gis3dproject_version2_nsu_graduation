import ImageLayer from 'ol/layer/Image.js'
import ImageSource from 'ol/source/Image.js'
import {transformExtent} from 'ol/proj.js'

// 두 지도는 같은 북쪽 기준 WGS84 영상을 사용한다. 매 프레임마다 PNG로 인코딩하지 않는다.
export function planarRaster(zIndex) {
  const layer=new ImageLayer({zIndex})
  let previous
  function update(frame) {
    if (frame===previous) return
    previous=frame
    if (frame) layer.setExtent(transformExtent(frame.extent,'EPSG:4326','EPSG:3857'))
    layer.setSource(frame ? new ImageSource({projection:'EPSG:4326',loader:()=>frame}) : null)
  }
  return {layer,update}
}

export function globeRaster(C,layers,onTop=false) {
  let previous, overlay
  return function update(frame,alpha=1) {
    // 미도착 히트맵만 교체한 시각에도 재난 영상이 그 위에 남아야 한다.
    if (frame===previous) {
      if (overlay && overlay.alpha!==alpha) overlay.alpha=alpha
      if (overlay && onTop) layers.raiseToTop(overlay)
      return
    }
    previous=frame
    if (overlay) layers.remove(overlay)
    overlay=null
    if (!frame) return
    const {image,extent}=frame
    const rectangle=C.Rectangle.fromDegrees(...extent)
    overlay=layers.addImageryProvider({
      rectangle,tileWidth:image.width,tileHeight:image.height,
      tilingScheme:new C.GeographicTilingScheme({rectangle,numberOfLevelZeroTilesX:1,numberOfLevelZeroTilesY:1}),
      minimumLevel:0,maximumLevel:0,hasAlphaChannel:true,errorEvent:new C.Event(),
      requestImage:async()=>image,getTileCredits:()=>undefined,pickFeatures:()=>undefined
    })
    overlay.alpha=alpha
  }
}
