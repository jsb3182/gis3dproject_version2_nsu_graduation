<script setup>
import {computed,ref,watch} from 'vue'
import {Flame, Waves, TrafficCone, LocateFixed, Play, ChevronDown} from '@lucide/vue'
import {num} from './locations.js'
import {hazardNames,routeImpact} from './cityResearch.js'
import {hazardRadius} from './cityHazard.js'

const props=defineProps({c:{type:Object,required:true},busy:Boolean})
const emit=defineEmits(['locate','apply','zoom','play'])
const state=ref({}),form=ref(null)
const kinds={fire:Flame,flood:Waves,congestion:TrafficCone}
const current=computed(()=>props.c.hazard)
const impact=computed(()=>current.value && routeImpact(props.c.result,props.c.plan))
const simulation=computed(()=>state.value.kind!=='congestion')
const endRadius=computed(()=>Math.round(hazardRadius(state.value,props.c.end)))
watch(()=>props.c.result,()=>{
  const site=current.value
  state.value={kind:site?.kind??'fire',radius:site?.radius??100,growth:site?.growth??10,delay:site?.delay??60,penalty:site?.penalty??200}
  if(form.value) form.value.open=!!site
},{immediate:true})

function activate(point,options=state.value) {
  const {kind,radius,growth,delay,penalty}=options
  const zone={lon:point.lon,lat:point.lat,radius}
  emit('apply',kind==='congestion' ? {bottleneck:{...zone,penalty},fire:null} :
    {fire:{...zone,kind,growth,delay},bottleneck:null})
}
function example() {
  const kind=state.value.kind
  props.c.selected=''
  // 실제 재난 관측값이 아닌 사용법 시연용 좌표와 가정이다.
  const point=kind==='congestion' ? {lon:127.150605,lat:36.834792} : {lon:127.129358,lat:36.829365}
  activate(point,{kind,radius:50,penalty:200,growth:10,delay:60})
}
defineExpose({activate})
</script>

<template>
  <details ref="form" class="scenario">
    <summary><component :is="kinds[current?.kind || 'fire']" :size="17"/>재난 확산과 우회
      <span>{{current?hazardNames[current.kind]+' 적용 중':'화재 · 침수 · 혼잡'}}</span><ChevronDown :size="15"/>
    </summary>
    <fieldset :disabled="busy">
      <div class="choices" role="group" aria-label="우회 조건">
        <button v-for="(icon,key) of kinds" :key="key" :aria-pressed="state.kind===key" @click="state.kind=key">
          <component :is="icon" :size="16"/>{{hazardNames[key]}}
        </button>
      </div>
      <label>{{simulation?'초기 차단':'혼잡 구간'}} 반경 <b>{{state.radius}}m</b>
        <input type="range" v-model.number="state.radius" min="20" max="1000" step="10"/>
      </label>
      <template v-if="simulation">
        <div class="columns">
          <label>분당 확산 거리(m)<input v-model.number="state.growth" type="number" min="0" max="200" step="1"/></label>
          <label>확산 시작(초)<input v-model.number="state.delay" type="number" min="0" max="1200" step="1"/></label>
        </div>
        <p>시작 전에는 초기 반경을 유지합니다. {{c.end/60}}분 후 반경은 {{num(endRadius)}}m입니다. 0m/분은 고정 차단입니다.</p>
        <p>화재와 침수 모두 원형으로 확산한다고 가정합니다. 실제 불길이나 수위를 예측하지 않습니다.</p>
      </template>
      <template v-else>
        <label>구간 통과시간 가산율 <b>+{{state.penalty}}%</b>
          <input type="range" v-model.number="state.penalty" min="10" max="300" step="10"/>
        </label>
        <p>표시한 구간 안에서만 보행 시간을 늘려 우회로를 다시 찾습니다. 실시간 교통 데이터는 사용하지 않습니다.</p>
      </template>
      <div class="buttons">
        <button class="primary" @click="emit('locate',state.kind)"><LocateFixed :size="15"/>지도에서 지정</button>
        <button class="secondary" @click="example">두정동 예시</button>
      </div>
      <p>두정동 가상 상황입니다. 반경 50m에서 {{simulation?'1분 뒤부터 분당 10m씩 확산합니다.':'통과시간을 200% 늘립니다.'}}</p>
      <div v-if="current" class="buttons">
        <button class="secondary" @click="activate(current)">같은 위치 재계산</button>
        <button class="quiet" @click="emit('apply',{fire:null,bottleneck:null})">조건 해제</button>
      </div>
    </fieldset>
  </details>
  <section v-if="current" class="impact" :class="current.kind" aria-label="우회 분석 결과">
    <button class="locate" @click="emit('zoom',current)"><LocateFixed :size="15"/>{{hazardNames[current.kind]}} 위치 보기</button>
    <template v-if="current.kind==='congestion'">
      <div>혼잡 도로 {{num(c.result.bottleneckLinks)}}구간 · 통과시간 +{{current.penalty}}%</div>
    </template>
    <template v-else>
      <div>반경 {{c.result.settings.fire.radius}} → {{num(Math.round(current.maxRadius))}}m</div>
      <div>차단 도로 {{num(c.result.initialBlocked)}} → {{num(c.result.blocked)}}구간</div>
      <div v-if="current.growth">실선은 현재 반경, 점선은 종료 반경입니다.</div>
    </template>
    <strong>시 전체 우회 {{num(impact.diverted)}}명 · 지연 {{num(impact.delayed)}}명</strong>
    <p>선택한 배치안의 설치 후 기준입니다. 같은 출발지와 목적지에서 조건을 해제했을 때와 경로 또는 시간이 달라진 인원으로 중복될 수 있습니다.</p>
    <button v-if="impact.diverted" class="secondary" :disabled="busy"
      @click="c.selected='';c.after=true;emit('play',true)"><Play :size="14"/>우회 경로만 재생</button>
  </section>
</template>

<style scoped>
.scenario{border-bottom:1px solid var(--line)}
summary,.choices button,.buttons button,.impact button{display:flex;align-items:center;gap:6px;font-weight:700;cursor:pointer;min-height:44px;justify-content:center}
summary{justify-content:flex-start;min-height:48px;font-size:14px}
summary span{margin-left:auto;font-size:12px;color:var(--muted);font-weight:500}
details[open] summary svg:last-child{transform:rotate(180deg)}
fieldset{border:0;min-width:0;margin:0;padding:2px 0 9px}
.choices,.buttons,.columns{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
.buttons,.columns{grid-template-columns:1fr 1fr;gap:8px}
.choices{padding:3px;background:var(--wash);border-radius:10px}
.choices button{font-size:13px;border-radius:7px;color:var(--muted);padding:0}
.choices [aria-pressed=true]{background:white;color:#154cbf;box-shadow:0 1px 4px #17335622}
label{font-size:12px;display:block;font-weight:600;min-width:0;margin-top:10px}
label b{float:right;color:#1249bb}
input{display:block;width:100%;accent-color:var(--blue);box-sizing:border-box;min-height:34px}
input[type=number]{margin-top:4px;border:1px solid #c9d4e3;border-radius:7px;background:white;padding:7px;font-size:14px}
p{font-size:12px;color:var(--muted);margin:7px 0 11px;overflow-wrap:anywhere}
.buttons button,.impact button{font-size:13px;padding-inline:5px}
.impact{margin:10px 0;background:#fff3e9;border-left:3px solid #c15424;padding:0 12px 10px;font-size:13px}
.impact.flood{background:#edf5ff;border-color:#1761c3}
.impact.congestion{background:#fff8df;border-color:#aa731a}
.impact strong{display:block;margin-top:5px}
.impact .locate{padding:0;color:var(--ink)}
.impact p{color:#415268}
.impact .secondary{width:100%}
button:focus-visible,summary:focus-visible{outline:2px solid var(--blue);outline-offset:-2px}
@media(hover:hover){button:hover{filter:brightness(.94)}}
</style>
