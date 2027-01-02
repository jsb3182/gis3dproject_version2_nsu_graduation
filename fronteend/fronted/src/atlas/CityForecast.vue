<script setup>
import {computed,ref} from 'vue'
import {ChartNoAxesCombined,ChevronDown} from '@lucide/vue'
import {num} from './locations.js'
import {modelNames} from './cityActivity.js'
const props=defineProps({forecast:{type:Object,required:true}})
const index=ref(0)
const row=computed(()=>props.forecast.series[index.value])
const models=computed(()=>[...row.value.models].sort((a,b)=>a.wape-b.wape))
const graph=computed(()=>{
  const values=[...row.value.trend,row.value.index]
  const low=Math.min(...values,96)-1, high=Math.max(...values,104)+1
  const y=v=>Number((62-54*(v-low)/(high-low)).toFixed(1))
  return {middle:y(100),points:values.map((v,i)=>[9+i*22,y(v)])}
})
</script>

<template>
  <details class="weekly">
    <summary><ChartNoAxesCombined :size="17"/>주간 이동량 예측<span>{{forecast.weeks}}주 분석</span><ChevronDown :size="15"/></summary>
    <p>동남구·서북구 경계를 넘는 이동 건수입니다. 한 사람이 여러 건으로 집계될 수 있습니다.</p>
    <div class="pick" aria-label="이동량 비교">
      <button v-for="(v,i) in forecast.series" :key="v.gu+v.flow" :aria-pressed="i===index" @click="index=i">
        {{v.gu}} {{v.flow}}<b>{{num(v.predicted)}}건</b>
      </button>
    </div>
    <div class="line"><b>{{row.gu}} 관외 {{row.flow}}</b><span>{{forecast.next}} 예측</span></div>
    <svg viewBox="0 0 284 72" role="img" :aria-label="'최근 12주 이동지수 '+row.trend.join(', ')+' / 예측 '+row.index">
      <path :d="'M4 '+graph.middle+'H280'" stroke="#b7c6d7" stroke-dasharray="3 3"/>
      <polyline :points="graph.points.slice(0,12).join(' ')" fill="none" stroke="#1758bd" stroke-width="2"/>
      <polyline :points="graph.points.slice(11).join(' ')" fill="none" stroke="#af4612" stroke-width="2" stroke-dasharray="3 2"/>
      <circle v-for="([x,y],i) in graph.points" :key="i" :cx="x" :cy="y" :r="i===12?4:2.5" :fill="i===12?'#af4612':'#1758bd'">
        <title>{{i===12?'예측':(12-i)+'주 전'}} · {{i===12?row.index:row.trend[i]}}</title>
      </circle>
    </svg>
    <div class="line note"><span>최근 12주 · {{forecast.weeks}}주 중앙값 100</span><b>예측 지수 {{row.index.toFixed(1)}}</b></div>
    <p>{{forecast.last}}까지의 관외 이동량을 학습했습니다. 예측은 100건 단위로 반올림하며 시간대별 체류 인구로 환산하지 않습니다.</p>
    <h3>예측 방식별 검증 오차</h3>
    <div class="score note"><span>방식</span><span>WAPE</span><span>예측 건수</span></div>
    <div v-for="m in models" :key="m.id" class="score" :class="{best:m.id===row.selected}">
      <span>{{modelNames[m.id]}}</span><b>{{m.wape.toFixed(2)}}%</b><span>{{num(m.predicted)}}</span>
    </div>
    <p>{{forecast.validation.start}}부터 {{forecast.validation.end}}까지 과거 자료만으로 한 주씩 예측했습니다. {{forecast.validation.weeks}}주간 절대오차 합을 관측 합으로 나눈 WAPE가 가장 낮은 방식을 강조했습니다. 같은 기간을 모델 선택에 사용했습니다.</p>
  </details>
</template>

<style scoped>
.weekly{font-size:13px;font-variant-numeric:tabular-nums;border-top:1px solid var(--line)}
summary,.line{display:flex;align-items:center;gap:7px}
summary{min-height:48px;cursor:pointer;font-size:14px;font-weight:700}
summary span{margin-left:auto;color:var(--muted);font-size:12px;font-weight:500}
.weekly[open] summary svg:last-child{transform:rotate(180deg)}
.line{justify-content:space-between;flex-wrap:wrap;margin-top:10px;font-size:12px}
.weekly>svg{display:block;width:100%;margin:7px 0 0;background:#f6f9fd}
.pick{display:grid;grid-template-columns:1fr 1fr;gap:5px}
button{color:#35516f;border:1px solid var(--line);border-radius:7px;font-size:12px;text-align:left;padding:7px 10px;min-height:44px}
button{display:block}
button b{display:block;font-size:15px}
button:hover,button[aria-pressed=true]{border-color:#1e60c8;color:#124699;background:#eff6ff}
button[aria-pressed=true]{box-shadow:inset 0 0 0 1px #1e60c8}
h3{margin:14px 0 5px;font-size:14px}
p,.note{font-size:12px;color:var(--muted);margin:4px 0 11px}
.note b{color:#98400d}
.score{display:grid;grid-template-columns:1.4fr 1fr 1fr;text-align:right;padding:6px 5px;border-bottom:1px solid var(--line);margin:0}
.score>:first-child{text-align:left}
.best{background:#e6f5f0;color:#006058;font-weight:700}
summary:focus-visible,button:focus-visible{outline:2px solid var(--blue);outline-offset:-2px}
</style>
