// AI는 고정된 기존 시설의 10분 보행권만 비교한다. 설치 후 배정은 항상 보행망에서 검증한다.
export const aiLabels={gnn:'GNN 미도달',logistic:'로지스틱 미도달',reachable:'보행망 미도달',mismatch:'GNN 판정 불일치'}
export const hazardNames={fire:'화재',flood:'침수',congestion:'혼잡'}
export function riskShare(area,metric='gnn') {
  if(!area?.total) return null
  const n=metric==='mismatch' ? area.falsePositive+area.missed : area.total-area[metric]
  return n/area.total
}
export function researchLayer(rows,ai,metric) {
  const colors=['#e0f2f2','#85cbc3','#fcdf97','#f2985b','#ab392f']
  const areas=rows.map(row=>{
    const share=riskShare(ai.areas[row.code],metric)
    const value=share==null ? null : share*100
    return {...row,value,color:share==null ? '#cbd2da' : colors[Math.min(4,Math.floor(share*5))]}
  })
  return {areas,ceiling:100,metric:'city',
    buckets:colors.map((color,i)=>({min:i*20,color,label:String(i*20)})),
    meta:{title:'기본 10분 · '+aiLabels[metric],unit:'%'}}
}
export function routeImpact(result,plan) {
  const changes={diverted:0,delayed:0,extra:0}
  for(const flow of [...result.beforeTrips,...plan.flows]) {
    const t=result.tracks[flow.path]
    if(t.detour) changes.diverted+=flow.n
    if(t.extra>0) {
      changes.delayed+=flow.n
      changes.extra+=flow.n*t.extra
    }
  }
  return changes
}
