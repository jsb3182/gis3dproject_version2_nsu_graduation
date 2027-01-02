export const labels={all:'미배정',network:'보행망 미연결',time:'시간 초과',slow:'경사·보행 지연',capacity:'정원 부족',hazard:'재난 차단'}
export function cityLayer(rows,plan,metric,after) {
  const byCode=new Map(plan.areas.map(row=>[row.code,row]))
  const colors=['#e4f4ed','#99d6c6','#f5d591','#ed9a67','#c95b49']
  const buckets=colors.map((color,i)=>({min:i*20,color,label:String(i*20)}))
  const areas=rows.map(r=>{
    const a=byCode.get(r.code)
    const n=!after ? a.people-a.before : metric==='all' ? a.people-a.served : a.reasons[metric]
    const value=a.people ? n*100/a.people : null
    return {...r,value,color:value==null ? '#cbd2da' : colors[Math.min(4,Math.floor(value/20))]}
  })
  return {areas,buckets,ceiling:100,metric:'city',meta:{title:(after?'설치 후 '+labels[metric]:'설치 전 미배정')+' 비율',unit:'%'}}
}

export function tripsFor(result,plan,code,senior,detoursOnly=false) {
  const accept=t=>(!detoursOnly||result.tracks[t.path].detour) && (!code||result.tracks[t.path].code===code) && (!senior||t.key%2===1)
  return result.beforeTrips.concat(plan.flows).filter(accept).map(t=>{
    const {coords,times}=result.tracks[t.path]
    return {added:t.site>=0,senior:t.key%2===1,n:t.n,time:t.time,
      track:{coords,times,road:coords.slice(1,-1),access:[coords.slice(0,2),coords.slice(-2)]}}
  })
}

export function cityFrame(trips,seconds,after) {
  const dots=[]
  let before=0,total=0
  for(const t of trips) {
    if(seconds>=t.time) {
      total+=t.n
      if(!t.added) before+=t.n
      continue
    }
    if(!after && t.added) continue
    const {coords,times}=t.track
    let i=1
    while(i<times.length-1 && times[i]<=seconds) i++
    const f=(seconds-times[i-1])/(times[i]-times[i-1]||1)
    const [x,y]=coords[i-1],[u,v]=coords[i]
    dots.push({lon:x+f*(u-x),lat:y+f*(v-y),people:t.n,status:t.added?'added':'road',senior:t.senior})
  }
  return {before,total,dots}
}
