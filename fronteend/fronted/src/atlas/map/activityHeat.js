// 고정 구간을 쓰므로 화면 확대, 행정구역 선택, 재생 시각에 따라 같은 값의 색이 바뀌지 않는다.
const population = [
  {min:1,label:'1–19',color:'#4dbeb9'},
  {min:20,label:'20–99',color:'#087c85'},
  {min:100,label:'100–499',color:'#f6bc35'},
  {min:500,label:'500–1,499',color:'#ef651b'},
  {min:1500,label:'1,500+',color:'#c11938'}
]
const change = [
  {min:-Infinity,label:'−50 이하',color:'#1451ba'},
  {min:-49,label:'−49~−1',color:'#2d9fd3'},
  {min:1,label:'+1~49',color:'#f88a24'},
  {min:50,label:'+50 이상',color:'#c92335'}
]
const titles = {population:'출발점별 대피 수요',change:'상주 대비 증감',remaining:'출발점별 미도착'}

export function activityLayer(rows,points,metric,selected='') {
  const buckets = metric==='change' ? change : population
  const hot = []
  for (const {lon,lat,code,people,home} of points) {
    if (selected && selected!==code) continue
    if (metric==='change' && (!Number.isSafeInteger(home) || home<0)) continue
    const value = metric==='change' ? people-home : people
    if (!Number.isSafeInteger(value) || !value || !Number.isSafeInteger(people) || people<0 ||
        !Number.isFinite(lon) || Math.abs(lon)>180 || !Number.isFinite(lat) || Math.abs(lat)>=90) continue
    const level = buckets.findLastIndex(b=>value>=b.min)
    hot.push({lon,lat,code,value,level})
  }
  return {activity:true,areas:rows,metric,hot,buckets,ceiling:null,meta:{title:titles[metric],unit:'명'}}
}

// 500m 격자를 동·리 경계로 나눈 출발점마다 지상 약 350m까지 색을 흐린다.
// 겹치는 부분은 가장 가까운 출발점 색만 남겨 양수와 음수가 중첩되어도 상쇄하거나 더하지 않는다.
const cache = new WeakMap()
export function activityImage(layer,createCanvas=()=>document.createElement('canvas')) {
  if (!layer?.activity || !layer.hot.length) return null
  if (cache.has(layer)) return cache.get(layer)
  const colors = layer.buckets.map(b=>parseInt(b.color.slice(1),16))
  const radius = 350, dy = 111200
  let west=Infinity, east=-Infinity, south=Infinity, north=-Infinity
  for (const {lon,lat} of layer.hot) {
    west=Math.min(west,lon)
    east=Math.max(east,lon)
    south=Math.min(south,lat)
    north=Math.max(north,lat)
  }
  const dx = dy*Math.cos((south+north)*Math.PI/360)
  west-=radius/dx
  east+=radius/dx
  south-=radius/dy
  north+=radius/dy
  const image=createCanvas()
  const metres=Math.max(8,(east-west)*dx/1280,(north-south)*dy/1280)
  const width=image.width=Math.ceil((east-west)*dx/metres)
  const height=image.height=Math.ceil((north-south)*dy/metres)
  const ctx=image.getContext('2d')
  const pixels=ctx.createImageData(width,height)
  const values=pixels.data
  const sx=width/(east-west), sy=height/(north-south)
  const rx=sx*radius/dx, ry=sy*radius/dy
  for (const {lon,lat,level} of layer.hot) {
    const cx=(lon-west)*sx-.5, cy=(north-lat)*sy-.5
    const rgb=colors[level]
    const startX=Math.max(0,Math.ceil(cx-rx)), endX=Math.min(width-1,Math.floor(cx+rx))
    const startY=Math.max(0,Math.ceil(cy-ry)), endY=Math.min(height-1,Math.floor(cy+ry))
    for (let y=startY;y<=endY;y++) {
      const vertical=1-((y-cy)/ry)**2
      for (let x=startX;x<=endX;x++) {
        const alpha=Math.round(222*(vertical-((x-cx)/rx)**2))
        const i=(y*width+x)*4
        if (alpha<=values[i+3]) continue
        values[i]=rgb>>16
        values[i+1]=(rgb>>8)&255
        values[i+2]=rgb&255
        values[i+3]=alpha
      }
    }
  }
  ctx.putImageData(pixels,0,0)
  const frame={image,extent:[west,south,east,north],resolution:[1/sx,1/sy],pixelRatio:1}
  cache.set(layer,frame)
  return frame
}

// Cesium에도 같은 캔버스를 직접 전달한다. 재생 중 PNG 인코딩과 외부 요청을 하지 않는다.
export function globeActivity(C,layers) {
  let previous, overlay
  return function update(layer) {
    const frame=activityImage(layer)
    if (frame===previous) return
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
  }
}
