import {collectAI,radius} from './cityAIFeatures.js'
import {weights} from './cityAIWeights.js'
export {aiValidation} from './cityAIWeights.js'

function dot(x,w) {
  return x.reduce((sum,v,i)=>sum+v*w[i],0)
}

// 변환 후 이웃별 평균을 낸다. 잎 노드의 이웃 평균은 영벡터다.
function meanMessages(items,bias,transform) {
  const out=bias.map(()=>0)
  for(const item of items) {
    const {z,w,h,u}=transform(item)
    for(let j=0;j<bias.length;j++) {
      let value=bias[j]
      for(let k=0;k<z.length;k++) value+=z[k]*w[k][j]
      if(h) for(let k=0;k<h.length;k++) value+=h[k]*u[k][j]
      out[j]+=Math.tanh(value)/items.length
    }
  }
  return out
}

function predict(group,x,edges) {
  if(!x || x[0]>radius) return {gnn:false,logistic:false}
  // 이 출발점의 권역과 해당 권역의 원본 격자 전체를 학습에서 뺀 계수를 사용한다.
  const p=weights[group]
  if(!p) throw Error('천안시 v5 권역에 맞는 AI 계수가 없습니다.')
  const features=x.map((v,j)=>(v-p.mu[j])/p.std[j])
  features.push(1)
  const messages=meanMessages(edges,p.b2,({z,children})=>({
    z,w:p.w2,u:p.u,h:meanMessages(children,p.b1,child=>({z:child,w:p.w1}))
  }))
  return {
    gnn:dot(features,p.beta)+dot(messages,p.v)>=0,
    logistic:dot(features,p.lr)>=0
  }
}

function empty() {
  return {total:0,unlinked:0,gnn:0,logistic:0,reachable:0,missed:0,falsePositive:0}
}

// 정원·후보·화재 설정에 독립적인 10분 일반 보행 도달성 검증. 집계 단위는 격자 조각이다.
export function analyzeCityAI(data) {
  const areas=Object.fromEntries(Object.keys(data.areas).map(code=>[code,empty()]))
  for(const cell of data.cells) {
    if(cell.node<0) areas[cell.code].unlinked++
  }
  for(const {code,group,x,edges,reached} of collectAI(data)) {
    const {gnn,logistic}=predict(group,x,edges)
    const area=areas[code]
    area.total++
    if(gnn) area.gnn++
    if(logistic) area.logistic++
    if(reached) area.reachable++
    if(reached && !gnn) area.missed++
    if(!reached && gnn) area.falsePositive++
  }
  const totals=empty()
  for(const area of Object.values(areas)) {
    for(const key of Object.keys(totals)) totals[key]+=area[key]
  }
  return {areas,...totals}
}
