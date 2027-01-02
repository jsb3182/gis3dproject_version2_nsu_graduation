import {distance} from './locations.js'

const METHODS=['nsga','ga','greedy','random','median','mclp']
const AXES=['gain','older','equity','saved']
const POOL=120, POPULATION=24, GENERATIONS=20
const ascending=(a,b)=>a-b

function randomSource(seed) {
  let state=seed>>>0
  return n=>{
    state=(Math.imul(1664525,state)+1013904223)>>>0
    return Math.floor(state/4294967296*n)
  }
}

function shuffle(items,draw) {
  const a=items.slice()
  for(let i=a.length-1;i>0;i--) {
    const j=draw(i+1)
    ;[a[i],a[j]]=[a[j],a[i]]
  }
  return a
}

// 각 기법은 자기 평가 결과만 재사용한다. 경로 등 부가 자료는 조합마다 저장하지 않는다.
function evaluator(evaluate,priority,withAI=false,robust=false) {
  const cache=new Map()
  function score(sites) {
    const ids=sites.slice().sort(ascending), key=ids.join(',')
    if(!cache.has(key)) {
      const {gain,older,equity,saved,median,coverage,vulnerable,improvement}=evaluate(ids)
      if(withAI && (!Number.isFinite(vulnerable)||vulnerable<0||vulnerable>gain+1e-6))
        throw Error('취약도 가중 배정값을 확인하세요.')
      const extra=robust ? [improvement] : [median,coverage]
      if(![gain,older,equity,saved,...extra].every(Number.isFinite))
        throw Error('도시 배치 평가값을 확인하세요.')
      // 강건안에서만 최악 미배정률 RMS의 감소폭에 총인구를 곱해 인원과 척도를 맞춘다.
      const weighted=(100-priority)*(gain+(robust ? improvement : 0))+priority*older
      // 추가 배정 1인에 출발 구역의 미도달률만큼 부가 가치를 둔다. 기존 6개 방법은 그대로 둔다.
      cache.set(key,{ids,key,gain,older,equity,saved,median,coverage,
        weighted:withAI ? weighted+100*vulnerable : weighted,
        ...(withAI ? {vulnerable} : {})})
    }
    return cache.get(key)
  }
  return {score,cache}
}

function preferred(a,b) {
  return b.weighted-a.weighted || b.gain-a.gain || b.older-a.older ||
    b.equity-a.equity || b.saved-a.saved || (a.key<b.key?-1:a.key>b.key?1:0)
}
const criterion=key=>(a,b)=>(key==='median'?a.median-b.median:b[key]-a[key]) || preferred(a,b)

// 전처리는 한 번만 수행한다. 먼 곳까지 분산한 표본과 각 단독 성과 상위 후보를 섞는다.
function shortlist(all,points,count,score) {
  if(all.length<=POOL) return all
  const singles=all.map(id=>score([id]))
  const orders=['weighted',...AXES,'median','coverage'].map(k=>singles.slice().sort(criterion(k)))
  const chosen=new Set()
  const nearest=new Float64Array(all.length).fill(Infinity)
  let id=orders[0][0].ids[0]
  while(chosen.size<count) {
    chosen.add(id)
    const last=points.get(id)
    let far=0
    for(let i=0;i<all.length;i++) {
      nearest[i]=Math.min(nearest[i],distance(last,points.get(all[i])))
      if(nearest[i]>nearest[far]) far=i
    }
    if(nearest[far]<300) break
    id=all[far]
  }
  for(let i=0;chosen.size<POOL;i++) for(const rows of orders) {
    chosen.add(rows[i].ids[0])
    if(chosen.size===POOL) break
  }
  return [...chosen].sort(ascending)
}

function spacing(pool,points) {
  const block=new Map(pool.map(id=>[id,new Set([id])]))
  for(const a of pool) for(const b of pool) {
    if(b>=a) break
    if(distance(points.get(a),points.get(b))<300) {
      block.get(a).add(b)
      block.get(b).add(a)
    }
  }
  const fits=(sites,id)=>sites.every(x=>!block.get(x).has(id))
  function repair(order,count) {
    const result=[]
    for(const id of order) {
      if(result.length===count) break
      if(fits(result,id)) result.push(id)
    }
    return result
  }
  // 중앙 후보 하나가 양쪽 후보를 모두 막을 때도 같은 수의 시설을 비교한다.
  // 서로 함께 고를 수 없는 묶음 수가 남은 선택 수의 상한이다.
  function feasible(order,count) {
    let best=repair(order,count), budget=2000
    function visit(chosen,rest) {
      if(chosen.length>best.length) best=chosen
      if(best.length===count || chosen.length+rest.length<=best.length || --budget<0) return
      const groups=[]
      for(const id of rest) {
        const group=groups.find(g=>g.every(x=>block.get(x).has(id)))
        if(group) group.push(id)
        else groups.push([id])
      }
      while(groups.length && chosen.length+groups.length>best.length && best.length<count && budget>0) {
        const group=groups.pop(), others=groups.flat()
        for(const id of group) {
          visit([...chosen,id],others.filter(x=>!block.get(id).has(x)))
          if(best.length===count || budget<=0) break
        }
      }
    }
    visit([],order)
    return best
  }
  return {fits,repair,feasible}
}

function greedy({pool,count,fits,feasible,score},compare) {
  const chosen=[]
  let rest=pool
  while(chosen.length<count) {
    const order=rest.map(id=>({id,value:score([...chosen,id])})).sort((a,b)=>compare(a.value,b.value))
    for(const {id} of order) {
      const next=rest.filter(x=>fits([id],x)), needed=count-chosen.length-1
      if(needed && feasible(next,needed).length!==needed) continue
      chosen.push(id)
      rest=next
      break
    }
    if(chosen.length+rest.length<count || rest.length===order.length) break
  }
  return chosen
}

// NSGA-II 비지배 정렬과 목표별 정규화 혼잡 거리. 순위와 거리 동률에만 가중치를 쓴다.
function pareto(rows,axes) {
  const nodes=rows.map(value=>({value,beats:[],loss:0,gap:0}))
  for(const a of nodes) for(const b of nodes) {
    if(a===b || !axes.every(k=>a.value[k]>=b.value[k]) || !axes.some(k=>a.value[k]>b.value[k])) continue
    a.beats.push(b)
    b.loss++
  }
  const ranked=[]
  let front=nodes.filter(a=>!a.loss)
  while(front.length) {
    for(const k of axes) {
      front.sort((a,b)=>a.value[k]-b.value[k])
      const last=front.length-1, width=front[last].value[k]-front[0].value[k]
      if(!width) continue
      front[0].gap=front[last].gap=Infinity
      for(let i=1;i<last;i++) front[i].gap+=(front[i+1].value[k]-front[i-1].value[k])/width
    }
    front.sort((a,b)=>b.gap-a.gap || preferred(a.value,b.value))
    const next=[]
    for(const a of front) {
      ranked.push(a.value)
      for(const b of a.beats) if(!--b.loss) next.push(b)
    }
    front=next
  }
  return ranked
}

function genetic({pool,count,score,cache,repair,draw,witness,axes=AXES},multi) {
  const single=pool.map(id=>score([id]))
  if(count===1) return single.sort(preferred)[0].ids
  const select=rows=>(multi?pareto(rows,axes):rows.sort(preferred)).slice(0,POPULATION)
  const initial=new Map()
  const add=(batch,order)=>{
    const ids=repair(order,count)
    if(ids.length!==count) return
    const row=score(ids)
    batch.set(row.key,row)
  }
  add(initial,witness)
  for(const k of ['weighted',...axes]) add(initial,single.slice().sort(criterion(k)).map(r=>r.ids[0]))
  for(let i=0;i<POPULATION*3 && initial.size<POPULATION;i++) add(initial,shuffle(pool,draw))
  let parents=select([...initial.values()])
  const tournament=()=>parents[Math.min(draw(parents.length),draw(parents.length))].ids
  for(let gen=0;gen<GENERATIONS;gen++) {
    const batch=new Map(parents.map(r=>[r.key,r]))
    for(let i=0;i<POPULATION;i++) {
      const order=shuffle([...new Set([...tournament(),...tournament()])],draw)
      if(draw(10)<4) order.unshift(pool[draw(pool.length)])
      const before=batch.size
      add(batch,order)
      if(batch.size===before) add(batch,shuffle(pool,draw))
    }
    parents=select([...batch.values()])
  }
  // 가중합과 배치 목표로 동률을 깨므로, 방문한 완전한 조합에서 지배된 안은 선택되지 않는다.
  return [...cache.values()].filter(r=>r.ids.length===count).sort(preferred)[0].ids
}

// 방문한 완전한 조합만 비교한다. 선호 순서에서 지배하는 해는 항상 먼저 오며
// 네 목표가 모두 같으면 기존 선택과 동일하게 조합 키가 앞선 하나만 남긴다.
function frontier(cache,count) {
  const rows=[...cache.values()].filter(r=>r.ids.length===count).sort(preferred)
  const front=[]
  for(const row of rows) {
    if(!front.some(x=>AXES.every(k=>x[k]>=row[k]))) front.push(row)
  }
  if(!front.length) return {total:0,options:[]}

  // 기본안과 각 목표 최댓값을 보존한다. 동점과 남은 자리는 정규화한 목표 공간에서
  // 이미 선택한 안과의 최소 거리가 가장 큰 조합으로 채운다.
  const axes=AXES.map(key=>{
    const values=front.map(r=>r[key]), max=Math.max(...values)
    return {key,max,width:max-Math.min(...values)}
  }).filter(axis=>axis.width>0)
  const chosen=[front[0]]
  function addFarthest(candidates) {
    let best, gap=-1
    for(const row of candidates) {
      if(chosen.includes(row)) continue
      const d=Math.min(...chosen.map(other=>axes.reduce((s,{key,width})=>
        s+((row[key]-other[key])/width)**2,0)))
      if(d>gap) { gap=d; best=row }
    }
    chosen.push(best)
  }
  for(const {key,max} of axes) {
    if(!chosen.some(r=>r[key]===max)) addFarthest(front.filter(r=>r[key]===max))
  }
  while(chosen.length<Math.min(6,front.length)) addFarthest(front)
  const options=chosen.map(({key,ids,gain,older,equity,saved})=>({key,ids:ids.slice(),gain,older,equity,saved}))
  return {total:front.length,options}
}

/** 점 좌표는 WGS84. 평가 함수는 정렬한 후보 ID 목록을 받고 여섯 지표를 반환한다. */
export function optimizeCity({candidates,count,evaluate,seed=42,priority=0,withAI=false,robust=null}) {
  const start=performance.now()
  if(!Number.isInteger(count) || count<1 || count>10 || !Number.isFinite(priority) ||
      priority<0 || priority>100 || !Number.isSafeInteger(seed) || typeof evaluate!=='function')
    throw Error('시설 수, 고령층 가중치 또는 시드를 확인하세요.')
  const points=new Map()
  for(const p of candidates) {
    if(!Number.isSafeInteger(p.id) || points.has(p.id) || !Number.isFinite(p.lon) ||
       !Number.isFinite(p.lat) || Math.abs(p.lon)>180 || Math.abs(p.lat)>90)
      throw Error('중복 후보 번호 또는 좌표 오류')
    points.set(p.id,p)
  }
  const prep=evaluator(evaluate,priority)
  const pool=shortlist([...points.keys()].sort(ascending),points,count,prep.score)
  const spacingRules=spacing(pool,points)
  const witness=spacingRules.feasible(pool,count)
  const prepMs=performance.now()-start
  // 모든 방법에 같은 후보 수·이격 규칙·정원을 적용해 입지 선정 효과만 비교한다.
  const methods=[...METHODS]
  if(withAI) methods.push('ai')
  if(robust) methods.push('robust')
  let baseline
  return methods.map(id=>{
    const begin=performance.now()
    const scoring=id==='robust' ? evaluator(robust,priority,false,true) : evaluator(evaluate,priority,id==='ai')
    const context={pool,...spacingRules,...scoring,draw:randomSource(seed),
      axes:id==='ai' ? [...AXES,'vulnerable'] : AXES,
      // 같은 후보 풀의 기본 배치를 강건 탐색의 초기 집단에도 넣고 모든 조건에서 재평가한다.
      count:witness.length,witness:id==='robust' ? baseline : witness}
    let ids=[]
    if(witness.length) {
      if(id==='ga' || id==='nsga' || id==='ai' || id==='robust') ids=genetic(context,id!=='ga')
      else if(id==='random') ids=context.feasible(shuffle(pool,context.draw),witness.length)
      else ids=greedy(context,id==='median'?criterion('median'):id==='mclp'?criterion('coverage'):preferred)
      if(ids.length!==witness.length) ids=witness
      ids=context.score(ids).ids
    }
    const plan={id,ids,ms:performance.now()-begin,tests:context.cache.size,pool:pool.length,
      prepMs,prepTests:prep.cache.size}
    if(id==='nsga') {
      baseline=ids
      plan.frontier=frontier(context.cache,ids.length)
    }
    return plan
  })
}
