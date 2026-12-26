<script setup>
import {computed} from 'vue'
import {Building2,Crosshair,MapPin} from '@lucide/vue'
import {describeBuilding,surrounding,containingCell,containingArea} from './buildingStats.js'
import {num,km} from './locations.js'
import {statistic as fmt} from './districts.js'
import {METERS_PER_FLOOR} from './map/buildings.js'
import {useAtlas} from './store.js'

const props=defineProps({building:Object,rows:Array,observed:Object})
const emit=defineEmits(['center','site'])
const a=useAtlas()
const info=computed(()=>describeBuilding(props.building))
const around=computed(()=>surrounding(info.value.point,a.shelters,a.closed))
const area=computed(()=>containingArea(info.value.point,props.rows))
const hourly=computed(()=>a.tab==='hourly' || a.tab==='siting')
const local=computed(()=>hourly.value ?
  containingCell(info.value.point,props.observed ? [{stats:props.observed}] : [],null) :
  containingCell(info.value.point,
  a.tab==='sim' && a.result ? [{key:a.zone,stats:a.result}] : a.comparisons,area.value))
</script>

<template>
  <section class="building-profile" aria-live="polite">
    <div class="eyebrow">브이월드 건물 분석</div>
    <h2><Building2 :size="17"/>{{building.name || (area ? area.name+' 건물' : '선택한 건물')}}</h2>
    <p v-if="building.pending">도로명주소 건물을 조회하고 있습니다.</p>
    <p v-else-if="building.failed">건물 정보 조회 실패 · 선택 위치 기준으로 분석합니다.</p>
    <p v-else-if="!building.id">{{building.ambiguous ? '여러 건물과 겹침' : '일치하는 외곽선 없음'}} · 선택 위치 기준</p>
    <p v-else>{{building.address || '도로명주소 미제공'}}</p>
    <dl class="structure">
      <div><dt>{{info.method==='surface' ? '모형 높이' : '추정 높이'}}</dt><dd>{{fmt(info.height,'m')}}</dd></div>
      <div><dt>등록 지상층</dt><dd>{{fmt(building.floors,'층')}}</dd></div>
      <div><dt>건물 외곽 면적</dt><dd>{{fmt(info.area,'m²')}}</dd></div>
    </dl>
    <p class="basis" v-if="info.method">{{info.method==='surface' ? '선택 지점의 모형 표면과 지표의 높이 차' : '지상 층수 × '+METERS_PER_FLOOR+'m'}} · 실측값 아님</p>
    <p v-if="info.method==='surface' && building.floors" class="source-note">층수는 도로명주소 자료입니다. 3D 모형과 건물 경계나 갱신 시점이 달라 차이가 날 수 있습니다.</p>
    <h3>반경 500m 대피시설</h3>
    <div class="pair"><span>{{num(around.count)}}곳</span><b>등록 정원 {{num(around.capacity)}}명</b></div>
    <p v-if="around.unknown || a.closed.length" class="basis">
      {{around.unknown ? '정원 미확인 '+around.unknown+'곳 ' : ''}}{{a.closed.length ? '폐쇄 가정 시설 제외' : ''}}
    </p>
    <button v-if="around.closest" class="nearest" @click="emit('site',around.closest)">
      <MapPin :size="14"/><span>가장 가까운 시설 · {{around.closest.name}}</span><b>직선 {{km(around.meters)}}</b>
    </button>
    <h3>{{area?.name || '선택 위치'}} · 500m 격자</h3>
    <template v-if="local">
      <div class="pair"><span>{{hourly ? '집계 인구' : '모의 인구'}} {{num(local.demand)}}명</span><b>{{a.config.minutes}}분 내 배정 {{num(local.assigned)}}명</b></div>
      <div class="pair"><span>미배정 {{num(local.missing)}}명</span><span>평균 이동 {{fmt(local.walking,'분')}}</span></div>
      <p class="basis">격자 전체 {{hourly ? '집계' : '모의 수요'}} 기준 · 건물 재실 인원은 미확인</p>
    </template>
    <p v-else class="basis">이 위치에 해당하는 분석 격자가 없습니다.</p>
    <button class="center-building" @click="emit('center')"><Crosshair :size="15"/>선택 위치로 이동</button>
  </section>
</template>

<style scoped>
.building-profile{font-size:13px}
.building-profile p{margin:0 0 8px}
.building-profile h3{margin:13px 0 6px;font-size:13px;border-top:1px solid var(--line);padding-top:12px}
.structure{display:grid;grid-template-columns:repeat(3,1fr);gap:2px;text-align:center;border-radius:9px;background:#eff5fc;margin:8px 0 5px;padding:11px 3px}
.structure dt,.building-profile p.basis{font-size:11px;color:#55687e}
.building-profile p.source-note{font-size:12px;color:#655033;background:#fff6df;padding:7px 9px;border-radius:6px}
.structure dd{font-weight:750;margin:4px 0 0;color:#143c74;font-size:14px}
.pair,.nearest{display:flex;align-items:center;justify-content:space-between;gap:6px;line-height:1.8;font-variant-numeric:tabular-nums}
.nearest{width:100%;color:var(--blue);font-size:12px;text-align:left;margin:5px 0}
.nearest span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nearest:hover,.nearest:focus-visible{text-decoration:underline}
</style>
