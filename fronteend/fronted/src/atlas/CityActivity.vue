<script setup>
import {computed,reactive,watch} from 'vue'
import {Building2,ChevronDown,Play} from '@lucide/vue'
import {uses,weights} from './cityActivity.js'
import {num} from './locations.js'

const props=defineProps({c:{type:Object,required:true},busy:Boolean})
const emit=defineEmits(['apply','plan','play','pick'])
const options=reactive({})
const activity=computed(()=>props.c.result.activity)
const robust=computed(()=>props.c.result.disaster ? null : props.c.result.robust)
const rate=v=>(100*v).toFixed(2)+'%'
const settings=computed(()=>props.c.result.settings)
watch(settings,s=>Object.assign(options,{activity:s.activity,percent:s.percent,weight:s.weight,connected:s.connected}),{immediate:true})
const mapNames={population:'대피 수요',change:'상주 대비 증감',remaining:'미도착'}
const current=computed(()=>props.c.plan.areas.find(a=>a.code===props.c.selected))
const increase=computed(()=>props.c.plan.areas.filter(a=>a.people!=null)
  .map(a=>({code:a.code,name:a.name,delta:a.people-activity.value.baseline[a.code]}))
  .filter(a=>a.delta>0).sort((a,b)=>b.delta-a.delta||a.code.localeCompare(b.code)).slice(0,3))
function show(metric) {
  props.c.stop()
  props.c.after=true
  props.c.metric=props.c.metric===metric?'all':metric
}
const example=computed(()=>props.c.plan.areas.filter(a=>a.served>a.before&&a.before>0)
  .sort((a,b)=>b.served-b.before-(a.served-a.before)||b.served-a.served)[0])
function play() {
  props.c.metric='remaining'
  emit('play')
}
</script>

<template>
  <details class="activity">
    <summary><Building2 :size="17"/>건물 용도별 대피<span>{{uses[activity.id]}}{{activity.id==='home'?'':' '+settings.percent+'%'}}</span><ChevronDown :size="15"/></summary>
    <fieldset :disabled="busy">
      <legend>인구 집중 가정</legend>
      <div class="presets">
        <button v-for="(label,id) in uses" :key="id" :aria-pressed="options.activity===id" @click="options.activity=id">{{label}}</button>
      </div>
      <div class="inputs">
        <label>재배분 비율<select v-model.number="options.percent"><option :value="5">5%</option><option :value="10">10%</option></select></label>
        <label>목적지 가중치<select v-model="options.weight"><option v-for="(label,id) in weights" :key="id" :value="id">{{label}}</option></select></label>
      </div>
      <label class="check"><input v-model="options.connected" type="checkbox"/>보행망 미연결 출발점의 인구 고정</label>
      <p>각 구의 65세 미만 인구 일부를 해당 용도 건물이 있는 격자로 옮겨 봅니다. 복합은 세 용도에 ⅓씩 배분합니다. 상주 기준은 인구를 옮기지 않습니다.</p>
      <button v-if="c.result.disaster" class="primary" @click="emit('apply',{...options,robust:false})">이 수요로 재난 다시 계산</button>
      <button class="primary" @click="emit('apply',{...options,robust:true})">{{c.result.disaster?'재난 해제 후 수요별 비교':'수요 적용 및 강건안 비교'}}</button>
    </fieldset>
    <template v-if="robust">
      <h3>적용 결과 · {{uses[activity.id]}}</h3>
      <p>{{settings.percent}}% 가정 · {{weights[settings.weight]}} · {{settings.connected?'망 연결 출발점만':'전체 출발점'}}<br/>
        재배분 대상 {{num(activity.assigned)}}명 · 격자별 순증가 합계 {{num(activity.net)}}명<br/>보행망 미연결 {{num(activity.unlinked)}}명</p>
    </template>
    <div class="maps">
      <button v-for="(label,key) in mapNames" :key="key" :disabled="busy||(key==='change'&&activity.id==='home')"
        :aria-pressed="c.metric===key" @click="show(key)">{{label}}</button>
    </div>
    <p>색은 가까운 격자 출발점의 인원입니다. 미도착은 이동 중과 미배정을 합산하며, 재생할 때 30초 단위로 갱신합니다. 일시 정지하면 해당 시점의 값을 보여줍니다.</p>
    <div class="quick">
      <button v-if="example" :disabled="busy" @click="c.stop();emit('pick',example.code)">{{example.name}} 설치 효과 보기</button>
      <button v-if="current" :disabled="busy" @click="c.stop();emit('pick','')">천안시 전체</button>
    </div>
    <button class="secondary" :disabled="busy" @click="play"><Play :size="14"/>미도착 히트맵 재생</button>
    <div v-if="current" class="pair">
      <span>{{current.name}} · 상주 → 가정</span>
      <b v-if="current.people!=null">{{num(activity.baseline[current.code])}} → {{num(current.people)}}명</b><b v-else>미집계</b>
    </div>
    <template v-if="increase.length">
      <h3>수요 증가 상위 지역</h3>
      <button v-for="a in increase" :key="a.code" class="pair" @click="c.stop();c.metric='change';emit('pick',a.code)">
        {{a.name}}<b>+{{num(a.delta)}}명</b>
      </button>
    </template>
    <template v-if="robust">
      <h3>NSGA-II · 5가지 수요 비교</h3>
      <p>각 배치의 후보 위치를 고정하고 다섯 조건의 설치 후 배정 인원을 계산했습니다. 활성 수요가 바뀌면 후보군도 달라질 수 있습니다.</p>
      <div class="choice">
        <button v-for="id in ['nsga','robust']" :key="id" :aria-pressed="c.planId===id" :disabled="busy"
          @click="emit('plan',id)">{{id==='nsga'?'기본안':'강건안'}}</button>
      </div>
      <div class="data head"><span>활동 유형</span><span>기본안</span><span>강건안</span></div>
      <div v-for="r in robust.rows" :key="r.id" class="data" :class="{active:r.id===activity.id}">
        <span>{{uses[r.id]}}</span><span>{{num(r.nsga.served)}}</span><span>{{num(r.robust.served)}}</span>
      </div>
      <div class="data"><span>최소 고령 추가</span><span>{{num(robust.nsga.minOlderGain)}}</span><span>{{num(robust.robust.minOlderGain)}}</span></div>
      <div class="data"><span>최대 미배정 RMS</span><span>{{rate(robust.nsga.maxWorstRate)}}</span><span>{{rate(robust.robust.maxWorstRate)}}</span></div>
      <p>RMS는 인구로 가중한 동·리별 미배정률의 제곱평균제곱근입니다. 낮을수록 좋습니다. 강건안은 불리한 조건의 추가 배정과 보행시간도 고려하며 고령층 배정이 줄 수 있습니다.</p>
    </template>
    <details class="basis">
      <summary>건물 연결 근거와 한계<ChevronDown :size="14"/></summary>
      <p>대장·GIS 건물 일대일 대조 후 기존 출발점과 같은 격자·법정구역에 있는 주건축물을 사용했습니다.</p>
      <div class="data head"><span>주용도</span><span>대장</span><span>분석 사용</span></div>
      <div v-for="(a,key) in activity.audit" :key="key" class="data"><span>{{uses[key]}}</span><span>{{num(a.ledger)}}</span><span>{{num(a.used)}}</span></div>
      <p>건물 수는 재실 인원을 알려주지 않습니다. 상주 출발점이 없는 산업·상업 전용지와 연결되지 않은 건물이 누락될 수 있습니다.</p>
    </details>
  </details>
</template>

<style scoped>
.activity{font-size:13px;font-variant-numeric:tabular-nums;border-top:1px solid var(--line);overflow-wrap:anywhere}
summary,.check,.pair{display:flex;align-items:center;gap:7px;min-height:44px}
summary{cursor:pointer;font-size:14px;font-weight:700;min-height:48px}
summary span{margin-left:auto;color:var(--muted);font-size:12px;font-weight:500}
.activity[open]>summary svg:last-child,.basis[open] svg{transform:rotate(180deg)}
fieldset{padding:0;border:0;min-width:0;margin:0}
legend,h3{font-size:13px;font-weight:700;margin:12px 0 6px;padding:0}
p{font-size:12px;margin:6px 0 10px;color:var(--muted);line-height:1.6}
button,select{font-size:13px;min-height:44px}
.activity .primary,.activity .secondary{display:flex;gap:6px;align-items:center;justify-content:center;width:100%;margin-bottom:10px}
.inputs,.presets,.choice,.maps{display:grid;gap:4px;grid-template-columns:repeat(3,minmax(0,1fr))}
.inputs{grid-template-columns:2fr 3fr;gap:8px;margin-top:9px}
label{font-size:12px;font-weight:600;min-width:0}
input{accent-color:var(--blue);height:16px;width:16px;margin:0}
.choice{grid-template-columns:1fr 1fr;margin-bottom:6px}
.quick{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:5px}
.quick button{color:#104eaa;min-height:44px;padding:0 3px;font-size:12px}
.presets button:nth-child(5){grid-column:span 2}
.maps button,.choice button,.presets button,select{color:#344d67;border:1px solid #c9d4e3;border-radius:7px;padding:5px 2px;background:white;word-break:keep-all}
select{padding:6px;width:100%;margin-top:4px}
button:hover:not(:disabled),button[aria-pressed=true]{color:#134ca8;background:#edf5ff;border-color:#1855d8}
.primary:hover:not(:disabled){background:#103c9b;color:white}
button[aria-pressed=true]{font-weight:700;box-shadow:inset 0 0 0 1px #1855d8}
button:disabled{opacity:.48}
button:focus-visible,summary:focus-visible{outline:2px solid var(--blue);outline-offset:-2px}
.data{display:grid;grid-template-columns:1.55fr 1fr 1fr;align-items:center;gap:3px;text-align:right;padding:6px 5px;font-size:12px;border-bottom:1px solid var(--line)}
.data span:first-child{text-align:left}
.data.active{background:#e6f5f0;color:#005b53;font-weight:700}
.head{background:var(--wash);color:#47596d}
.pair{width:100%;flex-wrap:wrap;justify-content:space-between;border-bottom:1px solid var(--line);padding:5px 6px}
.pair b,.basis summary{color:#124699}
.basis summary{font-size:12px;min-height:44px}
@media(max-width:380px){.maps button,.presets button,select{font-size:12px}}
</style>
