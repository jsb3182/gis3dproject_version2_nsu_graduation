<script setup>
import {computed,ref,watch} from 'vue'
import {Box, ChartNoAxesColumn, ChevronDown, Download, Flame, Info, LocateFixed, Search, X} from '@lucide/vue'
import {useAtlas} from './store.js'
import {formatWeek, num} from './locations.js'
import {districtCSV,levels,measures,statistic as fmt} from './districts.js'

const props=defineProps({d:{type:Object,required:true}})
const emit=defineEmits(['pick','details','fit','info','building'])
const a=useAtlas()
const cfg=a.config
const query=ref(''), count=ref(20)
const week=computed(()=>a.regions['34012'].flow[cfg.week]?.week || '지수 미적용')
const chosen=computed(()=>props.d.current)
const stats=computed(()=>chosen.value || props.d.layer.summary)
const ranking=computed(()=>props.d.layer.areas.filter(r=>r.name.includes(query.value.trim())))
const usable=computed(()=>ranking.value.filter(r=>r.value!=null))
const unknown=computed(()=>ranking.value.filter(r=>r.value==null))
watch(()=>[props.d.gu,props.d.town,props.d.level],()=>{query.value=''})
watch([query,()=>props.d.layer],()=>{count.value=20})
function download() {
  const blob=new Blob([districtCSV(props.d.layer,cfg,week.value)],{type:'text/csv;charset=utf-8'})
  const link=document.createElement('a')
  link.href=URL.createObjectURL(blob)
  link.download='천안시_'+props.d.scope+'_'+levels[props.d.level]+'_주제도.csv'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
</script>

<template>
  <div class="research districts">
    <div class="panel-title">
      <h1>천안시 주제도</h1>
      <button class="quiet" :disabled="d.status!=='ready'" @click="download"><Download :size="15"/>통계 CSV</button>
    </div>
    <label class="select-field large">
      <select aria-label="주제도 구 선택" v-model="d.gu">
        <option value="">천안시 전체</option>
        <option v-for="r in d.districts" :value="r.code" :key="r.code">{{r.name}}</option>
      </select><ChevronDown/>
    </label>
    <div v-if="d.status==='error'" class="empty">
      천안시 경계와 분석 자료를 확인할 수 없습니다.
      <button class="secondary" @click="d.load()">다시 불러오기</button>
    </div>
    <p v-else-if="d.status!=='ready'" class="hint">법정구역 경계를 불러오는 중입니다.</p>
    <template v-else>
      <div class="segments scope-levels" aria-label="경계 단위">
        <button v-for="(label,key) in levels" :key="key" :aria-pressed="d.level===key" @click="d.level=key">{{label}}</button>
      </div>
      <div v-if="d.level==='leaf'" class="select-field sub-scope">
        <select v-model="d.town" aria-label="읍면동 범위 선택">
          <option value="">모든 읍·면·동</option>
          <option v-for="r in d.towns" :key="r.code" :value="r.code">{{r.district}} {{r.name}}</option>
        </select><ChevronDown/>
      </div>
      <div class="theme-measures" role="group" aria-label="주제도 지표">
        <button v-for="(m,k) in measures" :key="k" @click="d.metric=k" :aria-pressed="d.metric===k">
          <Flame v-if="k==='heat'" :size="15"/>{{m.title}}
        </button>
      </div>
      <section class="scope-stats" aria-live="polite">
        <div class="metric-top">
          <b>{{chosen?.name || d.scope}}</b>
          <button v-if="chosen" class="quiet" @click="emit('pick','')"><X :size="14"/>선택 해제</button>
          <span v-else>{{d.layer.areas.length}}개 구역</span>
        </div>
        <div class="stat-focus">
          <strong>{{fmt(d.metric==='heat' ? stats.missing : stats[d.metric])}}</strong>
          <span>{{d.metric==='heat' ? '미배정 인구' : d.layer.meta.title}} ({{d.layer.meta.unit}})</span>
        </div>
        <dl>
          <div><dt>시설 수</dt><dd>{{num(stats.count)}}곳</dd></div>
          <div><dt>등록 정원</dt><dd>{{num(stats.capacity)}}명</dd></div>
          <div><dt>모의 인구</dt><dd>{{fmt(stats.demand,'명')}}</dd></div>
          <div><dt>배정 인원</dt><dd>{{fmt(stats.assigned,'명')}}</dd></div>
          <div><dt>배정률</dt><dd>{{fmt(stats.rate,'%')}}</dd></div>
          <div><dt>면적</dt><dd>{{fmt(stats.area,' km²')}}</dd></div>
        </dl>
        <div v-if="chosen" class="scope-actions">
          <button @click="emit('fit')"><LocateFixed :size="14"/>경계 보기</button>
          <button @click="emit('building',chosen)"><Box :size="15"/>주변 건물 3D</button>
        </div>
      </section>
      <div class="segments limit" aria-label="이동시간 한도">
        <button v-for="m in [5,10,15,20]" :key="m" @click="cfg.minutes=m" :aria-pressed="cfg.minutes===m">{{m}}분</button>
      </div>
      <details class="topic-config">
        <summary>수요 조건 · {{cfg.speed}}km/h · {{cfg.demand}}명/격자</summary>
        <div class="row-fields">
          <label>보행 속도<select v-model="cfg.speed"><option v-for="v in [2,3,4,5]" :key="v" :value="v">{{v}}km/h</option></select></label>
          <label>격자당 기본 수요<select v-model="cfg.demand"><option v-for="v in [100,250,500,1000,2000]" :key="v" :value="v">{{num(v)}}명</option></select></label>
        </div>
        <label>시군구 유입·유출 지수 기준 주차
          <select v-model="cfg.week">
            <option :value="-1">적용 안 함</option>
            <option v-for="(f,i) in a.regions['34012'].flow" :key="i" :value="i">{{formatWeek(f.week)}}</option>
          </select>
        </label>
        <label>배정 방식<select v-model="cfg.strategy"><option value="capacity">정원 내 최대 배정</option><option value="huff">Huff 모형</option></select></label>
      </details>
      <p class="hint" v-if="d.metric==='heat'">미배정 인원을 격자 중심에 가중한 상대 밀도입니다. 확대하면 보이는 밀도가 달라집니다.</p>
      <p class="hint">브이월드 법정구역 안의 500m 격자 {{num(stats.n)}}개를 집계했습니다. 수요는 {{cfg.week===-1 ? '이동 지수 미적용' : formatWeek(week)+' 시군구 이동 지수 기반'}} 모의 인구입니다.</p>
      <div class="rank-heading"><ChartNoAxesColumn :size="17"/><b>{{d.layer.meta.title}} 순위</b><span>{{usable.length}}개 구역</span></div>
      <label class="area-query"><Search :size="16"/><input type="search" v-model="query" placeholder="구역명 검색" aria-label="구역명 검색"></label>
      <div class="district-list">
        <button v-for="(r,i) in usable.slice(0,count)" :key="r.code" :aria-pressed="r.code===d.selected" @click="emit('pick',r.code)">
          <small>{{i+1}}</small>
          <span>{{r.name}}<i :style="{background:r.color,width:Math.max(0,100*r.value/(usable[0]?.value||1))+'%'}"></i></span>
          <b>{{fmt(r.value,d.layer.meta.unit)}}</b>
        </button>
      </div>
      <button v-if="usable.length>count" class="secondary full" @click="count+=30">순위 더 보기</button>
      <details v-if="unknown.length" class="unknown-list"><summary>분석 자료 없음 · {{unknown.length}}개 구역</summary>
        <button v-for="r in unknown" :key="r.code" @click="emit('pick',r.code)">{{r.name}}</button>
      </details>
      <p v-if="!ranking.length" class="hint">해당 이름의 구역이 없습니다.</p>
      <button class="quiet" @click="emit('info')"><Info :size="15"/>자료와 계산 기준</button>
    </template>
  </div>
</template>
