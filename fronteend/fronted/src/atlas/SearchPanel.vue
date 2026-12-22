<script setup>
import { ref, watch } from 'vue'
import { Search, X, ChevronRight, ChevronDown, LocateFixed, ArrowDownWideNarrow, MapPin, Building2, Users, RotateCcw, MapPinOff } from '@lucide/vue'
import { useAtlas } from './store.js'
import { km, num, ground } from './locations.js'

const state = useAtlas()
const emit = defineEmits(['fit', 'locate', 'pick', 'expand'])
const limit = ref(25)
const list = ref()
watch(() => state.filtered, () => {
  limit.value = 25
  if (list.value) list.value.scrollTop = 0
})
function search() {
  state.selectedId = null
  if (state.filtered.length) emit('fit')
}
function clear() {
  state.resetSearch()
  search()
}
</script>

<template>
  <header class="find-head">
    <div class="panel-title">
      <h1>대피소 찾기</h1>
      <button class="link-btn" @click="emit('locate')"><LocateFixed :size="16"/>내 위치</button>
    </div>
    <form class="search-field" @submit.prevent="search">
      <input v-model="state.query" aria-label="시설명 또는 주소 검색" placeholder="시설명 또는 주소 검색" @focus="emit('expand')" @input="state.selectedId = null">
      <button v-if="state.query" type="button" class="muted icon-btn" aria-label="검색어 지우기" @click="state.query = ''; search()"><X :size="16"/></button>
      <button type="submit" aria-label="검색한 시설 지도에 표시"><Search :size="21"/></button>
    </form>
    <div class="row-fields">
      <label class="select-field"><select v-model="state.province" aria-label="시도" @change="state.district = ''; search()">
        <option value="">전국</option>
        <option v-for="p in state.provinces" :key="p">{{ p }}</option>
      </select><ChevronDown/></label>
      <label class="select-field"><select v-model="state.district" aria-label="시군구" :disabled="!state.province" @change="search">
        <option value="">시군구 전체</option>
        <option v-for="d in state.districts" :key="d">{{ d }}</option>
      </select><ChevronDown/></label>
    </div>
    <div class="filter-row">
      <label class="switch-label"><input type="checkbox" v-model="state.onlyBelow" @change="state.selectedId = null"> 지하 시설만 보기</label>
      <button class="quiet" @click="clear"><RotateCcw :size="14"/>초기화</button>
    </div>
  </header>
  <div class="sort-line">
    <strong>검색 결과 <b>{{ num(state.filtered.length) }}</b>곳</strong>
    <span><ArrowDownWideNarrow :size="15"/>{{state.location ? '내 위치' : '지도 중심'}} 거리순</span>
  </div>
  <div class="site-list" ref="list">
    <div v-if="!state.ordered.length" class="empty">
      <MapPinOff :size="32"/>
      <b>일치하는 시설이 없습니다.</b>
      <button class="link-btn" @click="clear">검색 조건 초기화</button>
    </div>
    <button v-for="{site, meters} in state.ordered.slice(0, limit)" :key="site.id" type="button"
      :class="['site-row', {chosen: state.selectedId === site.id}]" @click="emit('pick', site)">
      <span class="site-title">{{site.name}}</span>
      <span class="site-address">{{site.address}}</span>
      <span class="attributes">
        <span class="distance"><MapPin/>{{km(meters)}}</span>
        <span><Building2/>{{ground(site)}}</span>
        <span><Users/>{{site.capacity ? num(site.capacity) + '명' : '정원 미확인'}}</span>
      </span>
      <ChevronRight class="next-icon" :size="18"/>
    </button>
    <button v-if="limit < state.ordered.length" class="more" @click="limit += 25">25곳 더 보기 <ChevronDown :size="16"/></button>
  </div>
  <div class="panel-foot">직선거리 기준 · 실제 개방 여부는 별도 확인이 필요합니다.</div>
</template>
