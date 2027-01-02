export const disasterColors=Object.freeze({
  fire:'#d82e1c',flood:'#0968d8',quake:'#244057',slide:'#935021',
  wildfire:'#e76e09',chemical:'#008267',crowd:'#bd1e68'
})

// 한 칸을 16×16 화소로 그린다. 색을 구분하기 어려워도 방향과 모양으로 재난을 식별할 수 있다.
const size=16
const motifs={
  fire:(x,y)=>(x+y)%size<2,
  flood:(x,y)=>Math.abs(y-7.5-2*Math.sin(x*Math.PI/8))<1,
  quake:(x,y)=>Math.abs(x-(y<8 ? 10-y*.75 : 11-(y-8)*.75))<1 || (y===8 && x>=4 && x<=11),
  slide:(x,y)=>((x-y+size)%size<2 && y<11) || (y===10 && x>=5 && x<=10),
  wildfire:(x,y)=>Math.abs(y-4-Math.abs(x-7.5))<1,
  chemical:(x,y)=>Math.abs(Math.abs(x-7.5)+Math.abs(y-7.5)-5)<1,
  crowd:(x,y)=>(x%8-3.5)**2+(y%8-3.5)**2<3
}
const patterns=Object.fromEntries(Object.entries(motifs).map(([kind,draw])=>[kind,
  Uint8Array.from({length:size*size},(_,i)=>draw(i%size,Math.floor(i/size)))]))

// 네 이웃을 각각 검사해 북쪽이 첫 행인 격자 외곽과 중간의 빈칸을 보존한다.
function edges(values,i,width,value) {
  return (values[i-width]!==value ? 1 : 0) |
    ((i+1)%width===0 || values[i+1]!==value ? 2 : 0) |
    (values[i+width]!==value ? 4 : 0) |
    (i%width===0 || values[i-1]!==value ? 8 : 0)
}

function paint(data,stride,col,row,kind,severity,edge,overlap) {
  const rgb=parseInt(disasterColors[kind].slice(1),16)
  const r=rgb>>16, g=(rgb>>8)&255, b=rgb&255
  const pattern=patterns[kind]
  const alpha=66+severity*38
  for (let y=0;y<size;y++) {
    let i=4*((row*size+y)*stride+col*size)
    for (let x=0;x<size;x++,i+=4) {
      const border=((edge&1)&&y<2)||((edge&2)&&x>=size-2)||((edge&4)&&y>=size-2)||((edge&8)&&x<2)
      // 아직 도달하지 않은 셀은 예상 범위 바깥선만 점선으로 표시한다.
      if (!severity && (!border || (x+y)%8>4)) continue
      const stripe=(x+y)%size
      if (overlap && stripe<4) {
        data[i]=data[i+1]=data[i+2]=stripe<2 ? 255 : 20
        data[i+3]=216
        continue
      }
      const highlight=severity && !border && pattern[y*size+x]
      data[i]=highlight ? (r+255)>>1 : r
      data[i+1]=highlight ? (g+255)>>1 : g
      data[i+2]=highlight ? (b+255)>>1 : b
      data[i+3]=!severity ? 156 : border ? 225 : alpha
    }
  }
}

// 워커가 반환한 동일한 도달 시각 배열에 대해 다음 변화 전까지는 캔버스 하나만 공유한다.
const cache=new WeakMap()
export function disasterImage(state,createCanvas=()=>document.createElement('canvas')) {
  if (!state) return null
  const {width,height,bounds,layers,seconds}=state
  if (![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=128) ||
      !Number.isFinite(seconds) || seconds<0 || !Array.isArray(layers) || !layers.length ||
      !Array.isArray(bounds) || bounds.length!==4 || !bounds.every(Number.isFinite)) return null
  const [west,south,east,north]=bounds
  if (west>=east || south>=north || west< -180 || east>180 || south< -85 || north>85) return null
  const count=width*height
  if (layers.some(l=>!l || !Object.hasOwn(disasterColors,l.kind) ||
      l.arrival?.length!==count || l.level?.length!==count)) return null
  const last=cache.get(layers)
  if (last && last.width===width && last.height===height && bounds.every((n,i)=>n===last.bounds[i]) &&
      last.from<=seconds && seconds<last.until) return last.frame

  const active=new Uint16Array(count), final=new Uint16Array(count)
  const severity=new Uint8Array(count), overlap=new Uint8Array(count)
  let from=0, until=Infinity, visible=false
  for (let i=0;i<count;i++) {
    let latest=-1
    for (let k=0;k<layers.length;k++) {
      const {arrival,level}=layers[k]
      const time=arrival[i], value=level[i]
      if (!Number.isInteger(time) || time<0 || !Number.isInteger(value) || value<1 || value>3) continue
      visible=true
      if (!final[i] || value>=layers[final[i]-1].level[i]) final[i]=k+1
      if (time>seconds) { until=Math.min(until,time);continue }
      from=Math.max(from,time)
      // 현재 도달한 것끼리만 비교한다. 강도가 같으면 나중에 도달한 재난을 표시한다.
      if (active[i]) overlap[i]=1
      if (value>severity[i] || (value===severity[i] && time>=latest)) {
        active[i]=k+1
        severity[i]=value
        latest=time
      }
    }
  }
  if (!visible) return null
  const image=createCanvas()
  image.width=width*size
  image.height=height*size
  const context=image.getContext('2d')
  const pixels=context.createImageData(image.width,image.height)
  for (let i=0;i<count;i++) {
    if (!final[i]) continue
    const id=active[i]||final[i]
    const edge=edges(active[i]?active:final,i,width,id)
    if (active[i] || edge) paint(pixels.data,image.width,i%width,Math.floor(i/width),
      layers[id-1].kind,severity[i],edge,overlap[i])
  }
  context.putImageData(pixels,0,0)
  const frame={image,extent:bounds.slice(),resolution:[(east-west)/image.width,(north-south)/image.height],pixelRatio:1}
  cache.set(layers,{width,height,bounds:frame.extent,from,until,frame})
  return frame
}
