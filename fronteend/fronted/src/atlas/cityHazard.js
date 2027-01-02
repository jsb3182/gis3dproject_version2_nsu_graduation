// 천안시의 짧은 거리만 평면 근사한다. 화재·침수는 같은 원형 확산 가정을 쓰는 연구 시나리오다.
const east=89100, north=111000

export function gap(a,b) {
  return Math.hypot((a.lon-b.lon)*east,(a.lat-b.lat)*north)
}

export function validateHazard(fire) {
  if(fire==null) return
  const {lon,lat,radius,kind='fire',growth=0,delay=0}=fire
  if(!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon)>180 || Math.abs(lat)>90)
    throw Error('지도에서 위험 구역의 위치를 지정하세요.')
  if(!['fire','flood'].includes(kind)) throw Error('화재 또는 침수를 선택하세요.')
  if(!Number.isInteger(radius) || radius<20 || radius>1000)
    throw Error('차단 반경은 20~1,000m로 지정하세요.')
  if(!Number.isFinite(growth) || growth<0 || growth>200)
    throw Error('분당 확산 거리는 0~200m로 지정하세요.')
  if(!Number.isInteger(delay) || delay<0 || delay>1200)
    throw Error('확산 시작은 0~1,200초 사이의 정수로 지정하세요.')
}

// 확산 시작 전에도 최초 반경이 존재한다. 기존의 반경만 있는 설정은 고정 차단이다.
export function hazardRadius(fire,elapsedSeconds=0) {
  if(!fire) return 0
  return fire.radius+(fire.growth??0)*Math.max(0,elapsedSeconds-(fire.delay??0))/60
}

// 상대 위치 (x,y)+t·(u,v), 반경 r+t·dr에서 거리 제곱과 반경 제곱의 차를 최소화한다.
// 0 ≤ t ≤ 1. 이차항이 양수일 때만 구간 내부에 최솟값이 있을 수 있다.
function touches(x,y,u,v,r,dr) {
  const quadratic=u*u+v*v-dr*dr
  if(quadratic<=0) return x*x+y*y<=r*r || (x+u)**2+(y+v)**2<=(r+dr)**2
  const t=Math.max(0,Math.min(1,(r*dr-x*u-y*v)/quadratic))
  return (x+t*u)**2+(y+t*v)**2<=(r+t*dr)**2
}

// 구간 통과 중 확산이 시작되면 그 시각을 기준으로 두 구간을 각각 검사한다.
export function intersects(a,b,fire,start=0,end=start) {
  if(!fire) return false
  const x=(a.lon-fire.lon)*east, y=(a.lat-fire.lat)*north
  const u=(b.lon-a.lon)*east, v=(b.lat-a.lat)*north
  if(!fire.growth || end<=(fire.delay??0)) return touches(x,y,u,v,fire.radius,0)
  const r=hazardRadius(fire,start), dr=hazardRadius(fire,end)-r
  if(start<(fire.delay??0)) {
    const t=(fire.delay-start)/(end-start)
    if(touches(x,y,t*u,t*v,r,0)) return true
    return touches(x+t*u,y+t*v,(1-t)*u,(1-t)*v,r,dr)
  }
  return touches(x,y,u,v,r,dr)
}

// 도로 선분 중 병목 원 내부에 있는 비율만 가산한다. 경계에 한 점만 접하면 통과 거리는 0이다.
export function bottleneckImpact(a,b,zone) {
  const x=(a.lon-zone.lon)*east, y=(a.lat-zone.lat)*north
  const u=(b.lon-a.lon)*east, v=(b.lat-a.lat)*north
  const length2=u*u+v*v
  if(!length2) return null
  const center=-(x*u+y*v)/length2
  const half2=(zone.radius**2-(x+u*center)**2-(y+v*center)**2)/length2
  if(half2<=0) return null
  const half=Math.sqrt(half2)
  const enter=Math.max(0,center-half), exit=Math.min(1,center+half)
  if(enter>=exit) return null
  const extra=(exit-enter)*zone.penalty/100
  const factor=1+extra
  const forward=[]
  const point=t=>({lon:a.lon+t*(b.lon-a.lon),lat:a.lat+t*(b.lat-a.lat)})
  if(enter>0) forward.push({point:point(enter),fraction:enter/factor})
  if(exit<1) forward.push({point:point(exit),fraction:(exit+extra)/factor})
  const reverse=forward.slice().reverse().map(({point,fraction})=>({point,fraction:1-fraction}))
  return {factor,forward,reverse}
}
