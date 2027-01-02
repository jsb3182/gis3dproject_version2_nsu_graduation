// 북서쪽 모서리가 (0, 0)이다. 격자선 위의 점은 동쪽·남쪽 칸에 한 번만 귀속한다.
// 경위도에서 정수 격자 좌표로 돌아올 때 생기는 부동소수 오차만 제거한다.
function snap(value) {
  const integer=Math.round(value)
  return Math.abs(value-integer)<1e-9 ? integer : value
}

export function disasterField(grid,layers,strict=false) {
  const {bounds,width,height,n,dx,dy}=grid
  const [west,,,north]=bounds
  if(!Number.isInteger(width)||width<1||!Number.isInteger(height)||height<1||width*height!==n||
    !Number.isFinite(dx)||!Number.isFinite(dy)||dx<=0||dy<=0||!Array.isArray(layers))
    throw Error('재난 격자의 크기와 해상도를 확인하세요.')
  const blockedAt=new Int32Array(n).fill(-1)
  const crowd=new Uint8Array(n)
  let hasCrowd=false, hasBlock=false
  for(const {kind,arrival,level} of layers) {
    if(arrival?.length!==n || level?.length!==n) throw Error('재난 격자별 도달 시각과 강도를 확인하세요.')
    for(let i=0;i<n;i++) {
      const t=arrival[i]
      if(t===-1) continue
      if(!Number.isInteger(t)||t<0||t>2147483647||!Number.isInteger(level[i])||level[i]<1||level[i]>3)
        throw Error('재난 격자별 도달 시각과 강도를 확인하세요.')
      if(kind==='crowd') {
        // 군중 밀집은 출발부터 적용하는 지연이다. 중첩된 군중 조건은 가장 큰 값만 쓴다.
        crowd[i]=Math.max(crowd[i],level[i])
        hasCrowd=true
      } else {
        if(blockedAt[i]<0 || t<blockedAt[i]) blockedAt[i]=t
        hasBlock=true
      }
    }
  }

  function index(point) {
    const x=Math.floor(snap((point.lon-west)/dx))
    const y=Math.floor(snap((north-point.lat)/dy))
    return x>=0&&x<width&&y>=0&&y<height ? y*width+x : -1
  }
  function unsafe(point,time) {
    if(!hasBlock) return false
    const i=index(point)
    return i>=0 && blockedAt[i]>=0 && blockedAt[i]<=time
  }
  function exposed(point,time) {
    const i=index(point)
    return i>=0 && (crowd[i]>0 || (blockedAt[i]>=0 && blockedAt[i]<=time))
  }

  // 전체 선분의 비율 u ∈ [0,1]을 기준으로 도형을 자른다. 재난 범위 밖에서 진입하는
  // 도로도 원래 출발 시각과 전체 길이를 유지한 채 가로·세로 격자선에서 차례로 분할한다.
  function traverse(a,b,start,baseSeconds,delay) {
    const x0=snap((a.lon-west)/dx), y0=snap((north-a.lat)/dy)
    const vx=snap((b.lon-west)/dx)-x0, vy=snap((north-b.lat)/dy)-y0
    const none=delay ? 0 : false
    if(!vx && !vy) return none
    let from=0,to=1
    if(vx) {
      const left=-x0/vx, right=(width-x0)/vx
      from=Math.max(from,Math.min(left,right))
      to=Math.min(to,Math.max(left,right))
    } else if(x0<0||x0>=width) return none
    if(vy) {
      const top=-y0/vy, bottom=(height-y0)/vy
      from=Math.max(from,Math.min(top,bottom))
      to=Math.min(to,Math.max(top,bottom))
    } else if(y0<0||y0>=height) return none
    if(from>=to) return none

    // 격자선에서 서쪽·북쪽으로 출발하면 바로 진입하는 칸부터 계산한다.
    const sx=Math.sign(vx), sy=Math.sign(vy)
    const x=snap(x0+from*vx), y=snap(y0+from*vy)
    let col=sx<0 ? Math.ceil(x)-1 : Math.floor(x)
    let row=sy<0 ? Math.ceil(y)-1 : Math.floor(y)
    let nextX=sx ? (col+(sx>0 ? 1 : 0)-x0)/vx : Infinity
    let nextY=sy ? (row+(sy>0 ? 1 : 0)-y0)/vy : Infinity
    const stepX=1/Math.abs(vx), stepY=1/Math.abs(vy)
    let extra=0
    while(row>=0&&row<height&&col>=0&&col<width) {
      const i=row*width+col, until=Math.min(to,nextX,nextY)
      // 차단 뒤에는 다시 열리지 않으므로 칸을 빠져나가는 순간까지 위험이 닿는지 검사한다.
      // 혼잡 지연은 그 칸부터 누적한다. 뒤에 있는 병목이 앞 구간의 통과 시각을 늦추지 않는다.
      extra+=crowd[i]*Math.max(0,until-from)
      if(!delay && blockedAt[i]>=0 && blockedAt[i]<=start+baseSeconds*(until+extra)+1e-8) return true
      if(until>=to) break
      // 모서리를 정확히 지나는 경우 양 축을 함께 이동해 닿기만 한 옆 칸은 건너뛴다.
      if(nextX<=until+1e-12) { col+=sx; nextX+=stepX }
      if(nextY<=until+1e-12) { row+=sy; nextY+=stepY }
      from=until
    }
    return delay ? Math.min(3,extra) : false
  }
  const penalty=(a,b)=>hasCrowd ? traverse(a,b,0,0,true) : 0
  function segment(a,b,start,end) {
    if(!hasBlock) return false
    if(unsafe(a,start)||unsafe(b,end)) return true
    const baseSeconds=end===start ? 0 : (end-start)/(1+penalty(a,b))
    return traverse(a,b,start,baseSeconds,false)
  }
  const excluded=site=>strict && typeof site.id==='string'
  return {bounds,unsafe,exposed,segment,penalty,excluded}
}
