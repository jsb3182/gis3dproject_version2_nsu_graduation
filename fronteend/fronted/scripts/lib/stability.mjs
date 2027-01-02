// 고정된 시드 집합 자체의 분포를 기술한다. 예측이나 신뢰구간 추정에는 사용하지 않는다.
export function describe(values) {
  const sorted=values.filter(v=>v!==null).sort((a,b)=>a-b)
  if(!sorted.every(Number.isFinite)) throw Error('분포에 잘못된 값이 있습니다.')
  const n=sorted.length
  if(!n) return {n,min:null,q1:null,median:null,q3:null,max:null,mean:null,sd:null}
  function quantile(p) {
    const position=(n-1)*p
    const i=Math.floor(position)
    return sorted[i]+(sorted[Math.ceil(position)]-sorted[i])*(position-i)
  }
  const mean=sorted.reduce((s,n)=>s+n,0)/n
  const variance=sorted.reduce((s,n)=>s+(n-mean)**2,0)/n
  return {n,min:sorted[0],q1:quantile(.25),median:quantile(.5),q3:quantile(.75),
    max:sorted.at(-1),mean,sd:Math.sqrt(variance)}
}

export function combination(ids) {
  if(!ids.length || !ids.every(Number.isSafeInteger) || new Set(ids).size!==ids.length)
    throw Error('후보 조합을 확인하세요.')
  return ids.slice().sort((a,b)=>a-b).join(' / ')
}

export function frequency(labels) {
  if(!labels.length) throw Error('실험 결과가 없습니다.')
  const counts=new Map()
  for(const key of labels) counts.set(key,(counts.get(key)??0)+1)
  const peak=Math.max(...counts.values())
  const modes=[...counts.keys()].filter(k=>counts.get(k)===peak).sort()
  return {unique:counts.size,peak,modes}
}

export function meanWalking(flows,gain) {
  let assigned=0,seconds=0
  for(const {n,time} of flows) {
    if(!Number.isSafeInteger(n)||n<1||!Number.isFinite(time)||time<0) throw Error('보행 자료 오류')
    assigned+=n
    seconds+=n*time
  }
  if(assigned!==gain) throw Error('추가 배정과 경로 인원이 다릅니다.')
  return assigned?seconds/assigned:null
}
