<script setup>
import { computed, watch } from 'vue'
import { Route, ChevronDown, ArrowUpRight, RotateCcw, Download, Info } from '@lucide/vue'
import { num, ratio, formatWeek } from './locations.js'
import { useAtlas } from './store.js'
const a = useAtlas()
defineProps({cityEnabled:Boolean})
const emit = defineEmits(['simulate', 'info', 'preview', 'themes','city'])
const analysis = computed(() => a.tab === 'analysis')
const stats = computed(() => analysis.value ? a.reference : a.result)
const delta = computed(() => stats.value.assigned - a.reference.assigned)
const movement = computed(() => stats.value.mobility)
const history = computed(() => a.area.flow.map((row,i)=>({...row,i})).reverse())
const peak = computed(() => Math.max(100,...history.value.map(row=>row.index)))
const cfg = a.config
watch(cfg, () => {
  a.playing = false
  a.minute = cfg.minutes
  if (a.selectedId && !a.visible.some(s => s.id === a.selectedId)) a.select(null)
})

function exportSummary() {
  const r = stats.value
  const rows = [
    ['연구용 모의실험', a.area.name], ['기준 주차', a.area.flow[cfg.week]?.week || '이동지수 제외'],
    ['유입 유출 지수', r.index], ['격자당 기본 수요', cfg.demand], ['이동시간 한도(분)', cfg.minutes],
    ['지수 반영 후 격자당 모의 인구',r.mobility.population], ['관외 이동 반영 전후 수요 차이',r.mobility.difference],
    ['속도(km/h)', cfg.speed], ['배정 방식', cfg.strategy], ['폐쇄 가정 시설 관리번호', analysis.value ? '' : cfg.closed],
    ['가상 후보지 수', r.additions.length], ['모의 인구', r.total], ['시간 내 도달 가능', r.reachable],
    ['배정', r.assigned], ['미배정', r.unassigned], ['도로 경로 배정', r.road],
    ['같은 격자 후보지 배정', r.assigned - r.road], ['기준안 대비 배정 증감', delta.value],
    ['모델', 'v3 / 표준노드링크 2026-12-01 / 500m 격자 / 시군구 이동 지수 기반 모의 수요'],
    [], ['경과 시간(분)', '누적 도착 인원','이동 중','미배정'], ...r.arrivals.map((v, i) => [i, v,r.assigned-v,r.unassigned])
  ]
  const file = new Blob(['\uFEFF' + rows.map(row => row.join(',')).join('\r\n')], {type: 'text/csv;charset=utf-8'})
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = a.area.name + '_대피모의실험.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
</script>

<template>
  <div class="research">
    <div class="panel-title">
      <h1>{{analysis ? '지역 분석' : '대피 시뮬레이션'}}</h1>
      <button class="quiet" @click="a.resetSim"><RotateCcw :size="14"/>초기화</button>
    </div>
    <p class="research-note">시설 반경 2km 내 500m 격자에 시군구 이동 지수를 적용한 모의실험입니다.</p>
    <button v-if="analysis" class="secondary full" @click="emit('themes')">천안시 구·읍면동·리 주제도 보기</button>
    <button v-else-if="cityEnabled" class="secondary full" @click="emit('city')">천안시 재난별 2D·3D 대피 실험 <ArrowUpRight :size="16"/></button>
    <label class="select-field large">
      <select v-model="a.zone" aria-label="분석 지역">
        <option v-for="(v,k) in a.regions" :key="k" :value="k">{{v.name}} · 시설 {{a.groups[k].length}}곳</option>
      </select><ChevronDown/>
    </label>
    <div class="metric">
      <div class="metric-top"><span>{{cfg.minutes}}분 내 정원 배정률</span><span>모의 인구 {{num(stats.total)}}명</span></div>
      <div class="metric-main"><b>{{ratio(stats.assigned,stats.total)}}</b>
        <span v-if="!analysis">{{delta > 0 ? '+' : ''}}{{num(delta)}}명 <small>기준안 대비</small></span>
      </div>
      <div class="bar"><i :style="{width: ratio(stats.assigned,stats.total)}"></i></div>
      <div class="metric-numbers"><span>배정 <b>{{num(stats.assigned)}}</b>명</span><span>미배정 <b>{{num(stats.unassigned)}}</b>명</span></div>
    </div>
    <div v-if="!analysis" class="road-preview">
      <button class="secondary full" :disabled="!stats.tracks.length" @click="emit('preview')">
        <Route :size="17"/>도로 경로 확대 재생 · {{num(stats.tracks.length)}}개 경로
      </button>
      <p class="hint">청록 실선은 도로, 주황 점선은 출발·도착 연결입니다. 보행 가능 여부가 확인되지 않은 연구용 경로입니다.</p>
    </div>
    <h2>이동시간 한도</h2>
    <div class="segments">
      <button v-for="m in [5,10,15,20]" :key="m" :aria-pressed="cfg.minutes === m" @click="cfg.minutes = m">{{m}}분</button>
    </div>
    <template v-if="analysis">
      <h2>지역별 접근성 비교</h2>
      <p class="hint">같은 조건에서 도달 가능한 비율과 시설 정원을 반영한 배정률을 비교합니다.</p>
      <div class="comparison">
        <div><span>분석 권역</span><span>도달률</span><span>배정률</span></div>
        <button v-for="row in a.comparisons" :key="row.key" @click="a.zone = row.key" :aria-pressed="a.zone === row.key">
          <span>{{row.name}}</span><span>{{ratio(row.stats.reachable,row.stats.total)}}</span>
          <b>{{ratio(row.stats.assigned,row.stats.total)}}</b>
        </button>
      </div>
      <button class="primary full" @click="emit('simulate')">조건을 바꿔 시뮬레이션 <ArrowUpRight :size="18"/></button>
    </template>
    <template v-else>
      <h2>시설 폐쇄 가정</h2>
      <label class="select-field large"><select v-model="cfg.closed" aria-label="폐쇄할 시설">
        <option value="">폐쇄 없음</option>
        <option v-for="s in a.sites" :key="s.id" :value="s.id">{{s.name}}</option>
      </select><ChevronDown/></label>
      <label class="switch-label candidate-switch"><input type="checkbox" v-model="cfg.candidates">가상 후보지 3곳 추가 <span>각 2,000명</span></label>
      <h2>수요와 배정 조건</h2>
    </template>
    <div class="row-fields">
      <div><label for="speed">보행 속도</label>
        <div class="select-field"><select id="speed" v-model.number="cfg.speed"><option v-for="v in [2,3,4,5]" :key="v" :value="v">{{v}} km/h</option></select><ChevronDown/></div>
      </div>
      <div><label for="density">격자당 기본 인구</label>
        <div class="select-field"><select id="density" v-model.number="cfg.demand"><option v-for="v in [100,250,500,1000,2000]" :key="v" :value="v">{{num(v)}}명</option></select><ChevronDown/></div>
      </div>
    </div>
    <label for="weight" class="field-label">유동인구 반영 · 주간 관외 이동 지수</label>
    <div class="select-field"><select id="weight" v-model.number="cfg.week">
      <option :value="-1">적용 안 함 · 100</option>
      <option v-for="(f,i) in a.area.flow" :key="f.week" :value="i">{{formatWeek(f.week)}} · {{f.index}}</option>
    </select><ChevronDown/></div>
    <div class="mobility" v-if="history.length">
      <div class="week-bars" role="group" aria-label="주차별 이동 지수 선택">
        <button v-for="row in history" :key="row.week" :aria-pressed="row.i === cfg.week"
          :title="formatWeek(row.week) + ' · ' + row.index" :aria-label="formatWeek(row.week) + ' 지수 ' + row.index"
          @click="cfg.week = row.i"><i :style="{height:(row.index/peak*100)+'%'}"></i></button>
        <span :style="{bottom:(100/peak*100)+'%'}"></span>
      </div>
      <div class="week-ends"><span>{{formatWeek(history[0].week)}}</span><span>점선 기준 100</span><span>{{formatWeek(history.at(-1).week)}}</span></div>
      <div class="mobility-result" aria-live="polite">
        <span>격자당 <b>{{num(movement.population)}}명</b></span>
        <span>총수요 증감 <b>{{movement.difference>0?'+':''}}{{num(movement.difference)}}명</b></span>
      </div>
    </div>
    <p class="hint">시군구 관외 유입 건수 ÷ 유출 건수 × 100을 적용합니다. 실제 격자별 체류 인구는 알 수 없습니다.</p>
    <p class="hint" v-if="!analysis">재생 중 청록색 점은 이동 그룹입니다. 격자를 선택하면 해당 경로를 확대해 볼 수 있습니다.</p>
    <label for="method" class="field-label">인원 배정 방식</label>
    <div class="select-field"><select id="method" v-model="cfg.strategy">
      <option value="capacity">수용 정원 내 최대 배정</option>
      <option value="huff">Huff · 거리와 정원에 따른 선택</option>
    </select><ChevronDown/></div>
    <h2>결과 해석</h2>
    <dl class="stats-list">
      <dt>시간 내 도달 가능</dt><dd>{{num(stats.reachable)}}명</dd>
      <dt>정원 부족 등으로 미배정</dt><dd>{{num(stats.reachable - stats.assigned)}}명</dd>
      <dt>시간 내 접근 불가</dt><dd>{{num(stats.unreachable)}}명</dd>
      <dt>배정 인원의 90% 도착</dt><dd>{{stats.p90 ? stats.p90 + '분' : '해당 없음'}}</dd>
      <dt>도로를 따라 이동하는 인구</dt><dd>{{ratio(stats.road,stats.assigned)}}</dd>
    </dl>
    <p class="hint">표준노드링크에서 도로까지 각 250m 이내로 연결한 경로만 배정합니다. 같은 격자의 가상 후보지는 즉시 도착으로 처리합니다. 보도·횡단보도·교통 혼잡은 반영되지 않습니다.</p>
    <div class="action-row">
      <button class="secondary" @click="exportSummary"><Download :size="16"/>결과 CSV</button>
      <button class="secondary" @click="emit('info')"><Info :size="16"/>분석 방법</button>
    </div>
  </div>
</template>
