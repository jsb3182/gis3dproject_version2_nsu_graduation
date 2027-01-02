<script setup>
import {computed,ref} from 'vue'
import {ChevronDown,ChevronRight,Download,FileText} from '@lucide/vue'
import {num,km} from './locations.js'
import {downloadCityReport,downloadCityCSV} from './cityReport.js'
import {findPlan,optionLabel} from './cityPlans.js'
import CityFrontier from './CityFrontier.vue'
import {uses} from './cityActivity.js'

const props=defineProps({
  result:{type:Object,required:true},selectedId:String,code:String,metric:{type:String,default:'all'},
})
const emit=defineEmits(['plan','pick','zoom','metric'])
const methods={nsga:'NSGA-II',robust:'강건안',ai:'AI 연계',ga:'단일 GA',greedy:'탐욕법',random:'무작위',median:'P-Median',mclp:'MCLP',manual:'직접 지정'}
const status={priority:'우선 검토',review:'확인 필요',exclude:'연구상 제외'}
const causes={network:'보행망 미연결',time:'시간 초과',slow:'경사·보행 지연',capacity:'정원 부족',hazard:'재난 차단'}
const selected=computed(()=>findPlan(props.result,props.selectedId) ?? props.result.plans[0])
const title=computed(()=>methods[selected.value.id] ?? 'NSGA-II '+optionLabel(selected.value))
const benchmark=computed(()=>props.result.plans.find(p=>p.id!=='manual'))
const districts=computed(()=>{
  const groups=new Map()
  for(const a of selected.value.areas) {
    if(!groups.has(a.gu)) groups.set(a.gu,[])
    groups.get(a.gu).push(a)
  }
  return [...groups].map(([gu,areas])=>({gu,areas:areas.sort((a,b)=>a.name.localeCompare(b.name,'ko'))}))
})
const area=computed(()=>selected.value.areas.find(a=>a.code===props.code))
const missing=computed(()=>{
  const n=area.value?.people, assigned=area.value?.served
  if(area.value) return n==null || assigned==null ? null : n-assigned
  return props.result.people-selected.value.served
})
const reasons=computed(()=>{
  const rows=area.value?[area.value]:selected.value.areas.filter(a=>a.people!=null)
  return Object.entries(causes).map(([key,label])=>{
    const n=rows.reduce((sum,a)=>sum+(a.reasons?.[key]??0),0)
    return {key,label,n,share:missing.value?100*n/missing.value:0}
  }).sort((a,b)=>b.n-a.n)
})
const delta=n=>n==null?'—':(n>0?'+':'')+num(n)
const millis=n=>!Number.isFinite(n)?'—':n>0 && n<.1?'<0.1':n.toLocaleString('ko-KR',{maximumFractionDigits:1})
const error=ref(false)
async function download(save) {
  error.value=false
  try { await save(props.result,selected.value.id) }
  catch { error.value=true }
}
</script>

<template>
  <div v-if="selected" class="city-results">
    <section aria-label="천안시 배정 추정" aria-live="polite">
      <h2>시 전체 · {{title}} · {{result.settings.minutes}}분 내 배정</h2>
      <div class="total"><strong>{{num(selected.served)}}명</strong><b>{{delta(selected.gain)}}명</b></div>
      <div class="pair"><span>설치 전</span><b>{{num(result.before.served)}}명</b></div>
      <div class="pair"><span>65세 이상 배정</span><b>{{num(result.before.older)}} → {{num(selected.older)}}명</b></div>
      <p>{{uses[result.activity?.id]||'상주 기준'}} · 전체 {{num(result.people)}}명 중 65세 이상 {{num(result.older)}}명</p>
    </section>

    <CityFrontier :result="result" :plan="selected" @plan="emit('plan',$event)"/>

    <section aria-label="배치안 비교">
      <h2>배치안 비교</h2>
      <div class="method head" aria-hidden="true"><span>선택</span><span>전체 배정</span><span>65세 이상</span><span>시간(ms)</span></div>
      <button v-for="p in result.plans" :key="p.id" type="button" class="method"
        :aria-label="methods[p.id]+' 전체 배정 '+num(p.served)+'명, 65세 이상 '+num(p.older)+'명'+(p.id==='manual'?'':', 계산 '+millis(p.ms)+'밀리초')"
        :aria-pressed="p.id===selected.id" @click="emit('plan',p.id)">
        <b>{{methods[p.id]}}</b><span>{{num(p.served)}}</span><span>{{num(p.older)}}</span><span>{{p.id==='manual'?'—':millis(p.ms)}}</span>
      </button>
      <p v-if="result.settings.manual">직접 지정은 선택한 위치에서 400m 이내의 가장 가까운 후보 한 곳만 평가합니다.</p>
      <details v-if="benchmark">
        <summary>탐색 방법과 평가 횟수</summary>
        <p>대상 {{num(result.eligible)}}곳에서 공통 후보 {{num(benchmark.pool)}}곳을 고르며 {{num(benchmark.prepTests)}}회 평가했습니다.
          준비 시간 {{millis(benchmark.prepMs)}}ms와 파레토 대안 추출은 각 방법의 계산 시간에서 제외했습니다. 난수 시드는 {{result.settings.seed}}입니다.</p>
        <div v-for="p in result.plans.filter(p=>p.id!=='manual')" :key="p.id" class="pair">
          <span>{{methods[p.id]}}</span><b>{{num(p.tests)}}회</b>
        </div>
        <p v-if="result.ai">AI 연계안은 NSGA-II의 네 목표에 GNN 취약도 점수를 더합니다. 가용 정원과 거리 검증은 동일합니다.</p>
        <p>NSGA-II는 추가 인원·고령층·지역별 개선·시간 절감을 함께 평가합니다.
          최종 선택과 단일 GA, 탐욕법에는 고령층 가중치 {{result.settings.priority}}%를 적용합니다. 무작위는 한 번 추출합니다.</p>
        <p>P-Median은 미배정 벌점을 포함한 총 이동시간을 줄이고, MCLP는 정원 제한 없이 도달 인원을 늘리는 근사 방식입니다.
          배정 인원은 모든 안에 같은 정원을 적용해 계산합니다.</p>
      </details>
    </section>

    <section aria-label="추가 후보지">
      <div class="pair"><h2>후보지 {{selected.pins.length}}곳</h2><small>각 {{num(result.settings.capacity)}}명 수용 가정</small></div>
      <p v-if="selected.pins.length<result.settings.count && selected.id!=='manual'">
        요청한 {{result.settings.count}}곳 중 현재 조건으로 찾은 {{selected.pins.length}}곳을 비교합니다.
      </p>
      <button v-for="(pin,i) in selected.pins" :key="i" type="button" class="pin" @click="emit('zoom',pin)">
        <span class="letter">{{String.fromCharCode(65+i)}}</span>
        <span class="place">
          <span class="pair"><b>{{pin.name}}</b><b>{{num(pin.assigned)}}명 배정</b></span>
          <small>{{pin.land?.zone||'용도지역 미확인'}} · {{status[pin.land?.status]||'확인 필요'}}</small>
          <small v-if="pin.land?.public===true">국공유지{{pin.land.parcel?'('+pin.land.parcel+')':''}} 경계 {{Number.isFinite(pin.land.publicMeters)?km(pin.land.publicMeters):'100m 이내'}}</small>
          <small v-else>100m 내 국공유지 미확인</small>
          <small>국공립학교 {{Number.isFinite(pin.land?.school)?km(pin.land.school):'거리 미확인'}}</small>
        </span>
        <ChevronRight :size="15" aria-hidden="true"/>
      </button>
      <details v-if="selected.pins.length">
        <summary>입지 검토 기준</summary>
        <p>주거·상업·계획관리지역에서 100m 이내에 국공유지(대·학교용지·주차장) 경계가 확인되면 우선 검토합니다.
          농림·자연환경보전·보전관리·보전녹지지역은 연구상 제외합니다.</p>
        <p>국공립학교 거리는 운영 중인 학교까지의 직선거리입니다. 후보지 자체의 소유권과 설치 가능 여부는 별도로 확인해야 합니다.</p>
      </details>
    </section>

    <section aria-label="구역별 미배정 원인">
      <h2>미배정 원인</h2>
      <label class="select-field">
        <select aria-label="미배정 원인을 볼 법정동·리" :value="code||''" @change="emit('pick',$event.target.value)">
          <option value="">천안시 전체 · {{selected.areas.length}}개 구역</option>
          <optgroup v-for="group in districts" :key="group.gu" :label="group.gu">
            <option v-for="a in group.areas" :key="a.code" :value="a.code">{{group.gu}} {{a.name}}</option>
          </optgroup>
        </select>
        <ChevronDown aria-hidden="true"/>
      </label>
      <p v-if="missing==null">이 구역은 인구 자료가 없어 집계에서 제외했습니다.</p>
      <template v-else>
        <div v-if="area" class="pair"><span>설치 전후 배정</span><b>{{num(area.before)}} → {{num(area.served)}}명</b></div>
        <div v-if="area" class="pair"><span>65세 이상 배정</span><b>{{num(area.servedOlder)}} / {{num(area.older)}}명</b></div>
        <div class="pair"><b>미배정 {{num(missing)}}명</b>
          <button type="button" class="link-btn" :aria-pressed="metric==='all'" @click="emit('metric','all')">전체 원인 보기</button>
        </div>
        <button v-for="r in reasons" :key="r.key" type="button" class="reason" :aria-pressed="metric===r.key"
          @click="emit('metric',metric===r.key?'all':r.key)">
          <span>{{r.label}}</span><span class="track" aria-hidden="true"><i :style="{width:r.share+'%'}"/></span>
          <b>{{num(r.n)}}명</b>
        </button>
        <details>
          <summary>원인별 분류 기준</summary>
          <p>100m 안에 보행로를 연결할 수 없으면 미연결, 도로 차단이나 시설 폐쇄로 도달할 수 없으면 재난 차단으로 집계합니다.</p>
          <p>평지 일반 속도라면 시간 안에 도착할 수 있지만 경사·연령·지연을 반영해 늦어지면 보행 지연으로 구분합니다.
            제한시간 안에 갈 수 있어도 자리가 없으면 정원 부족으로 분류합니다.</p>
        </details>
      </template>
    </section>
    <div class="action-row">
      <button class="secondary" type="button" @click="download(downloadCityReport)"><FileText :size="16" aria-hidden="true"/>분석 보고서</button>
      <button class="secondary" type="button" @click="download(downloadCityCSV)"><Download :size="16" aria-hidden="true"/>구역별 CSV</button>
    </div>
    <p v-if="error" role="alert">파일을 만들 수 없습니다. 분석 결과를 다시 확인해 주세요.</p>
  </div>
</template>

<style scoped>
.city-results{font-size:13px;line-height:1.55;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;container-type:inline-size}
.city-results h2{margin:0 0 10px;font-size:15px}
section{padding-top:17px;margin-top:17px;border-top:1px solid var(--line)}
p,small,.head{color:var(--muted);font-size:12px}
p{margin-top:7px}
.pair,.total{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:2px 8px}
.pair{min-height:25px}
.pair h2{margin:0}
.total{justify-content:flex-start;align-items:baseline;gap:10px;margin-bottom:5px}
.total strong{font-size:26px;line-height:1.3;letter-spacing:-.04em}
.total b,.place b:last-child{color:#006760}
button,summary,.select-field{min-height:44px}
.method,.pin,.reason{display:grid;align-items:center;width:100%;text-align:right;gap:5px;padding:5px 7px;border-bottom:1px solid var(--line)}
.method{grid-template-columns:1.1fr 1fr 1fr .9fr}
.method>*:first-child,.reason span:first-child{text-align:left}
.head{padding-block:7px;background:var(--wash)}
.method[aria-pressed=true],.reason[aria-pressed=true]{color:var(--blue);background:#edf4ff;box-shadow:inset 3px 0 var(--blue);font-weight:700}
summary{cursor:pointer;color:var(--blue);font-size:13px;line-height:24px;padding-block:10px;font-weight:600}
summary:focus-visible{outline:3px solid #638fff;outline-offset:-3px}
details .pair{font-size:12px}
details p:first-of-type{margin:0 0 7px}
.pin{grid-template-columns:auto 1fr auto;text-align:left;gap:8px;padding:11px 2px}
.place small{display:block;font-weight:450}
.letter{display:grid;place-items:center;border-radius:50%;background:#e7efff;color:#1649ac;font-weight:700;width:24px;height:24px}
.select-field{margin-bottom:8px}
.select-field select{min-width:0}
.reason{grid-template-columns:90px 1fr 70px}
.track{height:6px;overflow:hidden;background:#e9eef5;border-radius:3px}
.track i{display:block;height:100%;background:#6383a5}
[aria-pressed=true] .track i{background:var(--blue)}
[role=alert]{color:#a52c26}
@media(hover:hover){.pin:hover,.reason:hover,.method:hover:not(.head),summary:hover{background:#f0f5ff;color:var(--blue)}}
@container(max-width:305px){
  .method,.reason{font-size:12px;padding-inline:6px;gap:3px}
  .pin{gap:5px}
  .secondary{padding:5px;font-size:13px}
}
</style>
