<script setup>
import {computed} from 'vue'
import {Network,ChevronDown,MapPinned} from '@lucide/vue'
import {num} from './locations.js'
import {riskShare} from './cityResearch.js'

const props=defineProps({c:{type:Object,required:true}})
const emit=defineEmits(['pick','plan'])
const ai=computed(()=>props.c.result.ai)
const local=computed(()=>props.c.selected?ai.value.areas[props.c.selected]:ai.value)
const base=computed(()=>props.c.result.plans.find(p=>p.id==='nsga'))
const alt=computed(()=>props.c.result.plans.find(p=>p.id==='ai'))
const share=(s)=>s==null?'—':(s*100).toFixed(1)+'%'
const names={gnn:'그래프 신경망',logistic:'로지스틱 회귀',reachable:'보행망 계산',mismatch:'GNN 판정 불일치'}
const ranking=computed(()=>props.c.plan.areas.map(a=>{
  const d=ai.value.areas[a.code]
  return {code:a.code,name:a.name,n:d?d.total-d.gnn:0,total:d?.total}
}).filter(a=>a.n>0).sort((a,b)=>b.n-a.n||a.code.localeCompare(b.code)).slice(0,5))
const score=p=>p.vulnerable.toLocaleString('ko-KR',{maximumFractionDigits:1})
function change(id) {
  props.c.metric=props.c.metric===id?'all':id
  props.c.after=true
  props.c.stop()
}
</script>

<template>
  <details class="evidence">
    <summary><Network :size="17"/>AI 취약지역 분석<span>기본 10분 보행권</span><ChevronDown :size="15"/></summary>
    <template v-if="ai && alt">
      <p>기존 시설에 10분 안에 닿기 어려운 출발점의 비율입니다. 일반 보행 4km/h, 신호 15초, 혼잡·재난·정원 제한이 없는 조건으로 고정했습니다.</p>
      <div class="where"><b>{{c.current?.name || '천안시 전체'}}</b>
        <button class="quiet" v-if="c.current" @click="emit('pick','')">시 전체 보기</button>
      </div>
      <p>보행망 연결 {{num(local?.total??0)}}곳 · 미연결 {{num(local?.unlinked??0)}}곳 제외</p>
      <div class="estimates" v-if="local?.total">
        <button v-for="(label,id) of names" :key="id" @click="change(id)"
          :aria-label="label+' 주제도'" :aria-pressed="c.metric===id">
          <span>{{label}}</span><span class="bar"><i :style="{width:share(riskShare(local,id))}"/></span>
          <b>{{share(riskShare(local,id))}}</b>
        </button>
        <p>GNN이 도달을 잘못 예측한 곳 {{num(local.falsePositive)}}곳, 도달을 놓친 곳 {{num(local.missed)}}곳. 항목을 누르면 지도에서 비교할 수 있습니다.</p>
      </div>
      <p v-else>연결된 출발점이 없어 해당 구역의 비율을 계산할 수 없습니다.</p>
      <h3>GNN 미도달 추정 출발점 상위 5곳</h3>
      <button v-for="a in ranking" :key="a.code" class="place" @click="c.stop();c.metric='gnn';emit('pick',a.code)">
        <MapPinned :size="15"/>{{a.name}}<b>{{num(a.n)}} / {{num(a.total)}}곳</b>
      </button>
      <details class="validation">
        <summary>예측 근거와 한계 <ChevronDown :size="14"/></summary>
        <p>그래프 신경망(GNN)은 주변 도로의 연결과 통행 특성을, 로지스틱 회귀는 시설 거리와 접속부 정보를 활용합니다. 14개 권역 중 평가 지역과 같은 격자를 학습에서 제외했습니다.</p>
        <p>보행망 판정과 비교한 F1 점수는 GNN {{ai.validation.gnn.toFixed(4)}}, 로지스틱 회귀 {{ai.validation.logistic.toFixed(4)}}, 학습한 거리 기준 {{ai.validation.distance.toFixed(4)}}입니다. F1은 정밀도와 재현율의 조화평균입니다.</p>
        <p>실제 대피 기록으로 검증하지 않았습니다. 회색은 자료가 없는 곳입니다. 출발점 비율과 주민등록인구 기준 배정률은 다릅니다.</p>
      </details>
      <h3>NSGA-II 입지 선택</h3>
      <p>AI 연계안은 기본 목표에 출발 구역의 GNN 미도달률을 반영합니다. 추가 배정 인원에 해당 비율을 곱해 더한 값이 취약도 점수입니다. 기본 가중 배정 점수(명)와 취약도 점수를 같은 비중으로 더해 최종안을 고릅니다.</p>
      <div class="compare" aria-label="NSGA-II 취약도 비교">
        <div><span>배치</span><span>추가 배정</span><span>취약도 점수</span></div>
        <button v-for="p in [base,alt]" :key="p.id" :aria-pressed="c.planId===p.id"
          @click="emit('plan',p.id);c.metric='all'">
          <b>{{p.id==='ai'?'AI 연계안':'기본안'}}</b><span>{{num(p.gain)}}명</span><span>{{score(p)}}</span>
        </button>
      </div>
      <div class="age">
        <b>65세 이상 배정 · 시 전체</b>
        <span>기본 {{num(base.older)}}명 → AI {{num(alt.older)}}명</span>
        <strong>{{base.older===alt.older?'차이 없음':num(Math.abs(base.older-alt.older))+'명 '+(alt.older<base.older?'감소':'증가')}}</strong>
      </div>
      <p>전체와 고령층 배정이 줄어들 수 있습니다. 선택한 안의 경로와 인원은 현재 보행망과 정원으로 다시 검증합니다.</p>
    </template>
    <p v-else role="alert">AI 분석을 불러오지 못했습니다. 기존 보행망 분석은 이용할 수 있습니다. <button class="quiet" @click="c.load()">다시 시도</button></p>
  </details>
</template>

<style scoped>
.evidence{border-block:1px solid var(--line);font-size:13px;font-variant-numeric:tabular-nums}
summary,.where,.place{display:flex;align-items:center;gap:7px;min-height:44px}
summary{cursor:pointer;font-size:14px;min-height:48px;font-weight:700}
.evidence[open]>summary svg:last-child,.validation[open] summary svg{transform:rotate(180deg)}
summary span,.place b{margin-left:auto}
summary span,p{font-size:12px;color:var(--muted);font-weight:500}
p{margin:5px 0 10px}
.where{justify-content:space-between}
h3{font-size:14px;font-weight:700;margin:17px 0 7px}
button{font-size:13px;min-height:44px;width:100%;text-align:left}
.where button,.quiet{width:auto;color:var(--blue)}
.place,.compare button,.estimates button{border-bottom:1px solid var(--line);padding:6px 8px;color:var(--ink)}
.place svg{color:var(--blue)}
.estimates button,.compare>*{display:grid;grid-template-columns:1.5fr 1fr 1fr;align-items:center;gap:4px}
.estimates b,.compare>*{text-align:right}
.compare>*{grid-template-columns:1fr 1.2fr 1.15fr}
.compare>div{background:var(--wash);font-size:12px;padding:7px}
.compare>* :first-child{text-align:left}
.bar{background:#e7edf2;height:6px;border-radius:4px;overflow:hidden}
.bar i{display:block;background:#007771;height:100%}
button[aria-pressed=true]{background:#edf4ff;color:var(--blue);box-shadow:inset 3px 0 var(--blue)}
button:focus-visible,summary:focus-visible{outline:2px solid var(--blue);outline-offset:-2px}
.age{display:grid;gap:3px;margin:12px 0;font-size:12px}.age strong{color:#8c3615}
.validation summary{font-size:12px;color:var(--blue)}
@media(hover:hover){button:hover{background:#edf5ff}}
</style>
