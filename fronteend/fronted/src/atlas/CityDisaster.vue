<script setup>
import {computed,reactive,ref,watch} from 'vue'
import {ChevronDown,MapPin,Play,Layers,LocateFixed} from '@lucide/vue'
import {risks,levels,notes,weatherNames} from './disasterData.js'
import {exampleEvent} from './disasterStudy.js'
import {routeImpact} from './cityResearch.js'
import {uses} from './cityActivity.js'
import {num} from './locations.js'
import {disasterColors} from './map/disasterLayer.js'

const props=defineProps({c:{type:Object,required:true},busy:Boolean})
const emit=defineEmits(['apply','plan','locate','play','zoom'])
const form=ref(null)
const draft=reactive({...exampleEvent,secondary:''})
const r=computed(()=>props.c.result)
const d=computed(()=>r.value.disaster)
const applied=computed(()=>r.value.settings.event)
const incident=computed(()=>d.value && routeImpact(r.value,props.c.plan))
const cross=computed(()=>d.value && r.value.robust)
const policy=ref('reference')
const choices=computed(()=>Object.entries(risks).filter(([key])=>key!==draft.kind&&key!=='crowd'))
const quake=computed(()=>[draft.kind,draft.secondary].includes('quake'))
const rate=v=>(v*100).toFixed(2)+'%'
const coords=p=>p.lat.toFixed(4)+'°, '+p.lon.toFixed(4)+'°'
const point=ref(null)
watch(applied,event=>{
  if(!event) return
  Object.assign(draft,event)
  policy.value=event.outdoor?'outdoor':event.strict?'strict':'reference'
  if(form.value) form.value.open=true
},{immediate:true})
watch(r,()=>{
  if(d.value) point.value?.scrollIntoView({block:'nearest'})
},{flush:'post'})
watch(quake,value=>{if(!value&&policy.value==='outdoor') policy.value='reference'})
function change(kind) {
  draft.kind=kind
  if(kind===draft.secondary) draft.secondary=''
  draft.weather=({slide:'rain',flood:'rain',wildfire:'dry'})[kind]||'mild'
}
function activate(position={}) {
  const event={...draft,...position,strict:policy.value==='strict',outdoor:policy.value==='outdoor'}
  emit('apply',{event,manual:null,robust:false})
}
function detours() {
  props.c.selected=''
  props.c.after=true
  emit('play',true)
}
function example(){
  props.c.selected=''
  Object.assign(draft,exampleEvent)
  policy.value='reference'
  activate()
}
defineExpose({activate})
</script>

<template>
  <details class="disaster" ref="form" :open="!!d">
    <summary><Layers :size="17"/>재난별 대피 실험<span>{{d?.title || '7종 · 복합재난'}}</span><ChevronDown :size="15"/></summary>
    <fieldset :disabled="busy">
      <div class="types" role="group" aria-label="첫 재난">
        <button v-for="(name,id) in risks" :key="id" :aria-pressed="id===draft.kind" @click="change(id)">
          <i :style="{background:disasterColors[id]}"></i>{{name}}
        </button>
      </div>
      <p>{{notes[draft.kind]}}</p>
      <div class="params">
        <label>추가 재난<select v-model="draft.secondary">
          <option value="">단일 재난</option>
          <option v-for="[id,name] in choices" :key="id" :value="id">{{name}}</option>
        </select></label>
        <label>추가 발생 시점<select v-model.number="draft.lag" :disabled="!draft.secondary">
          <option v-for="m in [0,1,2,3,4]" :key="m" :value="m*60">{{m?m+'분 후':'동시 발생'}}</option>
        </select></label>
        <label>가정 강도<select v-model.number="draft.intensity">
          <option v-for="n in 3" :key="n" :value="n">{{n}}단계 · {{levels[n]}}</option>
        </select></label>
        <label>과거 기상<select v-model="draft.weather">
          <option v-for="(label,id) in weatherNames" :key="id" :value="id">{{label}}</option>
        </select></label>
      </div>
      <p v-if="draft.secondary">{{notes[draft.secondary]}}</p>
      <label>기존 시설 가정<select v-model="policy">
        <option value="reference">기존 130곳 · 사용 가능 가정</option>
        <option value="strict">적합성 미확인 130곳 모두 제외</option>
        <option v-if="quake" value="outdoor">지진옥외대피장소 70곳 · 도달성 상한</option>
      </select></label>
      <p v-if="policy==='outdoor'">옥외 장소는 정원이 없어 도달 가능 인원만 계산합니다. 신규 후보는 설정 정원을 유지합니다.</p>
      <p v-else>기존 시설은 주로 지하에 있습니다. 재난별 적합성이나 실제 개방 여부는 확인되지 않았습니다.</p>
      <label class="check"><input type="checkbox" v-model="draft.compare"/>강건 NSGA-II · 같은 배치를 4개 조건에서 비교</label>
      <button class="where" @click="emit('locate')"><MapPin :size="14"/>지도에서 지정<span>{{coords(draft)}}</span></button>
      <div class="buttons">
        <button class="secondary" @click="example">복합재난 예시</button>
        <button class="primary" @click="activate()">재난 계산</button>
      </div>
      <p>예시는 두정동 인근에서 발생한 지진과 1분 뒤 화재를 가정합니다. 지도에서 위치를 찍으면 바로 계산하고 원형 반경과 직접 후보는 해제합니다.</p>
    </fieldset>
    <section v-if="d" ref="point" class="outcome" aria-live="polite">
      <div class="line"><strong>{{d.title}}</strong>
        <button class="quiet" @click="form.scrollIntoView({block:'start'})">조건 보기</button>
        <button class="quiet" :disabled="busy" @click="emit('apply',{event:null})">재난 해제</button>
      </div>
      <button class="where" @click="emit('zoom',applied)"><LocateFixed :size="15"/>발생지 보기<span>{{coords(applied)}}</span></button>
      <p>{{uses[r.settings.activity]}} · {{applied.intensity}}단계 · {{r.settings.minutes}}분
        {{applied.secondary?'· 추가 발생 +'+applied.lag+'초':''}}<br/>
        {{d.weather.time.replace('T',' ')}} KST · 강수 {{d.weather.rain}}mm<br/>
        바람 {{d.weather.direction}}°에서 {{d.weather.wind}}m/s · 습도 {{d.weather.humidity}}%</p>
      <div class="summary">
        <small>{{applied.outdoor?'도달성 상한':'배정 인원'}} · 설치 전 → 후</small>
        <strong>{{num(r.before.served)}} → {{num(c.plan.served)}}명</strong>
        <small>65세 이상 {{num(r.before.older)}} → {{num(c.plan.older)}}명</small>
      </div>
      <dl>
        <dt>영향권 출발 인구</dt><dd>{{num(d.initialExposed)}} → {{num(d.exposed)}}명</dd>
        <dt>통제 도로</dt><dd>{{num(r.initialBlocked)}} → {{num(r.blocked)}}구간</dd>
        <dt v-if="r.bottleneckLinks">혼잡 도로</dt><dd v-if="r.bottleneckLinks">{{num(r.bottleneckLinks)}}구간</dd>
        <dt>기존 경로 상실</dt><dd>{{num(d.isolated)}}명</dd>
        <dt>우회 / 지연</dt><dd>{{num(incident.diverted)}} / {{num(incident.delayed)}}명</dd>
        <dt>기존 시설 연결 / 제외</dt><dd>{{d.linked}} / {{d.excludedIds.length}}곳</dd>
      </dl>
      <p>영향권은 시작과 종료 시점의 통제·혼잡 범위 내 출발 인구입니다. 기존 경로 상실은 평소 시간 안에 갈 수 있던 모든 기존 시설에 닿지 못하게 된 인원입니다. 원래 정원이 차서 배정되지 않은 사람도 포함합니다.</p>
      <p v-if="applied.outdoor" class="warning">지진옥외대피장소 70곳의 정원 제한을 풀었습니다. 결과는 실제 수용 인원을 뜻하지 않습니다.</p>
      <p v-if="applied.strict" class="warning">기존 130곳을 모두 제외한 조건입니다.</p>
      <p v-if="d.overlay.layers.some(l=>l.clipped)" class="warning">영향권이 계산 경계에 닿아 범위 밖은 과소 추정될 수 있습니다.</p>
      <template v-if="cross">
        <div class="line"><strong>배치별 총인원</strong><small>단위 · 명</small></div>
        <div class="pick">
          <button v-for="id in ['nsga','robust']" :key="id" :aria-pressed="c.planId===id" :disabled="busy"
            @click="emit('plan',id)">{{id==='nsga'?'일반 NSGA-II':'강건 NSGA-II'}}</button>
        </div>
        <table>
          <thead><tr><th>조건</th><th>일반안</th><th>강건안</th></tr></thead>
          <tbody><tr v-for="row in cross.rows" :key="row.id" :class="{active:row.id===d.id}">
            <td>{{row.title}}</td><td>{{num(row.nsga.served)}}</td><td>{{num(row.robust.served)}}</td>
          </tr></tbody>
          <tfoot>
            <tr><td>최소 고령층 추가</td><td>{{num(cross.nsga.minOlderGain)}}</td><td>{{num(cross.robust.minOlderGain)}}</td></tr>
            <tr><td>최대 미배정 RMS</td><td>{{rate(cross.nsga.maxWorstRate)}}</td><td>{{rate(cross.robust.maxWorstRate)}}</td></tr>
          </tfoot>
        </table>
        <p>수요와 후보군을 고정해 비교합니다. 강건안은 조건별 추가 배정, 고령층 추가, 남은 시간의 최솟값을 높이고 지역 미배정률의 인구 가중 제곱평균제곱근(RMS) 최댓값을 낮추도록 탐색합니다.</p>
      </template>
      <p v-if="c.current">재생은 {{c.current.name}} 출발 경로로 한정됩니다. 위 표는 시 전체 기준입니다.</p>
      <button class="primary watch" :disabled="busy" @click="emit('play',false)"><Play :size="15"/>재난과 설치 전후 재생</button>
      <button v-if="incident.diverted" class="quiet watch" :disabled="busy" @click="detours">시 전체 우회 경로만 재생</button>
      <p>과거 기상과 가정한 통제 규칙을 사용한 연구용 실험입니다. 실제 예보나 대피 안내로 사용하지 마세요.</p>
      <p><a href="https://open-meteo.com/en/docs/historical-weather-api" target="_blank" rel="noopener">Open-Meteo · ERA5</a>
        (CC BY 4.0, 시간대 선별) · <a href="https://www.safekorea.go.kr/safekorea-kor/em_m/emergency/emergency_eq4.html" target="_blank" rel="noopener">국민안전24 지진옥외대피장소</a></p>
    </section>
  </details>
</template>

<style scoped>
.disaster{border-block:1px solid var(--line);font-size:13px;font-variant-numeric:tabular-nums}
summary,.line,.where,.watch,.check{display:flex;align-items:center;gap:7px}
summary{font-weight:750;font-size:14px;min-height:48px;cursor:pointer}
summary span,.where span{margin-left:auto;font-weight:500;color:var(--muted);font-size:12px}
details[open] summary svg:last-child{transform:rotate(180deg)}
fieldset{min-width:0;margin:0;border:0;padding:0}
.types,.params,.buttons,.pick{display:grid;gap:7px;grid-template-columns:repeat(2,minmax(0,1fr))}
.types{grid-template-columns:repeat(3,minmax(0,1fr))}
.types button,.pick button,.where,select{border:1px solid #cbd6e5;border-radius:7px;background:white;min-height:38px;color:#344762;font-size:13px;padding:4px}
.types button:last-child{grid-column:1/-1}
.types i{display:inline-block;vertical-align:1px;width:8px;height:8px;border-radius:2px;margin-right:5px}
button[aria-pressed=true]{background:#edf4ff;border-color:#265dbe;color:#154795;font-weight:700}
label{display:block;font-weight:600;font-size:12px;margin-top:5px}
select{display:block;width:100%;min-width:0;padding:7px;margin:3px 0 0}
p{color:var(--muted);font-size:12px;margin:7px 0 11px;overflow-wrap:anywhere}
.warning{color:#91421a}
.check{min-height:36px}input{accent-color:var(--blue);margin:0}
.where,.watch{width:100%;margin:8px 0;padding:7px 10px}
.watch{justify-content:center}
.outcome{border-top:1px solid var(--line);padding:10px 0}
.line{justify-content:space-between;font-size:14px}
.line small,.summary small{font-size:12px}
.summary{background:#eaf2ff;color:#154488;padding:12px 14px;border-radius:7px;display:grid;gap:2px}
.summary strong{font-size:21px}
dl{display:grid;grid-template-columns:auto 1fr;row-gap:4px;margin:12px 0}
dd{margin:0;text-align:right;font-weight:650}
table{border-collapse:collapse;font-size:12px;width:100%;margin:7px 0}
td,th{text-align:right;padding:5px 2px;border-bottom:1px solid #e4eaf2}
th:first-child,td:first-child{text-align:left}
.active{color:#13458b;background:#eef5ff;font-weight:650}
tfoot{font-weight:600}
@media(max-width:405px){.types button,.buttons button{font-size:12px;padding:4px}}
</style>
