<script setup>
import { computed } from 'vue'
import { ChevronDown, Download, Play, X } from '@lucide/vue'
import { num } from './locations.js'
import { accessCsv, speeds } from './roadAccess.js'

const props=defineProps({h:{type:Object,required:true}})
const emit=defineEmits(['preview','pick','download'])
const total=computed(()=>props.h.access.sum)
const comparison=computed(()=>props.h.comparison)
const max=computed(()=>comparison.value.at(-1).sum.within || 1)
const percentage=rate=>rate===null ? '산출 불가' : rate.toFixed(1)+'%'
const seconds=time=>Math.floor(time/60)+'분 '+time%60+'초'
const download=()=>emit('download',accessCsv(comparison.value),
  props.h.scope+'_리동별_도로접근성_'+props.h.speed+'kmh.csv')
</script>

<template>
  <section class="access">
    <div class="mode segments" role="group" aria-label="접근성 지도 종류">
      <button @click="h.heat=false" :aria-pressed="!h.heat">도로 연결률</button>
      <button @click="h.heat=true" :aria-pressed="h.heat">단일 연결 밀도</button>
    </div>
    <div class="metric-top">
      <h2>{{h.scope}} · {{h.minutes}}분 이내</h2>
      <button v-if="h.current" class="quiet" @click="emit('pick','')"><X :size="14"/>선택 해제</button>
    </div>
    <div class="summary" aria-live="polite">
      <strong>{{percentage(total.rate)}}</strong>
      <span v-if="total.n">도로 연결 {{num(total.within)}} / 전체 {{num(total.n)}}개</span>
    </div>
    <p v-if="!total.n">이 구역 안에 500m 격자 중심이 없어 연결률을 계산할 수 없습니다.</p>
    <template v-else>
      <p>500m 격자 중심에서 같은 구의 대피소까지 시간 안에 이어지는 경로가 있는 비율입니다. 각 중심의 가중치는 같습니다.</p>
      <div class="speed">
        <label for="walkspeed">가정한 보행 속도</label>
        <label class="select-field">
          <select id="walkspeed" v-model.number="h.speed">
            <option v-for="v in speeds" :key="v" :value="v">{{v}} km/h</option>
          </select><ChevronDown/>
        </label>
      </div>
      <div class="compare" role="group" aria-label="시간 기준별 연결 격자 수">
        <button v-for="item in comparison" :key="item.minutes" :aria-pressed="h.minutes===item.minutes"
          @click="h.minutes=item.minutes">
          <span>{{item.minutes}}분</span>
          <span class="bar"><i :style="{width:item.sum.within*100/max+'%'}"></i></span>
          <b>{{num(item.sum.within)}}개</b><span>{{percentage(item.sum.rate)}}</span>
        </button>
      </div>
      <dl>
        <div><dt>대피소 한 곳에만 연결</dt><dd>{{num(total.single)}}개</dd></div>
        <div><dt>두 곳 이상에 연결</dt><dd>{{num(total.multiple)}}개</dd></div>
        <div><dt>경로는 있으나 {{h.minutes}}분 초과</dt><dd>{{num(total.longer)}}개</dd></div>
        <div><dt>저장된 경로 없음</dt><dd>{{num(total.missing)}}개</dd></div>
      </dl>
      <p v-if="h.heat" class="explain">한 곳에만 연결된 격자 중심마다 같은 무게를 줍니다. 붉은 곳일수록 이런 중심이 모여 있습니다.</p>
      <template v-if="h.example">
        <button v-if="!h.preview" class="primary full" @click="emit('preview')"><Play :size="15"/>3D 도로 경로 재생</button>
        <button v-else class="secondary full" @click="h.preview=false">선택 범위로 돌아가기</button>
        <p>{{h.example.area}} → {{h.example.site}}<br>{{num(Math.round(h.example.meters))}}m · 약 {{seconds(h.example.seconds)}} · 인원 배정 없이 경로 한 건을 재생합니다.</p>
      </template>
      <p v-else class="explain">이 조건에 맞는 경로가 없습니다. 시간 기준이나 분석 범위를 바꿔 보세요.</p>
    </template>
    <button class="quiet export" @click="download"><Download :size="15"/>{{h.scope}} 시간 기준별 비교표 받기 (CSV)</button>
    <details>
      <summary>자료 범위와 해석</summary>
      <p>2026년 12월 표준노드링크에서 선별한 도로 구간과 양 끝의 추정 연결 구간을 합산했습니다. 점선은 도로와 격자 중심 또는 시설 사이의 직선으로 각각 최대 250m입니다.</p>
      <p>경로 저장 한도는 시속 5km로 20분 거리입니다. 경로가 없는 이유에는 저장 한도와 도로망 누락, 구 경계가 포함될 수 있습니다. 보행 가능 여부는 현장에서 확인해야 합니다.</p>
      <p>재생 예시는 조건에 맞는 각 격자의 최단 경로 중 가장 긴 경로입니다. 시설 정원, 혼잡, 대피 인원은 계산하지 않습니다.</p>
      <p v-if="h.subcellCount">선택 범위의 100m 원본 격자 {{num(h.subcellCount)}}개를 대조했습니다.</p>
    </details>
  </section>
</template>

<style scoped>
.access{margin-top:14px;color:var(--ink)}
.access h2{margin:0;font-size:16px}
.mode{margin-bottom:20px}
.summary,.speed,dl div{display:flex;justify-content:space-between;align-items:center;gap:8px}
.summary{margin:3px 0}
.summary strong{font-size:32px;letter-spacing:-1px;color:#006d70}
.summary span,.access p{color:var(--muted);font-size:13px;line-height:1.65}
.access p{margin:6px 0 0;word-break:keep-all}
.speed{margin:15px 0 6px;font-weight:600;font-size:13px}
.speed .select-field{width:108px;margin:0}
.speed select{min-height:34px;height:34px;padding-block:0}
.compare button{display:grid;grid-template-columns:34px 1fr 58px 50px;width:100%;min-height:37px;gap:6px;border-radius:6px;text-align:right;padding:0 9px;font-size:13px}
.compare button[aria-pressed=true]{background:#e6f4f1;color:#075d62;font-weight:700}
.compare button:hover{box-shadow:inset 0 0 0 1px #7bbdb7}
.compare .bar{height:7px;background:#e6edf3;border-radius:3px}
.compare i{display:block;background:#83bcb9;border-radius:3px;height:100%}
.compare button[aria-pressed=true] i{background:#087e89}
dl{margin:12px 0;padding-block:8px;border-block:1px solid var(--line);font-size:13px;line-height:1.95}
dd{margin:0;font-weight:650}
.access .explain{margin:12px 0;padding-left:10px;border-left:3px solid #087e89}
.access .full{width:100%}
.export{font-size:13px;color:var(--blue);min-height:40px;margin:7px 0 2px}
details{font-size:13px}
summary{cursor:pointer;font-weight:600;padding-block:6px}
</style>
