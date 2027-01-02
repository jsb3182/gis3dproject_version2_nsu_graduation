// 지도·재생·보고서에서 선택안과 지표의 기준을 공유한다.
export function findPlan(result,id) {
  return result?.plans?.find(p=>p.id===id) ?? result?.alternatives?.find(p=>p.id===id)
}

export function representativePlans(result) {
  const base=findPlan(result,'nsga')
  return base?.frontier?.total ? [base,...(result.alternatives??[])] : []
}

export function optionLabel(plan) {
  return plan.id==='nsga' ? '기본' : '대안 '+plan.id.split('-')[1]
}

// saved는 추가 배정 인원에게 남은 제한시간의 합(인·초)이다.
export function addedWalkSeconds(plan,minutes) {
  return plan.gain>0 && Number.isFinite(plan.saved) ? Math.max(0,minutes*60-plan.saved/plan.gain) : null
}
