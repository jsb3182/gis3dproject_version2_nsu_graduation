import assert from 'node:assert/strict'
import test from 'node:test'
import {cityCSV,cityReportHTML,downloadCityReport,downloadCityCSV} from '../src/atlas/cityReport.js'
import {computeCity} from '../src/atlas/cityEngine.js'

function sample() {
  const pin={name:'사직동',lon:127.2,lat:36.81,assigned:29,
    land:{zone:'주거지역',public:true,parcel:'학교용지',publicMeters:48,school:0,status:'priority'}}
  const input={code:'44131104',gu:'동남구',name:'사직동',people:120,older:30,served:80,servedOlder:17,before:51,
    reasons:{network:10,time:20,capacity:0,slow:7,hazard:3}}
  const missing={code:'4413325033',gu:'서북구',name:'성환읍 학정리',people:null,older:null,before:0,served:0}
  const plan={id:'nsga',served:80,older:17,gain:29,pool:5,tests:3,ms:1.27,prepTests:10,prepMs:3,
    pins:[pin],areas:[missing,input]}
  return {people:120,older:30,before:{served:51,older:9},registration:'2026-11-30',osm:'2026-12-26',
    plans:[{...plan,id:'greedy',served:60,older:15,gain:9},plan],
    settings:{minutes:15,count:1,capacity:120,priority:65,land:'review',delay:30,crowd:10,closed:'미사용 시설',
      fire:{lat:36.82,lon:127.1,radius:200},manual:null},
    counts:{signals:2,segments:4,crossings:10,steps:1}}
}

test('오프라인 인쇄 보고서에서 선택안의 전후·연령·미배정 원인과 계산 조건을 확인한다',()=>{
  const result=sample()
  const frozen=structuredClone(result)
  const html=cityReportHTML(result,'nsga')
  assert.match(html,/선택 · NSGA-II/)
  assert.match(html,/탐욕법/)
  assert.match(html,/66\.67%/)
  assert.match(html,/56\.67%/)
  assert.match(html,/반경 200m/)
  assert.match(html,/127\.200000/)
  assert.match(html,/정원 부족/)
  assert.match(html,/서북구 성환읍 학정리/)
  assert.match(html,/주거지역/)
  assert.match(html,/학교용지 · 48m/)
  assert.match(html,/29명/)
  assert.match(html,/40명/)
  assert.match(html,/17\.5%/)
  assert.match(html,/@media print/)
  assert.match(html,/window\.print\(\)/)
  assert.doesNotMatch(html,/<script|<link|<img|undefined|NaN|Infinity/)
  assert.deepEqual(result,frozen)
  assert.throws(()=>cityReportHTML(result,'invalid'),/배치안/)
})

test('보고서는 외부 문자열을 HTML로 삽입하지 않고 CSV는 수식 시작과 줄바꿈을 방어한다',()=>{
  const bad=sample()
  bad.settings.closed=' \t=cmd,"test"\n안녕'
  bad.osm='</p><img src=x onerror=alert()>'
  bad.plans[1].pins[0].land.zone='<script>alert(0)</script>'
  bad.plans[1].areas[1].name='\u200B＠SUM(1)'
  const html=cityReportHTML(bad,'nsga')
  assert.doesNotMatch(html,/<script|<img/)
  assert.match(html,/&lt;script&gt;alert\(0\)&lt;\/script&gt;/)
  const csv=cityCSV(bad,'nsga')
  assert.ok(csv.includes('"\u0027  =cmd,""test"" 안녕"'))
  assert.ok(csv.includes('"\u0027\u200B＠SUM(1)"'))
  assert.equal(csv.trimEnd().split('\r\n').length,3)
})

test('활동 수요는 상주 인구와 분리해 내보내고 강건 교차 지표와 주간 예측을 구별한다',()=>{
  const r=sample()
  Object.assign(r.settings,{activity:'work',percent:5,weight:'count',connected:true})
  r.plans[1].id='robust'
  r.activity={id:'work',assigned:6,net:4,unlinked:0,baseline:{44131104:116,4413325033:null},
    forecast:{next:'2026.12.2주차',weeks:205,source:'주간 자료',validation:{weeks:48},
      series:[{gu:'서북구',flow:'유출',selected:'forest',models:[{id:'forest',predicted:295900,wape:3.75,mae:123}]}]}}
  const score={served:80,older:17,worstRate:0.609}
  r.robust={rows:[{id:'work',before:51,nsga:score,robust:score}]}
  const html=cityReportHTML(r,'robust')
  for(const s of ['강건 NSGA-II','60.9%','주간 이동량 예측','랜덤 포레스트','3.75%']) assert.ok(html.includes(s))
  assert.match(html,/교차 평가 · 활동 수요/)
  const [head,missing,row]=cityCSV(r,'robust').trimEnd().split('\r\n')
  assert.match(head,/분석 수요/)
  assert.ok(row.includes('"116","4","공장·업무","5","건물 수 비례"'))
  assert.ok(missing.includes('"","","공장·업무"'))
  assert.equal(head.split('","').length,row.split('","').length)
})

function eventSample() {
  const data=sample()
  data.settings.fire=null
  data.settings.event={kind:'quake',secondary:'fire',weather:'dry',intensity:2,lag:60,lon:127.138,lat:36.831}
  data.settings.activity='home'
  data.settings.percent=5
  data.settings.weight='count'
  data.activity={id:'home',unlinked:10,baseline:{44131104:120,4413325033:null},
    forecast:{next:'2026.12.2주차',weeks:205,source:'주간 자료',validation:{weeks:48},series:[]}}
  data.disaster={id:'compound',title:'지진 → 건물 화재',initialExposed:8,exposed:15,isolated:9,linked:2,
    excludedIds:['test'],excludedCandidates:3,
    weather:{time:'2024-03-22T14:00',rain:0,wind:8.15,direction:194,humidity:32},
    overlay:{layers:[{kind:'quake',start:0,count:5},{kind:'fire',start:60,count:7,clipped:true}]}}
  data.sites=[{},{}]
  data.initialBlocked=4
  data.blocked=16
  data.bottleneckLinks=0
  data.plans[1].isolated=3
  data.plans[1].areas[1].reasons={network:10,time:18,capacity:2,slow:7,hazard:3}
  data.beforeTrips=[{path:0,n:51}]
  data.plans[1].flows=[{path:1,n:29}]
  data.tracks=[{detour:true,extra:3},{}]
  const nsga={served:80,older:17,worstRate:.35},robust={served:79,older:18,worstRate:.33}
  const summary={minServed:80,minGain:29,minOlderGain:8,minSaved:600,maxWorstRate:.35}
  data.robust={rows:[{id:'compound',title:data.disaster.title,before:51,nsga,robust}],
    nsga:summary,robust:{...summary,minServed:79,maxWorstRate:.33}}
  return data
}

test('활동 조건을 유지한 재난 비교에서 기상·시차·노출·경로 상실과 정원 무관 도달 가능성을 구분한다',()=>{
  const data=eventSample()
  const frozen=structuredClone(data)
  const html=cityReportHTML(data,'nsga')
  for(const text of ['지진 → 건물 화재','강도 2단계','60초 후 시작','127.138000, 36.831000',
    '건조·강풍','2024-03-22T14:00 KST','풍속 8.15m/s','습도 32%','시간 강수량 0mm','분석 경계에 닿아',
    '설치 전 9명','설치 후 3명','도달할 수 있는 인원은 82명','우회 51명','교차 평가 · 재난','최대 RMS','33%'])
    assert.ok(html.includes(text),text)
  assert.doesNotMatch(html,/상주 외 네 조건|재난 지점<\/dt><dd>없음|undefined|NaN|Infinity/)
  const [head,missing,values]=cityCSV(data,'nsga').trimEnd().split('\r\n')
    .map(line=>line.trim().slice(1,-1).split('","'))
  assert.equal(head.length,missing.length)
  assert.equal(head.length,values.length)
  const row=Object.fromEntries(head.map((name,i)=>[name,values[i]]))
  for(const [column,value] of Object.entries({'강건 비교 대상':'재난','강건 비교 비율(%)':'','시나리오 경도':'127.138',
    '시나리오 위도':'36.831','추가 재난':'건물 화재','추가 재난 시차(초)':'60','기상 가정':'건조·강풍',
    '풍향(도)':'194','시 전체 최초 차단 도로(구간)':'4','시 전체 종료 차단 도로(구간)':'16',
    '시 전체 최초 노출 출발 수요(명)':'8','시 전체 종료 노출 출발 수요(명)':'15',
    '시 전체 설치 후 정원 무관 도달 가능(명)':'82','시 전체 강건안 최대 미배정 RMS(%)':'33',
    '시 전체 지진 → 건물 화재 기본안 배정(명)':'80','시 전체 선택안 우회(명)':'51'}))
    assert.equal(row[column],value,column)
  assert.deepEqual(data,frozen)
})

test('지진 옥외 정원 해제와 엄격 조건의 해석을 명시하고 외부 시각·시나리오 이름을 이스케이프한다',()=>{
  const data=eventSample()
  Object.assign(data.settings.event,{secondary:'',outdoor:true})
  data.disaster.title='=문자열 <img>'
  data.disaster.weather.time='<script>1</script>'
  data.disaster.overlay.layers.pop()
  data.robust=null
  const html=cityReportHTML(data,'nsga')
  assert.match(html,/지진옥외대피장소/)
  assert.match(html,/보행 도달성의 상한/)
  assert.doesNotMatch(html,/<img|<script|교차 평가|60초 후 시작/)
  assert.ok(cityCSV(data,'nsga').includes('"\u0027=문자열 <img>"'))
  Object.assign(data.settings.event,{strict:true,outdoor:false})
  assert.match(cityReportHTML(data,'nsga'),/기존 시설을 모든 비교 조건에서 제외/)
})

test('정원이 이미 찬 시설의 경로를 잃으면 시간 내 도달 가능 인원만 줄고 배정 인원은 같을 수 있다',()=>{
  const position=x=>({lon:127+x/1e6,lat:36,access:0})
  const graph={nodes:[0,0,1000,0],links:[0,1,10000,10000,0],controls:[],candidates:[],
    sites:[{...position(0),node:0,capacity:5,id:'기존'}],areas:{동:{people:12,older:0}},
    cells:[{...position(0),node:0,code:'동',people:5,older:0},{...position(1000),node:1,code:'동',people:7,older:0}]}
  const field={bounds:[126,35,128,37],unsafe:p=>p.lon>127.0005,segment:()=>false,penalty:()=>0}
  const old=computeCity(graph)
  const now=computeCity(graph,{},null,null,[{id:'fire',title:'건물 화재',field}])
  assert.equal(old.before.served,5)
  assert.equal(now.before.served,5)
  assert.equal(old.plans[0].areas[0].reasons.capacity,7)
  assert.equal(now.plans[0].areas[0].reasons.hazard,7)
  assert.equal(now.disaster.isolated,7)
})

test('CSV는 지도 코드와 대장 코드를 구분하고 결측을 0으로 변환하지 않는다',()=>{
  const csv=cityCSV(sample(),'nsga')
  assert.ok(csv.startsWith('\uFEFF'))
  const [header,missing,data]=csv.trimEnd().split('\r\n')
  for(const row of [missing,data]) assert.equal(row.split('","').length,header.split('","').length)
  assert.match(data,/"44131104","4413110400","2026-11-30","120","30","51","80","29","66.67","17","40","10","20","0","7","3"/)
  assert.match(missing,/"4413325033","4413325033","2026-11-30","","","","","","","",""/)
  const partial={plans:[{id:'manual',served:Infinity,older:NaN,areas:[]}]}
  assert.doesNotMatch(cityReportHTML(partial,'manual'),/NaN|Infinity|undefined/)
  assert.doesNotMatch(cityCSV(partial,'manual'),/NaN|Infinity|undefined/)
})

test('보고서와 CSV 다운로드는 데이터 전송 없이 각각 파일을 만들고 URL을 반납한다',async t=>{
  const files=[], revocations=[],downloads=[]
  t.mock.method(URL,'createObjectURL',blob=>{files.push(blob);return 'blob:'+files.length})
  t.mock.method(URL,'revokeObjectURL',url=>revocations.push(url))
  t.mock.method(globalThis,'setTimeout',callback=>callback())
  const original=globalThis.document
  globalThis.document={createElement:name=>{
    assert.equal(name,'a')
    return {click(){downloads.push(this.download)}}
  }}
  try {
    downloadCityReport(sample(),'nsga')
    downloadCityCSV(sample(),'nsga')
  } finally {
    if(original) globalThis.document=original
    else delete globalThis.document
  }
  assert.deepEqual(files.map(f=>f.type),['text/html;charset=utf-8','text/csv;charset=utf-8'])
  assert.deepEqual(revocations,['blob:1','blob:2'])
  assert.match(downloads[0],/\.html$/)
  assert.match(downloads[1],/\.csv$/)
  assert.match(await files[0].text(),/주거지역/)
})
