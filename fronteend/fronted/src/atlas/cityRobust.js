// 활동 수요만 바꿔 같은 배치를 비교한다. 망 좌표나 고령층이 달라지면 경로를 공유할 수 없다.
export function validateDemands(data,scenarios) {
  const ids=new Set(['home','edu','retail','work','mixed'])
  const invalid=()=>{throw Error('활동 조건별 출발점·인구 합계와 기본 자료가 일치하지 않습니다.')}
  if(!Array.isArray(scenarios) || scenarios.length!==ids.size) invalid()
  const codes=Object.keys(data.areas)
  const fields=['node','code','lon','lat','access','older']
  const total=data.cells.reduce((n,c)=>n+c.people,0)
  if(!Number.isSafeInteger(total) || total<1) invalid()
  let active=false
  for(const scenario of scenarios) {
    if(!scenario || !ids.delete(scenario.id) || !Array.isArray(scenario.cells) ||
      scenario.cells.length!==data.cells.length || !scenario.areas ||
      Object.keys(scenario.areas).length!==codes.length) invalid()
    const sums=new Map(codes.map(code=>[code,0]))
    let same=true, people=0
    for(const [i,cell] of scenario.cells.entries()) {
      const source=data.cells[i]
      if(!cell || fields.some(k=>cell[k]!==source[k]) || !sums.has(cell.code) ||
        !Number.isSafeInteger(cell.people) || cell.people<cell.older) invalid()
      sums.set(cell.code,sums.get(cell.code)+cell.people)
      people+=cell.people
      if(cell.people!==source.people) same=false
    }
    for(const [code,n] of sums) {
      const row=scenario.areas[code]
      if(!row || row.older!==data.areas[code].older || (row.people??0)!==n ||
        (row.people==null)!==(data.areas[code].people==null)) invalid()
    }
    if(people!==total) invalid()
    if(same) active=true
  }
  if(!active) invalid()
}

// 구역 미배정률의 인구가중 제곱평균제곱근. 한 명도 배정되지 않은 작은 리가
// 여러 곳일 때 최댓값이 항상 100%로 묶이는 문제를 피한다. 미연결 인원도 포함한다.
function metrics(scenario,allocation,people) {
  const {before,areas}=scenario
  const {gain,senior,saved,gains}=allocation
  let squared=0
  for(const code in areas) {
    const n=areas[code].people
    if(!n) continue
    const unserved=n-(before.areas[code]??0)-(gains[code]??0)
    squared+=unserved*unserved/n
  }
  return {gain,served:before.served+gain,older:before.older+senior,olderGain:senior,
    saved,worstRate:Math.sqrt(squared/people)}
}

function summary(rows) {
  const min=key=>Math.min(...rows.map(r=>r[key]))
  return {minGain:min('gain'),minServed:min('served'),minOlderGain:min('olderGain'),
    minSaved:min('saved'),maxWorstRate:Math.max(...rows.map(r=>r.worstRate))}
}

export function robustEvaluation(scenarios,additional,people) {
  const cross=ids=>scenarios.map(s=>metrics(s,additional(ids,s),people))
  const initial=summary(cross([])).maxWorstRate
  function evaluate(ids) {
    // 각 목표의 최악 조건은 다를 수 있다. 시나리오별 최적 후보를 섞지 않는다.
    const r=summary(cross(ids))
    const equity=initial-r.maxWorstRate
    return {gain:r.minGain,older:r.minOlderGain,saved:r.minSaved,equity,improvement:equity*people}
  }
  function compare(plans) {
    const performance=id=>cross(plans.find(p=>p.id===id).ids)
    const nsga=performance('nsga'), robust=performance('robust')
    const rows=scenarios.map(({id,before},i)=>({id,before:before.served,nsga:nsga[i],robust:robust[i]}))
    return {rows,nsga:summary(nsga),robust:summary(robust)}
  }
  return {evaluate,compare}
}
