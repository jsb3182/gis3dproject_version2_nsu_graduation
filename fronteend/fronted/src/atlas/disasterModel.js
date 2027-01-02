// 100m 격자별 최초 통제 시각을 계산하는 연구 가정이다. 실제 재난에 맞춰 보정하지 않았다.
import {risks,weatherNames} from './disasterData.js'
import {disasterField} from './disasterField.js'

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
const directions=[[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]]
function localGrid(data,graph,{lon,lat}) {
  const [west,south,east,north]=data.bounds, dx=(east-west)/data.width,dy=(north-south)/data.height
  if(!Number.isFinite(lon)||!Number.isFinite(lat)||lon<west||lon>=east||lat>north||lat<=south)
    throw Error('분석 자료가 있는 천안시 안쪽을 선택하세요.')
  const cx=Math.floor((lon-west)/dx),cy=Math.floor((north-lat)/dy)
  const left=Math.max(0,cx-36),top=Math.max(0,cy-36)
  const width=Math.min(data.width,cx+37)-left,height=Math.min(data.height,cy+37)-top
  const bounds=[west+left*dx,north-(top+height)*dy,west+(left+width)*dx,north-top*dy]
  const n=width*height
  const grid={width,height,bounds,dx,dy,n,x:cx-left,y:cy-top}
  for(const k of ['dem','water','forest','buildings','heightClass'])
    grid[k]=Uint16Array.from({length:n},(_,i)=>data[k][(top+Math.floor(i/width))*data.width+left+i%width])
  grid.people=new Uint32Array(n)
  for(const p of graph.cells) {
    const x=Math.floor((p.lon-west)/dx)-left,y=Math.floor((north-p.lat)/dy)-top
    if(x>=0&&x<width&&y>=0&&y<height) grid.people[y*width+x]+=p.people
  }
  return grid
}
function influence(g) {
  const {width:w,height:h,n,people}=g
  const nearby=new Float64Array(n)
  for(let i=0;i<n;i++) if(people[i]){
    const x=i%w,y=Math.floor(i/w)
    for(let b=Math.max(0,y-2);b<=Math.min(h-1,y+2);b++)
      for(let a=Math.max(0,x-2);a<=Math.min(w-1,x+2);a++)
        nearby[b*w+a]+=people[i]/(1+Math.hypot(a-x,b-y))
  }
  return nearby
}

// 기상 풍향은 불어오는 쪽이므로 이동 방향은 반대로 둔다.
function propagate(g,kind,weather,intensity,start,end) {
  const {width:w,height:h,x:cx,y:cy,n,dem,water,forest,buildings,heightClass}=g
  const origin=cy*w+cx, scale=[0,.7,1,1.4][intensity]
  const arrival=new Int32Array(n).fill(-1),level=new Uint8Array(n)
  const vx=-Math.sin(Math.PI/180*weather.direction),vy=Math.cos(Math.PI/180*weather.direction)
  const wind=Math.min(1,weather.wind/10),dry=(100-weather.humidity)/100
  const density=i=>Math.min(1,buildings[i]/18+heightClass[i]/36)
  const impact=(i,t,l)=>{
    if(t>end) return
    level[i]=clamp(Math.round(l),1,3)
    arrival[i]=Math.ceil(t)
  }
  if(['quake','chemical','crowd'].includes(kind)) {
    const nearby=kind==='crowd'?influence(g):null
    for(let i=0;i<n;i++) {
      const x=i%w-cx,y=Math.floor(i/w)-cy,r=Math.hypot(x,y)
      if(kind==='quake') {
        const score=scale*(1+2*density(i))/(1+r/5)
        if(!r||score>=1.45) impact(i,start,score*1.35)
        else if(score>=1.13) impact(i,start+120,1)
      } else if(kind==='crowd') {
        const score=scale*(1+density(i)+Math.min(2,nearby[i]/1000))/(1+r/2.1)
        if(!r||score>=.72) impact(i,0,score*1.7)
      } else {
        // 훈련용 하풍 통제 띠. 물질·배출량·농도·피해량 계산은 하지 않는다.
        const along=x*vx+y*vy, across=Math.abs(y*vx-x*vy)
        const reach=scale*(5+wind*9)
        if(along>=-1&&along<=reach&&across<=scale*1.3+Math.max(0,along)*.32)
          impact(i,start+40*r/(scale*(.6+wind)),3-2*r/reach)
      }
    }
  } else {
    // 인접 칸의 전파 비용을 합산해 먼저 도달하는 경로를 구한다.
    const dist=new Float64Array(n).fill(Infinity), queue=[]
    function push(i,t) {
      if(t>end||t>=dist[i]) return
      dist[i]=t
      let lo=0,hi=queue.length
      while(lo<hi) {
        const mid=(lo+hi)>>1
        if(queue[mid][0]>t) lo=mid+1
        else hi=mid
      }
      queue.splice(lo,0,[t,i])
    }
    push(origin,start)
    const rain=Math.min(1,weather.rain/25)
    while(queue.length) {
      const [t,i]=queue.pop()
      if(t>dist[i]) continue
      impact(i,t,3-2*(t-start)/Math.max(end-start,1))
      const a=i%w,b=Math.floor(i/w)
      for(const [x,y] of directions) {
        if(a+x<0||a+x>=w||b+y<0||b+y>=h) continue
        const j=i+y*w+x, rise=dem[j]-dem[i], length=x&&y?Math.SQRT2:1
        const tail=wind*(x*vx+y*vy)/length
        let cost
        if(kind==='flood') {
          const lift=Math.max(0,dem[j]-dem[origin])
          const opening=start+lift*90/(scale*(.45+rain))
          cost=(water[j]?38:78)*(1+Math.min(3,Math.max(0,rise)*.24))/(.65+rain)
          push(j,Math.max(opening,t+length*cost/scale))
          continue
        }
        if(kind==='slide') {
          if(rise>=0) continue
          cost=(105+80*(1-rain))/(1+Math.min(-rise/8,2))
        } else if(kind==='wildfire') {
          if(water[j]&&!forest[j]) continue
          cost=(forest[j]?74:285)*Math.exp(-.9*tail-clamp(rise/70,-.4,.4))/(.5+dry)
        } else {
          cost=(245-170*density(j))*Math.exp(-.7*tail)/(.7+dry*.6)
          if(water[j]&&!buildings[j]) cost*=2
        }
        push(j,t+cost*length/scale)
      }
    }
  }
  const count=arrival.reduce((v,t)=>v+Number(t>=0),0)
  const clipped=arrival.some((t,i)=>t>=0&&(i%w===0||i%w===w-1||i<w||i>=n-w))
  return {kind,start,arrival,level,count,clipped}
}

export function makeDisasters(data,graph,event,limit) {
  const {kind,secondary='',weather='mild',intensity=2,lag=60,strict=false,compare=true}=event
  if(!Object.hasOwn(risks,kind)||!Object.hasOwn(weatherNames,weather)||![1,2,3].includes(intensity)||
    !Number.isInteger(lag)||lag<0||lag>=limit||typeof compare!=='boolean'||typeof strict!=='boolean'||
    typeof secondary!=='string'||(secondary&&(!Object.hasOwn(risks,secondary)||kind===secondary||secondary==='crowd')))
    throw Error('재난 유형과 추가 재난의 시작 시각을 확인하세요.')
  const g=localGrid(data,graph,event), met=data.weather[weather]
  const build=(k,t=0,l=intensity)=>propagate(g,k,met,l,t,limit)
  const primary=build(kind),layers=[primary]
  if(secondary) layers.push(build(secondary,lag))
  const scenario=(id,title,ls)=>({id,title,field:disasterField(g,ls,strict)})
  const events=[scenario(secondary?'compound':kind,layers.map(l=>risks[l.kind]).join(' → '),layers)]
  if(compare) {
    if(secondary) {
      events.push(scenario(kind,risks[kind]+' 단독',[primary]),scenario(secondary,risks[secondary]+' 단독',[layers[1]]))
    } else {
      for(const l of [1,2,3]) if(l!==intensity)
        events.push(scenario('level'+l,risks[kind]+' '+l+'단계',[build(kind,0,l)]))
    }
    events.push(scenario('clear','재난 없음',[]))
  }
  return {events,overlay:{width:g.width,height:g.height,bounds:g.bounds,layers},weather:met}
}
