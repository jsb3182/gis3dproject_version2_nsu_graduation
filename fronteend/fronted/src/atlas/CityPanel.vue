<script setup>
import {computed,reactive,ref,watch} from 'vue'
import {ArrowLeft,ChevronDown,MapPinPlus,Play,RotateCcw,Settings2} from '@lucide/vue'
import CityResults from './CityResults.vue'
import CityActivity from './CityActivity.vue'
import CityForecast from './CityForecast.vue'
import CityEvidence from './CityEvidence.vue'
import CityScenario from './CityScenario.vue'
import CityDisaster from './CityDisaster.vue'
import {aiLabels} from './cityResearch.js'
import {num} from './locations.js'

const props=defineProps({c:{type:Object,required:true}})
const emit=defineEmits(['back','play','pick','zoom','choose'])
const params=reactive({})
const form=ref(null)
const panel=ref(null)
const scenario=ref(null)
const disaster=ref(null)
const busy=computed(()=>props.c.status==='loading')
const localArea=computed(()=>props.c.plan?.areas.find(row=>row.code===props.c.selected))
const chosen=computed(()=>props.c.result?.sites.find(s=>s.id===params.closedId))
const metricNames={all:'전체 미배정',capacity:'정원 부족',time:'시간 초과',network:'보행망 미연결',slow:'경사·보행 지연',hazard:'재난 차단'}
const zoomText=p=>p.lat.toFixed(4)+', '+p.lon.toFixed(4)
watch(()=>props.c.result,r=>{
  if(!r) return
  Object.assign(params,{closedId:''},r.settings)
  if(form.value) form.value.open=false
  if(panel.value) panel.value.scrollTop=0
},{immediate:true})
function apply(zone={}){
  const next={...params,closed:chosen.value?.name||'',...zone}
  if(Object.hasOwn(zone,'fire')||zone.robust) next.event=null
  if(!!next.event?.outdoor!==!!props.c.result.settings.event?.outdoor) {
    next.closedId=''
    next.closed=''
  }
  props.c.run(next)
}
function choose(mode,kind='fire'){
  props.c.placingKind=kind
  props.c.choosing=mode
  props.c.stop()
  props.c.after=true
  emit('choose')
}
function locate(point) {
  const field=props.c.choosing
  if(!field) return
  props.c.choosing=''
  if(field==='event') disaster.value.activate({lon:point.lon,lat:point.lat})
  else if(field==='fire') scenario.value.activate(point)
  else apply({manual:point})
}
defineExpose({locate})
function setPlan(id) {
  if(aiLabels[props.c.metric]) props.c.metric='all'
  props.c.planId=id
  props.c.after=true
}
</script>

<template>
  <div ref="panel" class="research city-panel">
    <div class="panel-title">
      <h1>천안시 대피 분석</h1>
      <button class="quiet" @click="emit('back')"><ArrowLeft :size="14"/>리별 건물 분석</button>
    </div>
    <div class="city-note">법정동 31곳 · 법정리 148곳 · 500m 격자</div>
    <div v-if="c.error" role="alert" class="city-error">{{c.error}}
      <button class="quiet" @click="c.load()">기존 조건으로 다시 시도</button>
    </div>
    <div v-if="busy" role="status" class="city-working">보행 경로와 배치 대안을 계산하고 있습니다.</div>
    <template v-if="c.result">
      <p v-if="c.preview" class="route-note">재생 중 · 기존 경로는 청록색, 새 경로는 보라색입니다. 주황색 점은 65세 이상, 점선은 도로 연결 추정 구간입니다.</p>
      <CityDisaster ref="disaster" :c="c" :busy="busy" @apply="apply" @plan="setPlan" @locate="choose('event')"
        @zoom="emit('zoom',$event)" @play="emit('play',$event)"/>
      <template v-if="c.result.activity">
        <CityActivity :c="c" :busy="busy" @apply="apply" @plan="setPlan" @pick="emit('pick',$event)" @play="emit('play',false)"/>
        <CityForecast :forecast="c.result.activity.forecast"/>
      </template>
      <p v-else role="alert">건물·이동량 집계를 불러오지 못해 상주 기준만 표시합니다. <button class="quiet" @click="c.load()">다시 시도</button></p>
      <p v-if="c.result.settings.event?.outdoor">AI 취약지역 분석은 기존 130개 시설로 학습해 옥외대피장소 비교에서는 제외합니다.</p>
      <CityEvidence v-else :c="c" @plan="setPlan" @pick="emit('pick',$event)"/>
      <CityScenario ref="scenario" :c="c" :busy="busy" @apply="apply" @locate="choose('fire',$event)"
        @zoom="emit('zoom',$event)" @play="emit('play',$event)"/>
      <details ref="form" class="parameters">
        <summary><Settings2 :size="17"/>분석 조건
          <span>{{c.result.settings.minutes}}분 · {{c.result.settings.count}}곳 · 각 {{num(c.result.settings.capacity)}}명</span>
          <ChevronDown :size="15"/>
        </summary>
        <fieldset :disabled="busy">
          <div class="settings-grid">
            <label>보행 한도<select v-model.number="params.minutes">
              <option v-for="m in [5,10,15,20]" :key="m" :value="m">{{m}}분</option>
            </select></label>
            <label>추가 대피소<select v-model.number="params.count">
              <option v-for="n in 10" :key="n" :value="n">{{n}}곳</option>
            </select></label>
            <label>시설당 정원(명)<input v-model.number="params.capacity" type="number" min="1" max="100000"/></label>
            <label>신호 대기(초)<input v-model.number="params.delay" type="number" min="0" max="120"/></label>
            <label>난수 시드<input v-model.number="params.seed" type="number" min="0" max="4294967295" step="1"/></label>
            <button class="quiet" type="button" @click="params.seed=42">기본 시드 42</button>
          </div>
          <p>같은 조건과 시드로 후보지를 재현합니다. 시드를 바꾸면 유전 알고리즘과 무작위 배치의 결과가 달라질 수 있습니다.</p>
          <label>고령층 우선 가중치 {{params.priority}}%<input type="range" min="0" max="100" step="5" v-model.number="params.priority"/></label>
          <label>혼잡 시 이동시간 최대 가산 {{params.crowd}}%<input type="range" min="0" max="100" step="5" v-model.number="params.crowd"/></label>
          <p>출발 격자 조각의 추정 인구에 비례해 시간을 늘립니다. 1,000명에서 최대 가산율을 적용합니다.</p>
          <label>후보지 선별<select v-model="params.land">
            <option value="review">보전·농림 등 제외</option><option value="priority">국공유지 인근 우선 검토지만</option>
            <option value="all">전체 교차점 표본</option>
          </select></label>
          <label>이용할 수 없는 시설<select v-model="params.closedId">
            <option value="">폐쇄 없음</option>
            <option v-for="s in c.result.sites" :key="s.id" :value="s.id">{{s.name}}</option>
          </select></label>
          <button class="secondary manual" @click="choose('manual')"><MapPinPlus :size="15"/>후보 직접 지정</button>
          <p>지도에서 선택한 위치의 400m 이내 후보 한 곳을 별도 평가합니다.</p>
          <button v-if="params.manual" class="quiet" @click="params.manual=null">직접 후보 {{zoomText(params.manual)}} 해제</button>
          <div class="actions">
            <button class="secondary" aria-label="기본 조건 복원" @click="c.run()"><RotateCcw :size="16"/></button>
            <button class="primary" @click="apply()">이 조건으로 다시 계산</button>
          </div>
        </fieldset>
      </details>
      <div v-if="c.result.settings.closed" class="incident">폐쇄 가정 · {{c.result.settings.closed}}</div>
      <div class="actions">
        <button class="primary" :disabled="busy" @click="emit('play',false)"><Play :size="16"/>설치 전후 경로 재생</button>
      </div>
      <div v-if="c.current" class="local-summary">
        <b>{{c.current.name}} · 출발지 기준</b>
        <span v-if="localArea?.people!=null">{{num(localArea.before)}} → {{num(localArea.served)}}명</span>
        <span v-else>인구 미집계</span>
      </div>
      <div class="city-views">
        <label>지도 표시<select v-model="c.metric" @change="c.after=true;c.stop()">
          <option v-for="(label,key) of metricNames" :value="key" :key="key">{{label}} 비율</option>
          <optgroup v-if="c.result.activity" label="건물 용도별 대피">
            <option value="population">대피 수요</option>
            <option v-if="c.result.activity.id!=='home'" value="change">상주 대비 증감</option>
            <option value="remaining">미도착</option>
          </optgroup>
          <optgroup v-if="c.result.ai" label="기본 10분 보행권">
            <option v-for="(label,key) of aiLabels" :key="key" :value="key">{{label}}</option>
          </optgroup>
        </select></label>
        <button class="quiet" @click="emit('pick','')">시 전체</button>
      </div>
      <CityResults :result="c.result" :selected-id="c.planId" :code="c.selected" :metric="c.metric"
        @plan="setPlan" @pick="emit('pick',$event)" @metric="c.after=true;c.metric=$event" @zoom="emit('zoom',$event)"/>
      <footer>
        <b>연구용 추정 · {{c.result.registration}}</b>
        <p>주민등록인구를 WorldPop 밀도로 나눈 결과입니다. 학정리는 인구 미집계입니다. 실시간 재난 안내와 시설 개방 여부는 관계기관에서 확인하세요.</p>
        <p>일반 4km/h · 65세 이상 0.85m/s · 보행망 연결 한도 100m · 경사 보정. 온전한 경로와 수용 가능 인원은 현장 여건에 따라 달라집니다.</p>
        <p>행정안전부 · 국토교통부 브이월드·건축HUB · 한국교육시설안전원 · WorldPop 2025 · Copernicus DEM ·
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>
          ({{c.result.osm.slice(0,10)}})</p>
      </footer>
    </template>
  </div>
</template>

<style scoped>
.city-panel{min-width:0;overflow-y:auto;scrollbar-gutter:stable;line-height:1.55}
.city-panel h1{font-size:19px}
.local-summary{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px;font-size:13px;color:#10458e;padding:10px;margin-top:10px;background:#edf4ff;border-radius:8px}
.city-panel .route-note{margin-top:10px;color:#334a66}
.city-note,.city-panel p,footer{font-size:12px;color:var(--muted);margin:4px 0 10px;overflow-wrap:anywhere}
.parameters{border-block:1px solid var(--line);margin:0 0 14px;border-top:0}
.manual{width:100%;display:flex;gap:5px;justify-content:center;align-items:center;min-height:44px;margin-top:10px}
.parameters summary{display:flex;align-items:center;gap:7px;cursor:pointer;font-size:14px;min-height:48px;font-weight:700}
.parameters summary span{margin-left:auto;color:var(--muted);font-size:12px;font-weight:500}
.parameters[open] summary svg:last-child{transform:rotate(180deg)}
fieldset{border:0;padding:0 0 14px;min-width:0;margin:0}
.city-panel label{font-size:12px;display:block;font-weight:600;min-width:0;margin-top:10px}
.city-panel select,.city-panel input[type=number]{display:block;margin-top:4px;box-sizing:border-box;width:100%;border:1px solid #c9d4e3;border-radius:7px;color:var(--ink);background:white;padding:6px;min-height:39px;font-size:13px}
.city-panel input[type=range]{width:100%;margin:7px 0;display:block;accent-color:var(--blue)}
.settings-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 8px}
.actions,.city-views,.city-views label{display:flex;gap:8px;align-items:center}
.city-views,.city-views label{white-space:nowrap;justify-content:space-between;margin:5px 0;flex:1;min-width:0}
.city-views select{flex:1;min-width:0;margin:0}
.actions .primary{flex:1}
.actions button,.settings-grid button{display:flex;justify-content:center;align-items:center;gap:5px}
.incident,.city-error,.city-working{margin:10px 0;color:#8c3615;background:#fff3e9;padding:8px 12px;font-size:13px;border-left:3px solid #c15424}
.incident .quiet,.incident p{color:inherit}
.city-working{color:#13409d;background:#edf5ff;border-color:var(--blue)}
footer{margin-top:20px}
@media(max-width:420px){.city-panel h1{font-size:17px}.actions button,.settings-grid button{font-size:13px;padding-inline:6px}}
</style>
