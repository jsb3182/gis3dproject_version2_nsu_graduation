<script setup>
import { computed, watch } from 'vue'
import { ChevronDown, ArrowUpRight, RotateCcw, Download, Info } from '@lucide/vue'
import { num, ratio, formatWeek } from './locations.js'
import { useAtlas } from './store.js'
const a = useAtlas()
const emit = defineEmits(['simulate', 'info'])
const analysis = computed(() => a.tab === 'analysis')
const stats = computed(() => analysis.value ? a.reference : a.result)
const delta = computed(() => stats.value.assigned - a.reference.assigned)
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
    ['속도(km/h)', cfg.speed], ['배정 방식', cfg.strategy], ['폐쇄 가정 시설 관리번호', analysis.value ? '' : cfg.closed],
    ['가상 후보지 수', r.additions.length], ['모의 인구', r.total], ['시간 내 도달 가능', r.reachable],
    ['배정', r.assigned], ['미배정', r.unassigned], ['도로망 근사 배정', r.road],
    ['거리 추정 배정', r.assigned - r.road], ['기준안 대비 배정 증감', delta.value],
    ['모델', 'v1 / 500m 격자 / 실제 유동인구 및 대피 안내가 아님'],
    [], ['경과 시간(분)', '누적 도착 인원'], ...r.arrivals.map((v, i) => [i, v])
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
    <p class="research-note">시설 반경 2km 내 500m 격자에 가상 인구를 배치한 연구용 결과입니다.</p>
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
    <label for="weight" class="field-label">관외 이동 지수</label>
    <div class="select-field"><select id="weight" v-model.number="cfg.week">
      <option :value="-1">적용 안 함 · 100</option>
      <option v-for="(f,i) in a.area.flow" :key="f.week" :value="i">{{formatWeek(f.week)}} · {{f.index}}</option>
    </select><ChevronDown/></div>
    <p class="hint">시군구 유입 건수를 유출 건수로 나눈 지수입니다. 100이면 기준 인구를 그대로 씁니다.</p>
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
      <dt>배정 중 도로망 근사 사용</dt><dd>{{ratio(stats.road,stats.assigned)}}</dd>
    </dl>
    <p class="hint">기존 도로 자료에 연결되지 않는 경로에는 직선거리의 1.3배를 적용했습니다. 실제 보행 경로나 혼잡을 반영한 예측과 차이가 있습니다.</p>
    <div class="action-row">
      <button class="secondary" @click="exportSummary"><Download :size="16"/>결과 CSV</button>
      <button class="secondary" @click="emit('info')"><Info :size="16"/>분석 방법</button>
    </div>
  </div>
</template>
