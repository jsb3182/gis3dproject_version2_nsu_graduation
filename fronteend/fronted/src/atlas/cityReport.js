// 웹 지도의 현재 결과만 읽는다. 원본 위치 파일이나 개인별 이동 내역을 포함하지 않는다.
import {addedWalkSeconds,findPlan,optionLabel,representativePlans} from './cityPlans.js'
import {routeImpact,hazardNames} from './cityResearch.js'
import {hazardRadius} from './cityHazard.js'
import {uses,weights,modelNames} from './cityActivity.js'
import {levels,notes,risks,weatherNames} from './disasterData.js'
const methods=new Map([
  ['ai','NSGA-II AI 연계안'],['robust','강건 NSGA-II'],
  ['nsga','NSGA-II'],['ga','유전 알고리즘'],['greedy','탐욕법'],['random','무작위'],
  ['median','P-Median 근사'],['mclp','MCLP 근사'],['manual','직접 지정']
])
const landRules=new Map([['all','모든 후보'],['review','연구상 제외지 제거'],['priority','우선 검토지만']])
const statuses=new Map([['exclude','제외'],['review','검토'],['priority','우선']])
const causes=[
  ['network','망 미연결','격자 출발점에서 100m 이내에 보행망을 연결할 수 없음'],
  ['time','거리·시간','기본 보행 조건에서도 제한시간 안에 도달할 수 없음'],
  ['capacity','정원 부족','도달 가능한 시설의 정원 소진'],
  ['slow','보행 지연','평지 일반 보행으로 도달하지만 경사·연령·지연을 적용하면 제한시간 초과'],
  ['hazard','재난 차단','재난 조건 적용으로 도달할 수 없게 됨']
]
const available=Number.isFinite
const value=v=>available(v)?v:null
const delta=(v,b)=>available(v)&&available(b)?v-b:null
const rate=(v,b)=>available(v)&&available(b)&&b>0?Number((100*v/b).toFixed(2)):null
const number=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2})
const fmt=(v,unit='')=>available(v)?number.format(v)+unit:'—'
const coord=x=>available(x)?x.toFixed(6):'—'
const point=p=>p?coord(p.lon)+', '+coord(p.lat):'없음'
const method=p=>methods.get(p.id)??(/^pareto-\d+$/.test(p.id)?'NSGA-II '+optionLabel(p):'기타')
const escape=v=>String(v??'—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;')

function selection(result,id) {
  const selected=findPlan(result,id)
  if(!selected) throw Error('내보낼 배치안을 선택하세요.')
  return selected
}

// 코드·명칭·사용자 입력 앞 공백과 제어 문자를 이용한 수식 삽입도 방지한다.
function quote(v) {
  let text=String(v??'').replace(/[\r\n\t]/g,' ')
  if(typeof v==='string' && /^[\s\p{Cf}\p{Cc}]*[=+@-]/u.test(text.normalize('NFKC'))) text="'"+text
  return '"'+text.replaceAll('"','""')+'"'
}

// 정원 부족으로 미배정된 사람도 시간 안에 갈 수 있는 경로는 있다.
// 이 수치는 최종 배정이나 실제 도착 인원과 다르므로 별도 항목으로 내보낸다.
function reachable(plan) {
  const rows=plan.areas?.filter(a=>available(a.people))
  if(!rows?.length||!available(plan.served)||!rows.every(a=>available(a.reasons?.capacity))) return null
  return plan.served+rows.reduce((n,a)=>n+a.reasons.capacity,0)
}
const venue=e=>e.outdoor?'지진 옥외대피장소 정원 제약 해제':e.strict?'기존 시설 전부 제외':'기존 시설 정원 적용'
const percent=n=>available(n)?Number((n*100).toFixed(4)):null
const scoreLabels=[['nsga','기본안'],['robust','강건안']]
const comparisonName=(row,disaster)=>disaster ? row.title??row.id : uses[row.id]??row.id

// 구역 행에 붙는 전역 지표의 범위를 이름에 명시한다. 기존 CSV 열의 위치는 유지한다.
function contextColumns(result,plan) {
  const {disaster:d,robust:r}=result, columns=[]
  if(d?.overlay && d.weather && result.settings?.event) {
    const e=result.settings.event, w=d.weather, layers=d.overlay.layers
    const impact=result.tracks&&result.beforeTrips&&plan.flows ? routeImpact(result,plan) : {}
    columns.push(['주 재난',risks[e.kind]],['추가 재난',risks[e.secondary]],
      ['재난 강도(단계)',e.intensity],['추가 재난 시차(초)',e.secondary?e.lag:null],
      ['기상 가정',weatherNames[e.weather]],['기상 재분석 시각(KST)',w.time],
      ['시간 강수량(mm)',w.rain],['풍속(m/s)',w.wind],['풍향(도)',w.direction],['상대습도(%)',w.humidity],
      ['시설 이용 가정',venue(e)],['재난별 계산 가정',layers.map(l=>notes[l.kind]).join(' ')],
      ['분석 경계 도달',layers.some(l=>l.clipped)?'예':'아니요'],
      ['시 전체 기존 시설(곳)',result.sites?.length],['시 전체 보행망 연결 시설(곳)',d.linked],
      ['시 전체 제외 시설(곳)',d.excludedIds?.length],['시 전체 재난 제외 후보(곳)',d.excludedCandidates],
      ['시 전체 최초 차단 도로(구간)',result.initialBlocked],['시 전체 종료 차단 도로(구간)',result.blocked],
      ['시 전체 혼잡 가산 도로(구간)',result.bottleneckLinks],
      ['시 전체 최초 노출 출발 수요(명)',d.initialExposed],['시 전체 종료 노출 출발 수요(명)',d.exposed],
      ['시 전체 설치 전 경로 상실(명)',d.isolated],['시 전체 설치 후 경로 상실(명)',plan.isolated],
      ['시 전체 설치 후 정원 무관 도달 가능(명)',reachable(plan)],
      ['시 전체 선택안 우회(명)',impact.diverted],['시 전체 선택안 지연(명)',impact.delayed])
  }
  if(r) {
    columns.push(['강건 비교 대상',d?'재난':'활동 수요'])
    for(const [id,name] of scoreLabels) {
      const a=r[id]
      if(a) columns.push(['시 전체 '+name+' 최소 배정(명)',a.minServed],['시 전체 '+name+' 최소 추가(명)',a.minGain],
        ['시 전체 '+name+' 최소 고령 추가(명)',a.minOlderGain],['시 전체 '+name+' 최소 잔여시간(인·초)',a.minSaved],
        ['시 전체 '+name+' 최대 미배정 RMS(%)',percent(a.maxWorstRate)])
    }
    for(const row of r.rows) {
      const label='시 전체 '+comparisonName(row,d)+' '
      columns.push([label+'설치 전(명)',row.before])
      for(const [id,name] of scoreLabels) columns.push([label+name+' 배정(명)',row[id].served],
        [label+name+' 고령 배정(명)',row[id].older],[label+name+' 미배정 RMS(%)',percent(row[id].worstRate)])
    }
  }
  return columns
}

export function cityCSV(result,id) {
  const plan=selection(result,id)
  const s=result.settings??{}
  const head=['구','법정동·리','지도 코드','법정동코드','주민등록 기준일',result.activity?'분석 수요(명)':'주민등록 인구','65세 이상',
    '설치 전 배정(명)','설치 후 배정(명)','증가(명)','설치 후 배정률(%)','설치 후 65세 이상 배정(명)','미배정(명)',
    ...causes.map(([,title])=>title+'(명)'),'배치안','제한시간(분)','실제 추가 수','신규 정원(명/곳)',
    '고령 가중치(%)','신호 대기(초)','혼잡 가중치(%)','토지 필터','폐쇄 시설','시나리오 경도','시나리오 위도','초기 반경(m)',
    '지정 경도','지정 위도','보행망 기준일','주거용 주건축물 수','대장·건물 일대일 연결 수','난수 시드','선정 노드 번호',
    '시나리오','분당 확산(m)','확산 시작(초)','혼잡 구간 가산(%)','연결 출발점','미연결 출발점',
    '기본 10분 GNN 도달','기본 10분 로지스틱 도달','기본 10분 보행망 도달','GNN 오판','GNN 누락']
  if(result.activity) head.push('주민등록 인구','상주 대비 증감(명)','활동 가정','재배분 비율(%)','배분 방식','미연결 인구 고정','강건 비교 비율(%)')
  const context=contextColumns(result,plan)
  head.push(...context.map(([key])=>key))
  const values=context.map(([,v])=>typeof v==='number'?value(v):v)
  const rows=(plan.areas??[]).map(a=>{
    const code=String(a.code??'')
    const observed=available(a.people)
    const zone=result.disaster?s.event:s.fire??s.bottleneck
    const ai=result.ai?.areas[code]
    return [a.gu,a.name,code,/^\d{8}$/.test(code)?code+'00':code,result.registration,value(a.people),value(a.older),
      observed?value(a.before):null,observed?value(a.served):null,observed?delta(a.served,a.before):null,
      rate(a.served,a.people),observed?value(a.servedOlder):null,delta(a.people,a.served),
      ...causes.map(([k])=>observed?value(a.reasons?.[k]):null),method(plan),value(s.minutes),plan.pins?.length,
      value(s.capacity),value(s.priority),value(s.delay),value(s.crowd),landRules.get(s.land),s.closed,
      value(zone?.lon),value(zone?.lat),value(zone?.radius),value(s.manual?.lon),value(s.manual?.lat),
      result.osm,value(a.ledger?.housing),value(a.matched),value(s.seed),plan.ids?.join(' / '),
      result.disaster?.title??(s.bottleneck?'혼잡':s.fire?hazardNames[s.fire.kind??'fire']:'없음'),
      s.fire?s.fire.growth??0:null,s.fire?s.fire.delay??0:null,value(s.bottleneck?.penalty),
      ai?.total,ai?.unlinked,...['gnn','logistic','reachable','falsePositive','missed'].map(k=>ai?.total?value(ai[k]):null),
      ...(result.activity?[result.activity.baseline[code],delta(a.people,result.activity.baseline[code]),
        uses[s.activity],s.activity==='home'?0:s.percent,weights[s.weight],s.connected?'예':'아니요',
        result.robust&&!result.disaster?s.percent:null]:[]),...values]
  })
  return '\uFEFF'+[head,...rows].map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n'
}

function table(headers,rows) {
  return `<div class="scroll"><table><thead><tr>${headers.map(h=>`<th scope="col">${escape(h)}</th>`).join('')}</tr></thead>
<tbody>${rows.map(([key,...cells])=>`<tr><th scope="row">${escape(key)}</th>${cells.map(c=>`<td>${escape(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
}

function summary(result,plan) {
  return table(['인원','분석 대상','설치 전','설치 후','증감','설치 후 배정률'],
    [['전체',result.people,result.before?.served,plan.served],['65세 이상',result.older,result.before?.older,plan.older]]
      .map(([label,total,before,after])=>[label,fmt(total),fmt(before),fmt(after),fmt(delta(after,before)),fmt(rate(after,total),'%')]))
}

function conditions(s,disaster) {
  const items=[
    ['제한시간',fmt(s.minutes,'분')],['희망 추가 수',fmt(s.count,'곳')],['신규 정원',fmt(s.capacity,'명/곳')],
    ['고령 가중치',fmt(s.priority,'%')],['신호 대기',fmt(s.delay,'초')],['혼잡 가중치',fmt(s.crowd,'%')],
    ['토지 필터',landRules.get(s.land)],['폐쇄 시설',s.closed||'없음'],['직접 지정',point(s.manual)],
    ['재난 지점',disaster ? disaster.title+' · '+point(s.event) :
      s.fire?hazardNames[s.fire.kind??'fire']+' '+point(s.fire)+' · 반경 '+fmt(s.fire.radius,'m'):'없음'],
    ...(s.fire?[['반경 변화',fmt(s.fire.delay??0,'초 후')+' 분당 '+fmt(s.fire.growth??0,'m')+' · 종료 '+fmt(hazardRadius(s.fire,s.minutes*60),'m')]]:[]),
    ...(s.bottleneck?[['혼잡 구간',point(s.bottleneck)+' · 반경 '+fmt(s.bottleneck.radius,'m')+' · 가산 '+fmt(s.bottleneck.penalty,'%')]]:[]),
    ['난수 시드',value(s.seed)]
  ]
  return '<dl>'+items.map(([k,v])=>`<div><dt>${escape(k)}</dt><dd>${escape(v)}</dd></div>`).join('')+'</dl>'
}

function activityReport(result) {
  const {activity:a,settings:s}=result
  if(!a) return ''
  const f=a.forecast
  const models=f.series.flatMap(row=>row.models.map(m=>[row.gu+' '+row.flow,modelNames[m.id],
    fmt(m.mae),fmt(m.wape,'%'),fmt(m.predicted),m.id===row.selected?'선택':'']))
  const body='<section><h2>건물 용도별 대피 수요 · '+escape(uses[a.id])+'</h2><p>'+
    (a.id==='home'?'상주 기준의 출발점과 인구를 유지했습니다.':'각 구 65세 미만의 '+fmt(s.percent,'%')+
      '를 재배분했습니다. 대상 '+fmt(a.assigned,'명')+' 중 격자별 순증가 합계는 '+fmt(a.net,'명')+'입니다.')+
    ' '+escape(weights[s.weight])+' · '+(s.connected?'미연결 인구 고정':'전체 출발점')+' · 미연결 '+fmt(a.unlinked,'명')+
    '</p><small>복합은 세 용도에 같은 비중을 둡니다. 건물 수를 사용한 가정이며 실제 재실 기록은 없습니다.</small></section>'
  return body+'<section><h2>관외 주간 이동량 예측 · '+escape(f.next)+'</h2><p>'+escape(f.source)+' '+fmt(f.weeks,'주')+
    '를 사용했습니다. '+escape(f.validation.start)+'부터 '+escape(f.validation.end)+'까지 '+fmt(f.validation.weeks,'주')+
    '의 전체 절대오차를 전체 관측량으로 나눈 WAPE로 모델을 선택했습니다. 이동 건수를 격자 인원으로 바꾸지 않았습니다.</p>'+
    table(['구 · 방향','예측 방식','평균 절대오차(건)','WAPE','예측(건)','채택'],models)+'</section>'
}

function disasterReport(result,plan) {
  const d=result.disaster
  if(!d?.overlay || !d.weather || !result.settings?.event) return ''
  const e=result.settings.event, w=d.weather, layers=d.overlay.layers
  const rule=e.outdoor ?
    '행정안전부 국민안전24 지진옥외대피장소의 실제 정원 자료가 없어 기존 옥외 장소에 한해 정원 제약을 해제했습니다. 설치 전 수치는 제한시간 내 보행 도달성의 상한입니다. 신규 후보에는 가정한 정원을 적용했습니다.' :
    e.strict?'재난별 적합성을 확인하지 못한 기존 시설을 모든 비교 조건에서 제외했습니다. 재난이 없는 비교 조건에서도 기존 시설은 배정에 쓰지 않습니다.' :
      '기존 시설의 정원을 적용했습니다. 진입로와 목적지는 제한시간이 끝날 때까지 사용할 수 있어야 하며 실제 개방 여부와 재난별 적합성은 별도 확인이 필요합니다.'
  return '<section><h2>재난 모의실험 · '+escape(d.title)+'</h2>'+
    '<p>강도 '+fmt(e.intensity,'단계')+' · '+escape(levels[e.intensity])+
    (e.secondary?' · 추가 재난은 '+fmt(e.lag,'초 후 시작'):'')+' · 발생 지점 '+escape(point(e))+' (WGS84)</p>'+
    table(['재난 유형','시작(초)','영향 격자(칸)','분석 경계 도달'],
      layers.map(l=>[risks[l.kind],fmt(l.start),fmt(l.count),l.clipped?'예':'아니요']))+
    '<p>'+layers.map(l=>escape(notes[l.kind])).join(' ')+'</p>'+
    '<small>약 100m 격자를 사용했습니다. 서로 겹치는 재난의 영향 칸은 중복될 수 있습니다.'+
      (layers.some(l=>l.clipped)?' 영향 범위가 분석 경계에 닿아 경계 밖의 영향이 누락될 수 있습니다.':'')+'</small>'+
    '<p>기상 가정 · '+escape(weatherNames[e.weather])+' · '+escape(w.time)+' KST · 시간 강수량 '+fmt(w.rain,'mm')+
      ' · 풍속 '+fmt(w.wind,'m/s')+' · 풍향 '+fmt(w.direction,'°')+' · 상대습도 '+fmt(w.humidity,'%')+'</p>'+
    '<small>Open-Meteo 제공 ERA5 재분석에서 천안시청 인근 한 시각을 골랐습니다. 실시간 예보나 관측 피해량으로 해석할 수 없습니다.</small>'+
    '<h2>위험권 노출과 보행 경로</h2>'+
    table(['시 전체','시작 시점','제한시간 종료 시점'],[
      ['위험권에 포함된 출발 수요',fmt(d.initialExposed,'명'),fmt(d.exposed,'명')],
      ['차단 도로',fmt(result.initialBlocked,'구간'),fmt(result.blocked,'구간')]])+
    '<p>혼잡 가산 도로 '+fmt(result.bottleneckLinks,'구간')+' · '+escape(venue(e))+' · 기존 시설 '+fmt(result.sites?.length,'곳')+
      ' 중 보행망 연결 '+fmt(d.linked,'곳')+' · 재난·적합성·폐쇄 조건으로 제외된 기존 시설 '+fmt(d.excludedIds?.length,'곳')+
      ' · 비교 조건에서 제외된 신규 후보 '+fmt(d.excludedCandidates,'곳')+'</p>'+
    '<p>'+rule+'</p>'+
    '<p>제한시간 내 경로를 잃은 수요는 설치 전 '+fmt(d.isolated,'명')+', 선택안 설치 후 '+fmt(plan.isolated,'명')+
      '입니다. 설치 후 정원을 고려하지 않고 경로만으로 도달할 수 있는 인원은 '+fmt(reachable(plan),'명')+'입니다.</p>'+
    '<small>노출은 출발점 위치에 해당하는 수요이며 이동 중 실제 피해를 뜻하지 않습니다. 경로 상실은 재난·혼잡·시설 제외 조건을 해제하면 시간 안에 도달하는 수요입니다. 정원 경쟁으로 원래 배정되지 못한 사람도 포함하므로 배정 감소 인원과 다를 수 있습니다.</small></section>'
}

function robustReport(result) {
  const {settings:s,disaster:d,robust:r}=result
  if(!r) return ''
  const subject=d?'재난':'활동 수요'
  const comparison=d?
    '출발 수요를 유지하고 재난 조건을 바꿨습니다. 모든 조건에 공통으로 적합한 신규 후보만 사용합니다.'+
      (s.event?.secondary?' 추가 재난을 단독으로 비교할 때도 같은 시작 시차를 적용했습니다.':'') :
    '상주 외 네 조건에 '+fmt(s.percent,'%')+'를 적용했습니다. 활성 수요에 따라 후보군이 달라질 수 있습니다.'
  return '<section><h2>강건 NSGA-II와 기본안의 교차 평가 · '+subject+'</h2>'+
    '<p>두 안의 후보 조합을 각각 고정했습니다. '+comparison+' 고령은 설치 후 65세 이상 배정 인원입니다.</p>'+
    table([subject,'설치 전','기본안','강건안','기본 고령','강건 고령','기본 RMS','강건 RMS'],
      r.rows.map(row=>[comparisonName(row,d),fmt(row.before),fmt(row.nsga.served),fmt(row.robust.served),
        fmt(row.nsga.older),fmt(row.robust.older),fmt(row.nsga.worstRate*100,'%'),fmt(row.robust.worstRate*100,'%')]))+
    '<small>인원 단위는 명입니다. RMS는 동·리별 미배정률을 인구로 가중한 제곱평균제곱근이며 낮을수록 좋습니다.</small>'+
    (r.nsga&&r.robust?table(['배치안','최소 배정','최소 추가','최소 고령 추가','최소 잔여시간 합(인·분)','최대 RMS'],
      scoreLabels.map(([key,label])=>{
        const a=r[key]
        return [label,fmt(a.minServed),fmt(a.minGain),fmt(a.minOlderGain),fmt(a.minSaved/60),fmt(a.maxWorstRate*100,'%')]
      }))+'<small>항목별 최악 조건은 서로 다를 수 있습니다. 잔여시간 합은 추가 배정자마다 제한시간에서 보행시간을 뺀 값을 합산했습니다.</small>':'')+
    '</section>'
}

function scenarios(result,plan) {
  const ai=result.ai, s=result.settings??{}
  let body=''
  if(ai) {
    const scores=result.plans.filter(p=>p.id==='ai'||p.id==='nsga').map(p=>[method(p),fmt(p.gain),fmt(p.older),fmt(p.vulnerable)])
    body+='<section><h2>기본 10분 보행권과 AI 연계 입지</h2><p>연결 출발점 '+fmt(ai.total,'곳')+
      '에서 일반 속도 4km/h, 신호 15초, 혼잡·재난·정원 제한 없이 기존 시설에 도달하는 곳은 보행망 '+fmt(ai.reachable,'곳')+
      ', GNN '+fmt(ai.gnn,'곳')+', 로지스틱 회귀 '+fmt(ai.logistic,'곳')+'입니다. 미연결 '+fmt(ai.unlinked,'곳')+
      '은 제외했습니다. GNN의 도달 오판 '+fmt(ai.falsePositive,'곳')+', 누락 '+fmt(ai.missed,'곳')+'은 보행망 계산과의 차이입니다.</p>'+
      table(['배치안','추가 배정(명)','65세 이상 전체 배정(명)','취약도 점수'],scores)+
      '<small>추가 배정 인원에 출발 구역의 기본 GNN 미도달률을 곱해 합산한 값입니다. 현장 관측값이 없으며 실제 배정은 선택한 시나리오의 보행망과 정원으로 계산했습니다.</small></section>'
  }
  if((s.fire||s.bottleneck||result.disaster)&&result.tracks&&result.beforeTrips&&plan.flows) {
    const imp=routeImpact(result,plan)
    body+='<section><h2>선택안 설치 후의 모의 우회</h2><p>'+
      (result.disaster?escape(result.disaster.title):
        s.fire?'원형 확산 가정 · 차단 도로 '+fmt(result.initialBlocked)+' → '+fmt(result.blocked,'구간'):'혼잡 적용 '+fmt(result.bottleneckLinks,'구간'))+
      ' · 우회 '+fmt(imp.diverted,'명')+' · 지연 '+fmt(imp.delayed,'명')+
      '</p><small>같은 출발지와 목적지에서 위험·병목 조건을 해제한 경우와 비교했습니다. 두 인원은 중복될 수 있습니다. 실제 재해 확산이나 통행 상태를 예측하지 않습니다.</small></section>'
  }
  return body
}

function comparison(result,plan) {
  return table(['배치안','시설 수','전체 배정','65세 이상','전체 증가','후보 수','평가 수','탐색(ms)'],
    result.plans.map(p=>[(p.id===plan.id?'선택 · ':'')+method(p),fmt(p.pins?.length),fmt(p.served),fmt(p.older),
      fmt(value(p.gain)??delta(p.served,result.before?.served)),fmt(p.pool),fmt(p.tests),fmt(p.ms)]))
}

function frontierTable(result,plan) {
  const rows=representativePlans(result)
  if(!rows.length) return ''
  const labels=['대표안','추가 배정','추가 고령층','개선 구역','평균 보행(초)','잔여시간 합(인·분)']
  const cells=rows.map(p=>[(p.id===plan.id?'선택 · ':'')+method(p),fmt(p.gain),fmt(p.older-result.before.older),
    fmt(p.equity),fmt(addedWalkSeconds(p,result.settings.minutes)),fmt(p.saved/60)])
  return '<section><h2>NSGA-II 대안 비교</h2>'+table(labels,cells)+
    '<small>이번 탐색의 비지배 해 '+fmt(rows[0].frontier.total,'개')+' 중 대표안 '+rows.length+'개입니다. '+
    '개선 구역은 설치 후 배정률이 10%p 이상 오른 곳입니다. 평균 보행시간과 제한시간까지 남은 시간의 합은 추가 배정 인원 기준입니다.</small></section>'
}

function candidates(pins,areas) {
  if(!pins?.length) return '<p>추가한 후보지가 없습니다.</p>'
  const districts=new Map(areas.map(a=>[a.code,a.gu]))
  return table(['후보지','추가 배정','경도','위도','용도지역','인근 국공유지','학교 거리','구분'],
    pins.map(({code,name,lon,lat,land,assigned},i)=>[
      (i+1)+' · '+[districts.get(code),name||'위치 지정'].filter(Boolean).join(' '),
      fmt(assigned,'명'),coord(lon),coord(lat),land?.zone||'미확인',
      land?.public===true?(land.parcel||'지목 미상')+' · '+fmt(land.publicMeters,'m'):'미확인',
      fmt(land?.school,'m'),statuses.get(land?.status)]))
}

function shortfall(rows,missing) {
  const measured=rows.filter(a=>available(a.people))
  const counts=causes.map(([key])=>measured.length && measured.every(a=>available(a.reasons?.[key]))
    ? measured.reduce((sum,a)=>sum+a.reasons[key],0) : null)
  return table(['구분',...causes.map(([,title])=>title)],[
    ['미배정 인원',...counts.map(n=>fmt(n,'명'))],
    ['미배정 중 비중',...counts.map(n=>fmt(rate(n,missing),'%'))]
  ])
}

function districts(rows) {
  const unserved=a=>delta(a.people,a.served)??-1
  return table(['법정동·리','인구','설치 전','설치 후','고령 배정','미배정',...causes.map(([,title])=>title)],
    [...rows].sort((a,b)=>unserved(b)-unserved(a)).map(a=>{
      const title=[a.gu,a.name].filter(Boolean).join(' ')
      return [title,...[a.people,a.before,a.served,a.servedOlder,unserved(a),...causes.map(([k])=>a.reasons?.[k])]
        .map(n=>available(a.people)&&n>=0?fmt(n):'—')]
    }))
}

const css=`
*{box-sizing:border-box}
body{margin:0;color:#182436;background:#f4f7fb;font:15px/1.6 "Malgun Gothic",sans-serif;word-break:keep-all;overflow-wrap:anywhere}
main{margin:auto;max-width:1080px;background:white;padding:clamp(16px,4vw,50px)}
header{display:flex;justify-content:space-between;align-items:center;gap:12px;border-bottom:3px solid #1855d8;padding-bottom:16px;color:#1855d8}
button{font:inherit;background:#1855d8;color:white;border:0;border-radius:6px;padding:8px 16px;cursor:pointer}
h1{font-size:1.8em;letter-spacing:-.05em;margin:24px 0 4px}
h2{font-size:1.15em;margin:24px 0 10px;break-after:avoid}
p{margin:8px 0;color:#495d72} p strong{color:#1855d8}
dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));column-gap:20px;margin:0}
dl div{display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid #dfe5ed;padding:6px 0;break-inside:avoid}
dt{color:#58697f}dd{font-weight:bold;text-align:right;margin:0}
.scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;font-size:.9em}
thead{background:#edf3ff;color:#163e88}tr{border-bottom:1px solid #dfe5ed;break-inside:avoid}
th,td{text-align:right;padding:7px;white-space:nowrap}
tr>:first-child{text-align:left}tbody th{font-weight:normal}
section:first-of-type tbody td:nth-child(4){color:#1855d8;font-weight:bold}
small,footer{color:#52657b;font-size:.85em}footer{margin-top:20px;border-top:2px solid #1855d8}
@page{size:A4 portrait;margin:14mm 12mm}
@media print{
 body,main{padding:0;background:white;font-size:10pt}button{display:none}
 .scroll{overflow:visible}table{font-size:8pt}td,th{padding:3pt 2pt;white-space:normal}
 dl{grid-template-columns:1fr 1fr}thead{display:table-header-group}
 h2{margin:12pt 0 6pt}footer{break-inside:avoid}section:last-of-type{break-before:page}
}`

export function cityReportHTML(result,id) {
  const plan=selection(result,id)
  const s=result.settings??{}, stats=result.counts??{}, areas=plan.areas??[]
  const prep=result.plans.find(p=>available(p.prepTests))
  const unknown=areas.filter(a=>!available(a.people)).map(a=>[a.gu,a.name].join(' '))
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src-attr 'unsafe-hashes' 'sha256-MguIPR6qNR8D3B+eAlK+bIRTZe8t3wkOY4B/56Me9FU='; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>천안시 대피소 배치 분석</title>
<style>${css}</style></head><body><main>
<header><strong>대피지도 · 천안시 연구</strong><button onclick="window.print()">인쇄 / PDF 저장</button></header>
<h1>천안시 대피소 설치 전후 비교</h1>
<p>${escape(method(plan))} · ${fmt(s.minutes,'분')} 내 배정 추정 · 주민등록 기준일 ${escape(result.registration)}</p>
<section><h2>${fmt(plan.pins?.length,'곳')} 추가 시 배정 인원</h2>
${summary(result,plan)}
<p>분석 구역 ${areas.length}곳 중 주민등록인구가 있는 ${areas.length-unknown.length}곳을 집계했습니다.${unknown.length?' 인구 미집계 구역은 '+escape(unknown.join(', '))+'입니다.':''}</p></section>
<section><h2>시뮬레이션 조건</h2>${conditions(s,result.disaster)}</section>
${disasterReport(result,plan)}
<section><h2>배치 방법별 비교</h2>${comparison(result,plan)}
<small>공통 후보 선별은 ${fmt(prep?.prepTests,'회')} 평가에 ${fmt(prep?.prepMs,'ms')}가 걸렸습니다. 표에는 각 방법의 개별 탐색 시간을 표시합니다. 실행 환경에 따라 시간이 달라지며 최적해를 보장하지 않습니다.</small></section>
${robustReport(result)}
${activityReport(result)}
${scenarios(result,plan)}
${frontierTable(result,plan)}
<section><h2>선택한 배치안의 후보지</h2>${candidates(plan.pins,areas)}
<small>좌표는 WGS84 경도·위도입니다. 인근 국공유지는 후보 교차점 반경 100m 이내의 대·학교용지·주차장 중 가장 가까운 국공유 필지까지의 거리입니다. 미확인에는 자료가 없는 곳도 포함됩니다. 학교 거리는 운영 중인 국공립 초·중·고등학교 좌표까지의 직선거리입니다.</small>
<p>주거·상업·계획관리지역 중 인근 국공유지가 확인된 곳을 우선 검토하고, 농림·자연환경보전·보전관리·보전녹지지역을 연구상 제외 대상으로 분류했습니다. 실제 후보점의 소유권, 출입구, 용도지역 경계와 설치 가능 여부는 별도 확인이 필요합니다.</p></section>
<section><h2>법정동·리별 배정과 미배정 원인</h2>
<p>설치 후 미배정 인원은 <strong>${fmt(delta(result.people,plan.served),'명')}</strong>으로 추정됩니다.</p>
${shortfall(areas,delta(result.people,plan.served))}
<p>${causes.map(([,title,note])=>`<strong>${title}</strong> ${note}`).join(' · ')}</p>
<p>미배정 추정 인원이 많은 순서입니다. 단위는 명이며 고령 배정은 설치 후 배정 인원 중 65세 이상입니다. 미집계 항목은 —로 표시합니다.</p>
${districts(areas)}</section>
<footer>
<p><b>연구용 추정 결과입니다.</b> 500m 격자에 법정동·리 인구를 배분했습니다. 실제 재실·유동인구, 실시간 통행 여부와 대피소 잔여 정원을 보장하지 않습니다. 재난 시 관계기관의 현장 안내를 확인하세요.</p>
<p>보행망 ${escape(result.osm)} 기준 · 도로 구간 ${fmt(stats.segments)} · 신호 ${fmt(stats.signals)} · 횡단 ${fmt(stats.crossings)} · 계단 ${fmt(stats.steps)}</p>
<p>행정안전부 주민등록인구 · WorldPop 2025 CC BY 4.0 (doi:10.5258/SOTON/WP00839) · 국토교통부 브이월드 행정구역도·용도지역·토지소유공간정보·GIS건물통합정보 및 건축HUB 표제부 · 전국초중등학교위치표준데이터 2026-03-20 · © OpenStreetMap contributors (ODbL, www.openstreetmap.org/copyright) · Copernicus DEM GLO-30</p>
</footer></main></body></html>`
}

function save(content,type,name) {
  const link=document.createElement('a')
  const url=URL.createObjectURL(new Blob([content],{type:type+';charset=utf-8'}))
  link.href=url
  link.download=name
  try {link.click()} finally {setTimeout(()=>URL.revokeObjectURL(url),30000)}
}

export function downloadCityReport(result,selectedId) {
  save(cityReportHTML(result,selectedId),'text/html','천안시-대피소-설치전후-보고서.html')
}

export function downloadCityCSV(result,selectedId) {
  save(cityCSV(result,selectedId),'text/csv','천안시-법정동리-대피분석.csv')
}
