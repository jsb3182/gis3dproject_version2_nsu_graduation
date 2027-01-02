import {STORAGE} from './endpoints.js'

export const disasterBase=STORAGE+'v7/'
export const risks={fire:'건물 화재',flood:'침수',quake:'지진',slide:'산사태',wildfire:'산불',chemical:'화학사고',crowd:'군중 밀집'}
export const weatherNames={mild:'보통',rain:'강수',dry:'건조·강풍'}
export const levels=['','낮음','보통','높음']
export const notes={
  fire:'건물 수와 층수, 바람을 반영해 인접 격자로 번집니다. 실제 건물 간 연소와 실내 탈출은 계산하지 않습니다.',
  flood:'시작점과 연결된 저지대가 먼저 잠기는 가정입니다. 표면고도·수계·강수를 사용하며 수심과 배수망은 모의하지 않습니다.',
  quake:'건물이 많거나 높은 격자와 진원 근처의 도로 단절을 가정합니다. 2분 뒤 여진 조건을 더합니다. 실제 내진 성능은 알 수 없습니다.',
  slide:'표면고도 차이로 낮은 방향의 연결 경로를 찾습니다. 평지에서 확산이 멈출 수 있습니다. 지반 안정성 평가는 포함하지 않습니다.',
  wildfire:'산림·수풀과 바람, 오르막을 따라 확산 비용이 달라집니다. 산림이 없는 시작점에서는 제한적으로 번집니다.',
  chemical:'바람이 향하는 쪽에 시간별 통제 구역을 가정합니다. 물질별 농도와 독성은 계산하지 않습니다.',
  crowd:'발생 지점 주변의 출발 인구와 건물 밀도로 혼잡을 가정합니다. 통과 거리만큼 보행 시간이 늘어나며 출발부터 적용합니다.'
}

function check(ok) {
  if(!ok) throw Error('재난 지형·기상 자료의 버전과 범위를 확인하세요.')
}
function shape(row,keys) {
  check(row && Object.keys(row).length===keys.length&&keys.every(k=>Object.hasOwn(row,k)))
}
export function decodeDisaster(data) {
  shape(data,['version','bounds','width','height','dem','water','forest','buildings','heightClass','weather','outdoor'])
  const {version,width,height,bounds,weather,outdoor}=data
  check(version===1&&width===388&&height===413&&Array.isArray(bounds)&&bounds.length===4&&
    bounds.every((v,i)=>Number.isFinite(v)&&Math.abs(v-[126.997164,36.610374,127.431724,36.982074][i])<1e-7))
  shape(outdoor,['source','url','updated','sites'])
  check(outdoor.source==='행정안전부 국민안전24 지진옥외대피장소 · 충청남도 천안시'&&
    outdoor.url==='https://www.safekorea.go.kr/safekorea-kor/em_m/emergency/emergency_eq4.html'&&
    typeof outdoor.updated==='string'&&Number.isFinite(Date.parse(outdoor.updated))&&
    Array.isArray(outdoor.sites)&&outdoor.sites.length===70&&new Set(outdoor.sites.map(s=>s.name)).size===70)
  for(const row of outdoor.sites) {
    shape(row,['name','lon','lat','type','area'])
    check([row.name,row.type].every(s=>typeof s==='string'&&s.length>0&&s.length<=80&&!/[<>]/.test(s)))
    check([row.lon,row.lat,row.area].every(Number.isFinite)&&row.lon>=bounds[0]&&row.lon<=bounds[2]&&
      row.lat>=bounds[1]&&row.lat<=bounds[3]&&row.area>0&&row.area<1e6)
  }
  const output={version,width,height,bounds,weather,outdoor}
  for(const key of ['dem','water','forest','buildings','heightClass']) {
    const len=width*height*(key==='dem'?2:1)
    check(typeof data[key]==='string'&&data[key].length===Math.ceil(len/3)*4)
    const raw=Uint8Array.from(atob(data[key]),b=>b.charCodeAt(0))
    check(raw.length===len)
    if(key==='dem') {
      const view=new DataView(raw.buffer)
      output[key]=Uint16Array.from({length:len/2},(_,i)=>view.getUint16(i*2,true))
      check(output[key].every(v=>v<2000))
    } else {
      output[key]=raw
      check(raw.every(v=>v<=({water:1,forest:1,heightClass:60,buildings:255})[key]))
    }
  }
  shape(weather,Object.keys(weatherNames))
  for(const row of Object.values(weather)) {
    shape(row,['rain','time','wind','direction','humidity'])
    check(/^2024-\d\d-\d\dT\d\d:00$/.test(row.time)&&Number.isFinite(Date.parse(row.time+'+09:00')))
    for(const [k,max] of Object.entries({rain:500,wind:100,direction:360,humidity:100}))
      check(Number.isFinite(row[k])&&row[k]>=0&&row[k]<=max)
  }
  return output
}

export async function loadDisaster() {
  const response=await fetch(disasterBase+'terrain.json',{signal:AbortSignal.timeout(25000),credentials:'omit'})
  if(!response.ok) throw Error('재난 격자 자료를 불러오지 못했습니다.')
  return decodeDisaster(await response.json())
}
