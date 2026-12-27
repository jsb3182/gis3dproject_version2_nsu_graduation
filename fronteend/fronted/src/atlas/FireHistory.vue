<script setup>
import {computed,ref} from 'vue'
import {num} from './locations.js'

const props=defineProps({history:{type:Object,required:true}})
const metric=ref('structural')
const types={total:'전체 화재',structural:'건축·구조물',housing:'주거 장소'}
const rows=computed(()=>props.history.districts[0].years.map(({year},i)=>({
  year,values:props.history.districts.map(d=>d.years[i][metric.value])
})))
const peak=computed(()=>Math.max(1,...rows.value.flatMap(r=>r.values)))
</script>

<template>
  <section class="fire-series" aria-label="소방청 천안시 화재 발생 이력">
    <div class="line"><b>천안시 화재 이력</b><span>2020–2024 · 건</span></div>
    <div class="segments" role="group" aria-label="화재 통계 구분">
      <button v-for="(name,key) in types" :key="key" :aria-pressed="metric===key" @click="metric=key">{{name}}</button>
    </div>
    <table>
      <caption>소방청 {{types[metric]}} 발생 건수</caption>
      <thead><tr><th>연도</th><th v-for="d in history.districts" :key="d.code">{{d.name}}</th></tr></thead>
      <tbody><tr v-for="r in rows" :key="r.year">
        <th scope="row">{{r.year}}</th>
        <td v-for="(n,i) in r.values" :key="i"><span><i :style="{width:(n/peak*100)+'%'}"></i></span>{{num(n)}}</td>
      </tr></tbody>
      <tfoot><tr><th>합계</th><td v-for="d in history.districts" :key="d.code">{{num(d.years.reduce((s,y)=>s+y[metric],0))}}</td></tr></tfoot>
    </table>
    <p>전체 {{num(history.events)}}건 중 건축·구조물 화재 {{num(history.structural)}}건을 입지 평가에 썼습니다. 주거 장소는 별도 분류여서 유형별 건수와 중복될 수 있습니다.</p>
    <p>소방청은 구 단위까지 공개합니다. 개별 화재 위치나 리별 발생 건수는 추정하지 않습니다.</p>
  </section>
</template>

<style scoped>
.fire-series{padding:12px 0;line-height:1.55;font-size:13px;color:var(--ink);font-variant-numeric:tabular-nums}
.line{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
.line span,p{font-size:12px;color:var(--muted)}
p{margin:6px 0 0;word-break:keep-all}
.segments button{font-size:12px}
table{border-collapse:collapse;width:100%;font-size:12px;margin:8px 0}
caption{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
th,td{padding:4px;text-align:right}
th:first-child{text-align:left}
tbody th{font-weight:500;color:var(--muted)}
td span{display:inline-block;vertical-align:middle;margin-right:7px;width:calc(100% - 36px);background:var(--wash)}
td i{display:block;height:7px;background:#265bcb;border-radius:0 2px 2px 0}
td+td i{background:#097773}
tfoot{font-weight:700;border-top:1px solid var(--line)}
</style>
