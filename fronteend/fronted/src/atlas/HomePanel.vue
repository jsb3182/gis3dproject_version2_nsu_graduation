<script setup>
import {computed} from 'vue'
import {Play} from '@lucide/vue'
import {homeReport} from './homes.js'
import {num} from './locations.js'

const props=defineProps({p:{type:Object,required:true},home:{type:Object,required:true},roof:Object,globe:Boolean})
defineEmits(['play','zoom'])
const report=computed(()=>homeReport(props.p.population,props.p.mode,props.home))
const time=seconds=>{
  if(seconds==null) return '미연결'
  const n=Math.ceil(seconds)
  return (n>=60?Math.floor(n/60)+'분 ':'')+(n%60)+'초'
}
const breakdown=computed(()=>{
  const {home,p}=props
  const nearest=p.after ? report.value.after : report.value.before
  return [0,1].map(i=>{
    const people=i ? home.older : home.people-home.older
    const trips=report.value.trips.filter(t=>Number(t.senior)===i && (p.after || !t.added))
    const left=people-trips.reduce((a,t)=>a+t.people,0)
    const reason=!nearest ? '보행망 미연결' : nearest[i]>60000 ? '10분 초과' : '정원 부족'
    return {label:i?'65세 이상':'65세 미만',people,trips,left,reason}
  })
})
</script>

<template>
  <article class="home-info" aria-label="건물별 대피 분석">
    <div class="eyebrow">GIS건물통합정보 · 대장 일대일 연결</div>
    <h2>{{home.area}} · {{home.id}}</h2>
    <p>{{home.kind==='02000'?'공동주택':'단독주택'}}<template v-if="home.floors"> · 지상 {{home.floors}}층</template>
      <template v-if="home.height"> · 대장 높이 {{home.height}}m</template>
      <br>연면적 {{num(home.floorArea)}}㎡<template v-if="home.units"> · {{num(home.units)}}세대·가구 기준</template>
      <br>{{home.lat.toFixed(6)}}, {{home.lon.toFixed(6)}}</p>
    <p v-if="globe" class="roof">
      <template v-if="roof?.state==='ready'">대표점에서 3D 건물 확인 · 지표 위 {{roof.height.toFixed(1)}}m</template>
      <template v-else-if="roof?.state==='loading'">3D 건물과 대표점 대조 중…</template>
      <template v-else>대표점에서 3D 건물 높이를 확인할 수 없습니다.</template>
    </p>
    <button v-else class="secondary" @click="$emit('zoom')">3D 건물과 위치 대조</button>
    <template v-if="home.public || home.people!=null">
      <div v-if="!home.public" class="home-n">
        <span>추정 인구 <b>{{num(home.people)}}명</b></span>
        <span>65세 이상 <b>{{num(home.older)}}명</b></span>
      </div>
      <div v-if="!home.public" class="segments" role="group" aria-label="건물별 10분 내 배정">
        <button v-for="after in [false,true]" :key="String(after)" :aria-pressed="p.after===after" @click="p.after=after">
          {{after?'추가 후':'설치 전'}} {{num(home.before+(after?home.added:0))}}명
        </button>
      </div>
      <table>
        <caption>정원 제한 없이 가장 가까운 시설까지</caption>
        <thead><tr><th>보행시간</th><th>설치 전</th><th>추가 후</th></tr></thead>
        <tbody><tr v-for="(group,i) in breakdown" :key="group.label">
          <th>{{group.label}}</th>
          <td v-for="name in ['before','after']" :key="name">{{time(report[name]?.[i]==null ? null : report[name][i]/100)}}</td>
        </tr></tbody>
      </table>
      <div v-if="home.people" class="journeys">
        <b>{{p.after?'추가 후':'설치 전'}} 정원 반영 결과</b>
        <template v-for="group in breakdown" :key="group.label">
          <div v-for="(trip,i) in group.trips" :key="i">{{group.label}} {{num(trip.people)}}명 · {{time(trip.seconds)}} · {{num(Math.round(trip.meters))}}m
            <span>{{trip.name}}</span>
          </div>
          <div v-if="group.left">{{group.label}} {{num(group.left)}}명 미배정 · {{group.reason}}</div>
        </template>
      </div>
      <button v-if="home.before+home.added" class="primary" @click="$emit('play')"><Play :size="15"/>이 건물 경로 비교</button>
    </template>
    <p v-else>해당 리의 주민등록인구가 없어 배정 계산에서 제외했습니다.</p>
    <small v-if="home.public">각 속도로 건물 대표점에서 출발한다고 가정한 시간입니다. 실내 이동·시설 정원은 제외합니다. 인원은 법정리 단위로 집계합니다.</small>
    <small v-else>건물별 인원은 법정리 총인구를 나눈 추정치입니다. 건물 안 대표점에서 출발하며 실내 이동은 제외합니다.</small>
  </article>
</template>

<style scoped>
.home-info{font-size:13px;line-height:1.55;font-variant-numeric:tabular-nums}
.home-info .eyebrow{font-size:12px;padding-right:25px}
.home-info h2{font-size:17px;margin:7px 0 2px}
.home-info p{margin:0 0 10px}
.home-info .roof{border-left:2px solid #006e79;padding-left:8px}
.home-info .secondary{margin-bottom:10px}
.home-n{display:flex;justify-content:space-between;flex-wrap:wrap;gap:5px}
.home-n b{font-size:15px}
.home-info .segments{margin:8px 0}
.home-info .segments button{min-height:35px;font-size:13px}
.home-info table{width:100%;text-align:right;border-collapse:collapse;font-size:12px}
caption{text-align:left;color:var(--muted);margin:3px 0}
th:first-child{text-align:left}
td,th{padding:3px 0;border-bottom:1px solid var(--line)}
.journeys{margin:10px 0}
.journeys div{margin-top:5px}
.journeys span{display:block;color:var(--muted);font-size:12px}
.home-info .primary{width:100%;min-height:38px}
.home-info small{margin-top:8px;word-break:keep-all}
</style>
