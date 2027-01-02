<script setup>
import {computed} from 'vue'
import {num} from './locations.js'
import {addedWalkSeconds,optionLabel,representativePlans} from './cityPlans.js'

const props=defineProps({result:{type:Object,required:true},plan:{type:Object,required:true}})
const emit=defineEmits(['plan'])
const base=computed(()=>props.result.plans.find(p=>p.id==='nsga'))
const rows=computed(()=>representativePlans(props.result).map(plan=>({
  id:plan.id,label:optionLabel(plan),gain:plan.gain,senior:plan.older-props.result.before.older,
  equity:plan.equity,seconds:addedWalkSeconds(plan,props.result.settings.minutes),
})))
const ceiling=computed(()=>Math.max(...rows.value.map(r=>r.gain),1))
const choice=computed(()=>rows.value.find(r=>r.id===props.plan.id))
function diff(n) {
  return (n>0?'+':'')+num(n)
}
function duration(seconds) {
  if(seconds==null) return '—'
  const n=Math.round(seconds)
  return Math.floor(n/60)+'분 '+n%60+'초'
}
</script>

<template>
  <section v-if="rows.length" aria-label="NSGA-II 파레토 대안">
    <div class="heading">
      <h2>NSGA-II 대안 비교</h2>
      <span>비지배 해 {{num(base.frontier.total)}}개</span>
    </div>
    <p v-if="rows.length>1">대표안 {{rows.length}}개 중 한 줄을 선택하면 후보지와 대피 경로가 함께 바뀝니다.</p>
    <p v-else>이번 탐색에서 조건을 만족한 비지배 해는 한 가지입니다.</p>
    <div class="line frontier-columns" aria-hidden="true">
      <span>배치</span><span>추가 배정</span><span>65세 이상</span><span>개선</span><span>평균 보행</span>
    </div>
    <button v-for="r in rows" :key="r.id" type="button" class="line"
      :aria-pressed="r.id===plan.id" @click="emit('plan',r.id)"
      :aria-label="'NSGA-II '+r.label+', 추가 배정 '+num(r.gain)+'명, 이 중 65세 이상 '+num(r.senior)+'명, 개선 '+r.equity+'개 구역, 평균 보행 '+duration(r.seconds)">
      <b>{{r.label}}</b>
      <span class="frontier-gain">{{num(r.gain)}}<i :style="{width:100*r.gain/ceiling+'%'}"/></span>
      <span>{{num(r.senior)}}</span>
      <span>{{r.equity}}곳</span>
      <span>{{duration(r.seconds)}}</span>
    </button>
    <p v-if="choice && choice.id!=='nsga'" class="change" role="status">
      기본안 대비 전체 {{diff(plan.served-base.served)}}명 · 65세 이상 {{diff(plan.older-base.older)}}명
    </p>
    <details>
      <summary>대안을 고른 기준</summary>
      <p>추가 배정 인원과 그중 65세 이상 인원, 배정률이 10%p 이상 오른 구역 수, 제한시간까지 남은 시간의 합을 비교합니다. 평균 보행은 추가 배정된 사람만 집계합니다.</p>
      <p>이번 탐색에서 네 지표 모두 같거나 더 좋고 한 지표라도 더 나은 다른 조합이 없으면 비지배 해입니다. 같은 성과는 한 번만 세고, 가중치를 반영한 기본안부터 최대 6개를 표시합니다. 전체 후보의 최적해를 보장하지 않습니다.</p>
    </details>
  </section>
</template>

<style scoped>
.heading,.line{display:grid;align-items:center;gap:4px}
.heading{grid-template-columns:1fr auto}
.heading h2{font-size:15px;margin:0}
.heading span,p,.frontier-columns{color:var(--muted);font-size:12px}
p{margin:6px 0 10px}
.line{grid-template-columns:1fr 1.22fr 1.25fr .85fr 1.5fr;width:100%;padding:6px;text-align:right;white-space:nowrap;border-bottom:1px solid var(--line)}
.line>:first-child{text-align:left}
.frontier-columns{background:var(--wash)}
button.line{min-height:44px;font-size:13px}
.line[aria-pressed=true]{background:#edf4ff;color:var(--blue);box-shadow:inset 3px 0 var(--blue);font-weight:700}
.frontier-gain{position:relative}
.frontier-gain i{position:absolute;height:3px;top:100%;right:0;background:#7d98bb}
[aria-pressed=true] .frontier-gain i{background:var(--blue)}
.change{font-weight:600;color:#006760;margin:8px 0 0}
summary{color:var(--blue);font-weight:600;line-height:24px;padding:10px 0;cursor:pointer}
summary:focus-visible,button:focus-visible{outline:3px solid #638fff;outline-offset:-3px}
@media(hover:hover){button.line:hover{background:#f0f5ff;color:var(--blue)}}
@container(max-width:320px){button.line,.line{font-size:12px;gap:2px;padding-inline:4px}}
@container(max-width:270px){.line{white-space:normal}.heading{grid-template-columns:1fr}}
</style>
