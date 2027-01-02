<script setup>
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { BarChart3, Map as MapIcon, Route, Info, LocateFixed, Layers, Minus, Plus, Maximize, X,
  Building2, Users, Copy, Check, Play, Pause, RotateCcw, ChevronUp, ChevronDown, Box, MapPin, Navigation,
  Columns2, RotateCw, Axis3d, Crosshair, ExternalLink, Database, LoaderCircle, MessageSquareText, UserRound } from '@lucide/vue'
import { useHourly, hourlyOrigin, localOrigin, HOURLY_API } from './useHourly.js'
import {useCity} from './useCity.js'
import {hazardNames} from './cityResearch.js'
import {risks} from './disasterData.js'
import {disasterColors} from './map/disasterLayer.js'
import { useSiting } from './useSiting.js'
import { palette as planColors } from './siting.js'
import SitingTimeline from './SitingTimeline.vue'
import { useAtlas } from './store.js'
import { km, num, distance, ground, HOME } from './locations.js'
import { useDistricts, extentPoints } from './useDistricts.js'
import { heatColors, statistic, noData } from './districts.js'
import { MapPinned } from '@lucide/vue'
import { showcase } from './roads.js'
import { GRID_COLORS } from './map/atlasData.js'
import { METERS_PER_FLOOR, buildingCenter } from './map/buildings.js'
import { baseMaps, mapSources, tileBase, buildingEndpoint } from './map/basemap.js'
import AtlasMap from './map/AtlasMap.vue'
import SearchPanel from './SearchPanel.vue'
import Community from './Community.vue'
import { communityMode } from '../api/community.js'

const BuildingPanel = defineAsyncComponent(() => import('./BuildingPanel.vue'))
const HomePanel = defineAsyncComponent(() => import('./HomePanel.vue'))
const DistrictPanel = defineAsyncComponent(() => import('./DistrictPanel.vue'))
const HourlyPanel = defineAsyncComponent(() => import('./HourlyPanel.vue'))
const CityPanel=defineAsyncComponent(()=>import('./CityPanel.vue'))
const SitingPanel = defineAsyncComponent(() => import('./SitingPanel.vue'))
const ResearchPanel = defineAsyncComponent(() => import('./ResearchPanel.vue'))
const community = ref(), member = shallowRef(null)
const showHourly = hourlyOrigin(location.origin)
const tileEndpoint = localOrigin(location.origin) ? HOURLY_API+'/atlas-vworld' : tileBase({
  VITE_ATLAS_VWORLD:import.meta.env.VITE_ATLAS_VWORLD,
  VITE_ATLAS_SUPABASE_URL:import.meta.env.VITE_ATLAS_SUPABASE_URL
})
const nativeUrl = tileEndpoint && tileEndpoint + '3d'
const useNative = ref(!!nativeUrl)
const nativeState = ref({terrain:'loading',model:'loading'})
const buildingUrl = buildingEndpoint(tileEndpoint)
const viewParam = new URLSearchParams(location.search).get('view')
const directView = ['','#map','#sim','#analysis','#themes','#hourly','#siting','#city'].includes(location.hash) && ['3d','split'].includes(viewParam)
const basemap = ref(tileEndpoint ? (directView && !['#themes','#hourly','#siting','#city'].includes(location.hash) ? 'aerial' : 'street') : 'osm')
const globeBasemap=ref(tileEndpoint ? 'aerial' : 'osm')
const globeImagery=computed(()=>mapSources(globeBasemap.value,tileEndpoint))
const imagery = computed(() => mapSources(basemap.value, tileEndpoint))
function fallbackMap(mode) {
  const source=mode==='3d' ? globeBasemap : basemap
  if (source.value === 'osm') return
  source.value = 'osm'
  notify('브이월드 연결이 지연돼 OpenStreetMap으로 전환했습니다. 레이어에서 다시 선택할 수 있습니다.')
}
const provider = communityMode({
  DEV:import.meta.env.DEV,
  VITE_ATLAS_SPRING:import.meta.env.VITE_ATLAS_SPRING,
  VITE_ATLAS_SUPABASE_URL:import.meta.env.VITE_ATLAS_SUPABASE_URL,
  VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY:import.meta.env.VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY
})

const a = useAtlas()
const districts = useDistricts(a)
const h = useHourly(a)
const hourly = computed(()=>a.tab==='hourly')
const research = new URLSearchParams(location.search).get('study')
const p = useSiting(a,h,undefined,research==='grid' ? 'selected' : 'people',
  research==='flat' ? 1 : research==='relief' ? 2 : 4)
const c=useCity(a)
const city=computed(()=>a.tab==='city')
const cityPanel=ref(null)
const cityPlaying=computed(()=>city.value && c.preview)
const siting = computed(()=>a.tab==='siting')
const comparingPlan = computed(()=>siting.value && p.preview!=null)
const d = computed(()=>city.value ? c : siting.value ? p : hourly.value ? h : districts)
const thematic = computed(()=>a.tab==='themes' || hourly.value || siting.value || city.value)
const replay = computed(()=>hourly.value ? h.result : a.tab==='sim' ? a.result : null)
const routeView = computed(()=>hourly.value && h.research && h.preview && !!h.example)
const playingView = computed(()=>cityPlaying.value || comparingPlan.value || routeView.value || !!replay.value?.tracks.length || a.tab==='sim')
if (directView) {
  a.mode = viewParam
  if (!location.hash || location.hash === '#map') a.focus = {...HOME,zoom:17}
}
const tabs = [{id: 'map', title: '지도 탐색', icon: MapIcon}, {id: 'analysis', title: '지역 분석', icon: BarChart3},
  {id:'themes', title:'주제도',icon:MapPinned}, {id: 'sim', title: '시뮬레이션', icon: Route}]
if (showHourly) tabs.splice(3,0,{id:'hourly',title:'천안 연구',icon:Navigation})
const map = ref(), info = ref(), message = ref(''), layers = ref(false), open = ref(false), locating = ref(false)
const stack = shallowRef([]), cell = ref(null), copied = ref(false)
const network = ref(false)
const building = shallowRef(null), buildingState = ref({state:'off',count:0})
const hasGlobe = computed(() => a.mode !== '2d')
const buildingChoice = ref(null)
const showBuildings = computed({
  get:() => !!buildingUrl && hasGlobe.value && (buildingChoice.value ?? true),
  set:value => { buildingChoice.value = value }
})
const sourceLabel = computed(() => {
  const state = nativeState.value
  const terrain = {loading:'지형 로딩 중',ready:'브이월드 지형',error:'지형 연결 실패',partial:'지형 일부 누락'}
  const model = {loading:'건물 로딩 중',ready:'3D 건물',empty:'표시할 건물 없음',partial:'건물 일부 누락',error:'건물 연결 실패'}
  const layers = [terrain[state.terrain]]
  if (showBuildings.value) layers.push(a.view.zoom < 14 ? '확대하면 건물 표시' : model[state.model])
  return layers.filter(Boolean).join(' · ')
})
const buildingLabel = computed(() => {
  const {state,count} = buildingState.value
  const messages = {
    loading:'건물 불러오는 중…', empty:'주변 건물 자료 없음', outside:'건물 제공 범위 밖',
    error:'건물 연결 실패', zoom:'확대하면 주변 건물 표시'
  }
  return messages[state] || '주변 ' + num(count) + '동' + (state === 'partial' ? ' · 일부' : '')
})
const homeId=ref(null)
const roof=shallowRef(null)
const home=computed(()=>siting.value && homeId.value && p.homes?.find(h=>h.id===homeId.value))
const detail = computed(() => a.selected || stack.value.length || cell.value || building.value || home.value)
const isMap = computed(() => a.tab === 'map')
let noticeTimer, playTimer, copyTimer, searchTimer
function notify(text) {
  message.value = text
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => { message.value = '' }, 4400)
}
function dismiss() {
  a.select(null)
  homeId.value=null
  stack.value = []
  building.value = null
  cell.value = null
  copied.value = false
}
function showHome(value,zoom=false) {
  dismiss()
  if(!value) return
  homeId.value=value.id
  p.running=false
  open.value=false
  if(zoom) {
    p.close()
    p.heat=false
    a.mode='split'
    showBuildings.value=true
    a.focus={lon:value.lon,lat:value.lat,zoom:18}
  }
}
function pick(site) {
  if(city.value && String(site?.id).startsWith('outdoor-')) return onPin(site.id)
  dismiss()
  if (site) { a.select(site); open.value = false }
}
function onPin(id) {
  dismiss()
  if(city.value && String(id).startsWith('outdoor-')) {
    const site=c.result.sites.find(s=>s.id===id)
    if(site) notify(site.name+' · '+site.type+(site.node<0?' · 보행망 미연결':' · 정원 미제공'))
    return
  }
  if(city.value && String(id).startsWith('city-')) return cityZoom(c.plan.pins[Number(id.slice(5))])
  if (siting.value && typeof id==='string' && id.startsWith('plan-')) return showPlan(Number(id.slice(5)))
  if (id) { a.selectedId = id; open.value = false }
}
function showCell(value) {
  dismiss()
  cell.value = value
  open.value = false
}
function showBuilding(value) {
  if(city.value) return notify('건물별 상세 정보는 리별 건물 분석에서 확인하세요.')
  dismiss()
  showBuildings.value = true
  building.value = value
  if (a.area && !hourly.value && !siting.value) d.value.load()
  open.value = false
}
function nearestSite(site) {
  // 전국 목록에서 가장 가까운 시설을 선택할 수 있도록 필요한 경우에만 탐색으로 이동한다.
  if (!a.visible.includes(site) || (thematic.value && !d.value.sites.includes(site))) {
    chooseTab('map',true,false)
    a.resetSearch()
  }
  pick(site)
}
function nearby() {
  const {lon,lat} = a.selected || (building.value && buildingCenter(building.value)) || a.view
  if (!hasGlobe.value) a.mode = '3d'
  showBuildings.value = true
  a.focus = {lon,lat,zoom:Math.max(a.view.zoom,17)}
  open.value = false
}
function showStack(sites) {
  dismiss()
  stack.value = sites
  open.value = false
}
function hideLayers() { layers.value = false }
function disableNetwork() {
  if (!network.value) return
  network.value = false
  a.gridVisible = true
  notify('거리 계산 근거를 불러오지 못했습니다. 기본 지도에서 계속 이용할 수 있습니다.')
}
async function fit() {
  clearTimeout(searchTimer)
  await nextTick()
  if (!a.visible.length) return
  if (isMap.value && !a.query && !a.province) a.focus = {...HOME}
  else map.value?.fitRegion(a.visible, isMap.value ? 16 : 13)
  open.value = false
}
function fitDistrict() {
  if (!thematic.value || !d.value.frame.length) return
  if (hourly.value && h.observedPoints.length) map.value?.fitRegion(h.observedPoints,15)
  else map.value?.fitRegion(extentPoints(d.value.frame),16)
}
function changePlan(mode,code) {
  dismiss()
  p.setMode(mode,code)
  if (a.mode==='3d') a.mode='split'
  nextTick(fitDistrict)
  open.value=true
}
async function showPlan(id) {
  dismiss()
  p.start(id)
  if (p.preview==null) return
  a.mode='split'
  open.value=false
  await nextTick()
  const routes=p.routes.flatMap(r=>r.after.track.coords.map(([lon,lat])=>({lon,lat})))
  if (routes.length) map.value?.fitRegion(routes,17,true)
}
function closePlan() {
  dismiss()
  p.close()
  fitDistrict()
}
function cityZoom(pin) {
  dismiss()
  a.mode='split'
  a.focus={lon:pin.lon,lat:pin.lat,zoom:16}
  open.value=false
}
async function playCity(detoursOnly=false) {
  dismiss()
  c.play(detoursOnly)
  a.mode='split'
  open.value=false
  await nextTick()
  if(!c.tracks.length) notify('이 조건에서 배정된 경로가 없습니다.')
  const points=c.tracks.flatMap(t=>t.track.coords.map(([lon,lat])=>({lon,lat})))
  if(c.disaster && !c.current) {
    focusDisaster(c.result.settings.event)
  } else if(c.hazard && !c.current) {
    const {lon,lat,maxRadius}=c.hazard
    const span=Math.max(maxRadius*1.45,500)
    map.value?.fitRegion([{lon:lon-span/89100,lat:lat-span/111000},{lon:lon+span/89100,lat:lat+span/111000}],17,true)
  } else if(points.length) map.value?.fitRegion(points,17,true)
}
function focusDisaster({lon,lat}) {
  a.focus={lon,lat,zoom:14}
}
function cityLocation(point) {
  if(!city.value || !c.choosing) return
  if(point.lon<127 || point.lon>127.45 || point.lat<36.60 || point.lat>37) return notify('천안시 주변에서 선택하세요.')
  cityPanel.value?.locate(point)
  open.value=true
}
function cityPick(code) {
  dismiss()
  c.selected=code
  nextTick(fitDistrict)
}
function selectDistrict(code) {
  if(city.value) {
    cityPick(code)
    open.value=!c.preview
    return
  }
  if (siting.value) return changePlan(p.weighted ? p.mode : 'local',code)
  dismiss()
  if (hourly.value) h.preview=false
  d.value.selected=code
  if (a.mode==='3d') a.mode='split'
  nextTick(fitDistrict)
  open.value=false
}
function inspectDistrict(row) {
  dismiss()
  const [lon,lat]=row.center
  const site=row.facilities.slice().sort((s,t)=>distance(s,{lon,lat})-distance(t,{lon,lat}))[0]
  a.mode='split'
  showBuildings.value=true
  a.focus={lon:site?.lon??lon,lat:site?.lat??lat,zoom:17}
  open.value=false
}
watch(()=>[d.value.status,d.value.gu,d.value.town,d.value.level],()=>{if (thematic.value && !city.value) nextTick(fitDistrict)})
watch(()=>city.value && c.result,(r,last)=>{
  if(!r) return
  if(!last) return nextTick(fitDistrict)
  // 조건 변경 때 전체 보기 이벤트가 사용자가 찍은 위치를 덮지 않도록 한다.
  const moved=key=>r.settings[key] && JSON.stringify(r.settings[key])!==JSON.stringify(last.settings[key])
  if(moved('manual')) cityZoom(c.plan.pins[0])
  else if(moved('event')) nextTick(()=>focusDisaster(r.settings.event))
  else if(moved('fire') || moved('bottleneck')) cityZoom(c.hazard)
  else if(!r.settings.manual && !c.hazard && (last.settings.manual || last.settings.event || last.settings.fire || last.settings.bottleneck)) nextTick(fitDistrict)
})
watch(()=>siting.value && !!p.layer,ready=>{if (ready && p.preview==null) nextTick(fitDistrict)})
watch(()=>a.area,area=>{if(area && !city.value && !hourly.value && !siting.value && (thematic.value || building.value)) districts.load()})
watch(()=>h.result,()=>{
  if (!hourly.value) return
  a.playing=false
  a.minute=a.config.minutes
  a.phase=0
  dismiss()
})
watch([()=>h.day,()=>h.research],()=>{if(hourly.value) nextTick(fitDistrict)})
watch(()=>h.preview,(visible,wasVisible)=>{if (!visible && wasVisible && hourly.value) nextTick(fitDistrict)})
watch(hourly,active=>{if(!active) h.preview=false})
watch(()=>h.running,(active,_,onCleanup)=>{
  if (!active) return
  const timer=setInterval(()=>{
    if (++h.progress>=100) h.running=false
  },100)
  onCleanup(()=>clearInterval(timer))
})
function toggleRoute() {
  if (h.progress===100) h.progress=0
  h.running=!h.running
}
function routeClock(fraction) {
  const seconds=Math.round(h.example.seconds*fraction/100)
  return Math.floor(seconds/60)+'분 '+String(seconds%60).padStart(2,'0')+'초'
}
watch(()=>h.gu,()=>{if(hourly.value) dismiss()})
function chooseTab(id, update = true, fitArea = true) {
  if (!tabs.some(t => t.id === id) && !(showHourly && (id==='siting' || id==='city'))) id = 'map'
  if (update && location.hash !== '#' + id) history.pushState(null, '', '#' + id)
  if (id === a.tab) { dismiss(); open.value = true; return }
  a.playing = false
  a.minute = a.config.minutes
  hideLayers()
  dismiss()
  network.value = false
  p.close()
  c.stop()
  c.choosing=''
  a.tab = id
  a.pinsVisible = a.gridVisible = true
  if (thematic.value) {
    h.preview=false
    a.gridVisible=a.pinsVisible=false
    if(a.mode==='3d') a.mode='split'
    open.value=false
    if (d.value.status==='ready') nextTick(fitDistrict)
    else if (city.value || siting.value || hourly.value || a.area) d.value.load()
  } else if (fitArea) fit()
}
function restoreTab() {
  const page = location.hash.slice(1)
  if (provider !== 'off' && ['board','signup','login'].includes(page)) {
    // 회원 창을 닫으면 사용 중이던 지도/분석/시뮬레이션 주소로 돌아간다.
    const background = a.tab === 'map' ? '' : '#' + a.tab
    history.replaceState(null, '', location.pathname + location.search + background)
    community.value.open(page === 'board' ? 'list' : page)
    return
  }
  community.value?.closeForNavigation()
  chooseTab(page || 'map', false)
}
function requestLocation() {
  if (!navigator.geolocation) return notify('위치 기능을 사용할 수 없습니다. 주소로 검색해 주세요.')
  if (locating.value) return
  locating.value = true
  navigator.geolocation.getCurrentPosition(({coords}) => {
    locating.value = false
    if (!isMap.value) chooseTab('map', true, false)
    a.resetSearch()
    a.location = {lon: coords.longitude, lat: coords.latitude}
    a.focus = {...a.location, zoom: 15}
    open.value = false
  }, () => {
    locating.value = false
    notify('위치를 확인할 수 없습니다. 위치 권한을 확인하거나 주소로 검색하세요.')
  }, {timeout: 9000, maximumAge: 60000})
}
async function routePreview(path = replay.value && showcase(replay.value), play = true) {
  if (!path?.track) return notify('이 조건에서 도로로 연결된 배정이 없습니다.')
  a.playing = false
  a.showMovements = true
  a.minute = a.phase = 0
  open.value = false
  dismiss()
  if (hourly.value) {
    h.preview=!play
    a.mode='split'
    await nextTick()
  }
  // 소수의 관측 경로는 함께 보여 주고, 광역 자료는 대표 경로로 확대한다.
  const routes = hourly.value && play && replay.value.tracks.length<=8
    ? replay.value.tracks : [path]
  map.value.fitRegion(routes.flatMap(r=>r.track.coords.map(([lon,lat])=>({lon,lat}))),17,true)
  if (play) nextTick(() => { a.playing = true })
}
function togglePlay() {
  if (a.minute === a.config.minutes) a.minute = 0
  a.playing = !a.playing
  open.value = false
  dismiss()
}
function toggleClosed() {
  a.config.closed = a.config.closed === a.selectedId ? '' : a.selectedId
  dismiss()
}
async function copyAddress() {
  try {
    await navigator.clipboard.writeText(a.selected.address)
    copied.value = true
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => { copied.value = false }, 1800)
  } catch { notify('주소를 선택해 복사해 주세요.') }
}
function keyboard(e) {
  if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
    if (city.value && c.choosing) {c.choosing='';open.value=true}
    else if (detail.value) dismiss()
    else if (layers.value) hideLayers()
    else open.value = false
  }
}
watch(useNative,()=>{building.value=null})
watch(showBuildings, enabled => { if (!enabled) building.value = null })
watch(() => a.playing, active => {
  clearInterval(playTimer)
  if (active) playTimer = setInterval(() => {
    a.phase++
    if (a.phase < 10) return
    a.phase = 0
    a.minute = Math.min(a.config.minutes, a.minute + 1)
    if (a.minute === a.config.minutes) a.playing = false
  }, 105)
})
watch(() => a.config, () => { cell.value = null }, {deep: true})
watch(() => a.minute, () => { a.phase = 0; cell.value = null })
watch(() => a.zone, () => {
  a.config.closed = ''
  a.playing = false
  a.minute = a.config.minutes
  dismiss()
  fit()
})
watch(() => a.query, text => {
  clearTimeout(searchTimer)
  if (text && isMap.value) searchTimer = setTimeout(() => {
    if (isMap.value && a.filtered.length && !a.selectedId) map.value?.fitRegion(a.filtered)
  }, 450)
})
onMounted(async () => {
  window.addEventListener('popstate', restoreTab)
  window.addEventListener('keydown', keyboard)
  await a.load()
  if (location.hash && !(directView && location.hash === '#map')) restoreTab()
  if (directView && a.tab === 'sim' && a.result) {
    await nextTick()
    routePreview(showcase(a.result),false)
  }
})
onUnmounted(() => {
  clearTimeout(searchTimer)
  clearTimeout(copyTimer)
  clearTimeout(noticeTimer)
  clearInterval(playTimer)
  window.removeEventListener('popstate', restoreTab)
  window.removeEventListener('keydown', keyboard)
})
</script>

<template>
  <div class="atlas" @click="hideLayers">
    <header class="appbar" :class="{'with-community':provider !== 'off'}">
      <a href="#map" @click.prevent="chooseTab('map'); a.resetSearch(); a.focus = {...HOME}" class="brand">
        <img src="/shelter.svg" width="34" height="38" alt="">대피지도
      </a>
      <nav aria-label="주 메뉴">
        <button v-for="t in tabs" :key="t.id" @click="chooseTab(t.id)" :aria-current="a.tab === t.id || (t.id==='hourly' && (siting||city)) ? 'page' : undefined">
          <component :is="t.icon" :size="18"/>{{t.title}}
        </button>
      </nav>
      <div class="community-access">
        <button class="about" aria-label="이용 안내" @click="info.showModal()"><Info :size="18"/>이용 안내</button>
        <template v-if="provider !== 'off'">
          <button class="board-entry" @click="community.open()"><MessageSquareText :size="17"/>게시판</button>
          <button class="account" @click="community.open('login')"><UserRound :size="16"/>{{member ? '내 계정' : '로그인'}}</button>
        </template>
      </div>
    </header>
    <Community v-if="provider !== 'off'" ref="community" :mode="provider" @session="member = $event"/>
    <main>
      <aside :class="['sidebar', {expanded: open, hiddenDetail: detail}]">
        <button class="handle" @click="open = !open" :aria-expanded="open">
          <span></span>{{open ? '지도 보기' : isMap ? '검색 및 목록' : thematic && d.current ? d.current.name+' 통계 보기' : '분석 조건과 결과'}}
          <component :is="open ? ChevronDown : ChevronUp" :size="15"/>
        </button>
        <div v-if="a.loading" class="empty"><LoaderCircle class="spinner"/>시설 정보를 불러오는 중입니다.</div>
        <div v-else-if="a.failed || (!isMap && !hourly && !siting && !city && a.simulationError)" class="empty">
          자료를 불러오지 못했습니다.<button class="secondary" @click="a.load">다시 시도</button>
        </div>
        <SearchPanel v-else-if="isMap" @fit="fit" @locate="requestLocation" @pick="pick" @expand="open = true"/>
        <CityPanel v-else-if="city" ref="cityPanel" :c="c" @play="playCity" @back="chooseTab('siting')" @pick="cityPick"
          @zoom="cityZoom" @choose="open=false;dismiss();hideLayers()"/>
        <SitingPanel v-else-if="siting" @city="chooseTab('city')" :p="p" @mode="changePlan" @preview="showPlan" @fit="closePlan"
          @example="showHome(p.example,true)" @back="chooseTab('hourly')"/>
        <HourlyPanel v-else-if="hourly" @city="chooseTab('city')" @siting="chooseTab('siting')" :h="h" @pick="selectDistrict" @preview="routePreview(h.example,false)"
          @simulate="routePreview()" @fit="fitDistrict" @info="info.showModal()"/>
        <DistrictPanel v-else-if="thematic && a.area" :d="d" @pick="selectDistrict" @fit="fitDistrict" @building="inspectDistrict" @info="info.showModal()"/>
        <ResearchPanel v-else-if="a.area" :city-enabled="showHourly" @city="chooseTab('city')" @themes="chooseTab('themes')" @preview="routePreview()" @simulate="chooseTab('sim')" @info="info.showModal()"/>
        <div v-else class="empty">분석 결과를 준비하고 있습니다.</div>
      </aside>
      <section class="geography" :class="{hybrid:hasGlobe, comparing:a.mode === 'split', simulating:playingView,
        'timed-plan':cityPlaying || comparingPlan && p.weighted && p.population?.timed}" aria-label="대피소 지도">
        <AtlasMap ref="map" :disaster="city ? c.disaster : null" :fire="city ? c.hazard : null" :placing="city && !!c.choosing" @place="cityLocation" :shelters="thematic ? d.sites : a.visible" :districts="thematic ? d.layer : null" :district-code="d.selected" @district="selectDistrict" :mode="a.mode" :selected-id="a.selectedId" :focus="a.focus"
          :user-location="a.location" :cells="hourly ? h.cells : a.cells" :closed-ids="city ? (c.result?.disaster?.excludedIds ?? (c.result?.settings.closedId ? [c.result.settings.closedId] : [])) : a.closed" :show-grid="hourly ? !!h.result : a.gridVisible"
          :show-network="network" @network-error="disableNetwork"
          :imagery="imagery" :globe-imagery="globeImagery" @imagery-error="fallbackMap"
          :native-url="nativeUrl" :use-native="useNative" @native-state="nativeState = $event"
          :building-url="buildingUrl" :show-buildings="showBuildings" :active-building="building"
          :homes="siting ? p.homes : null" :active-home-id="home?.id ?? (siting ? p.buildingId : null)" @home="showHome" @roof="roof=$event"
          @building="showBuilding" @building-state="buildingState = $event"
          :movements="city ? c.playback.dots : siting ? p.movements : hourly ? h.movements : a.movements" :tracks="city ? c.tracks : siting ? p.tracks : hourly ? h.tracks : a.tracks"
          :show-shelters="city || siting || a.pinsVisible" @view="a.view = $event" @select="onPin" @stack="showStack" @cell="showCell"
          @error="a.mode = '2d'; notify($event)"/>
        <div v-if="city && c.status==='loading'" class="floating city-place" role="status">경로와 입지를 계산하고 있습니다.</div>
        <button v-else-if="city && c.choosing" class="floating city-place" @click="c.choosing='';open=true">
          지도에서 {{c.choosing==='event'?'재난 시작':c.choosing==='fire'?hazardNames[c.placingKind]:'후보'}} 위치 선택 · 취소 <X :size="15"/>
        </button>
        <div class="map-top">
          <div class="mode-control floating">
            <button :aria-pressed="a.mode === '2d'" @click="a.mode = '2d'"><MapIcon/>2D</button>
            <button :aria-pressed="a.mode === '3d'" @click="a.mode = '3d'"><Box/>3D</button>
            <button class="split-mode" :aria-pressed="a.mode === 'split'" title="2D와 3D 나란히 보기" @click="a.mode = 'split'"><Columns2/>2D+3D</button>
          </div>
          <button class="layers-btn floating" aria-label="레이어" @click.stop="layers = !layers" :aria-expanded="layers"><Layers/>레이어</button>
          <div v-if="layers" class="layer-panel floating" @click.stop>
            <template v-if="tileEndpoint">
              <label v-if="a.mode!=='3d'" class="map-select">2D 배경지도
                <select v-model="basemap">
                  <option v-for="(option,key) in baseMaps" :key="key" :value="key">
                    {{ key === 'osm' ? option.name : '브이월드 ' + option.name }}
                  </option>
                </select>
              </label>
              <label v-if="hasGlobe" class="map-select">3D 배경지도
                <select v-model="globeBasemap">
                  <option v-for="(option,key) in baseMaps" :key="key" :value="key">
                    {{ key === 'osm' ? option.name : '브이월드 ' + option.name }}
                  </option>
                </select>
              </label>
            </template>
            <label class="switch-label"><input type="checkbox" v-model="a.pinsVisible">대피소 위치</label>
            <label v-if="buildingUrl && hasGlobe" class="switch-label"><input type="checkbox" v-model="showBuildings">브이월드 건물</label>
            <label v-if="hasGlobe && nativeUrl" class="switch-label"><input type="checkbox" v-model="useNative">브이월드 3D 지형·모형</label>
            <small v-if="hasGlobe && nativeUrl && !useNative">평면에 지상 층수로 추정한 건물을 표시합니다.</small>
            <div v-if="hasGlobe" class="tilt-options">
              <b>3D 시점</b>
              <button @click="map.orient(null,30)">낮게</button>
              <button @click="map.orient(null,47)">기본</button>
              <button @click="map.orient(null,80)">위에서</button>
            </div>
            <label v-if="playingView && !routeView && !siting && !city" class="switch-label"><input type="checkbox" v-model="a.showMovements">배정 경로와 이동 그룹</label>
            <label v-if="!isMap && !thematic" class="switch-label"><input type="checkbox" v-model="a.gridVisible" @change="network = false; cell = null">모의 인구 격자</label>
            <label v-if="!thematic" class="switch-label"><input type="checkbox" v-model="network" @change="a.gridVisible = !network; cell = null">기존 거리 계산 근거</label>
            <small v-if="!thematic">기존 GeoServer 격자는 종전 거리 모형을 비교하는 자료입니다. 현재 도로 배정 결과는 모의 인구 격자에서 확인하세요.</small>
          </div>
        </div>
        <div v-if="hasGlobe" class="camera-controls floating" role="group" aria-label="3D 시점 조절">
          <button v-if="buildingUrl" class="nearby" @click="nearby"><Building2/>건물 확대</button>
          <button title="왼쪽으로 30도 회전" aria-label="왼쪽으로 30도 회전" @click="map.orient(-30)"><RotateCcw/></button>
          <button title="오른쪽으로 30도 회전" aria-label="오른쪽으로 30도 회전" @click="map.orient(30)"><RotateCw/></button>
          <button title="3D 기본 시점" aria-label="3D 기본 시점" @click="map.orient(0,47)"><Axis3d/></button>
        </div>
        <div class="toolbox">
          <button class="floating" title="내 위치로 이동" aria-label="내 위치로 이동" @click="requestLocation">
            <LoaderCircle v-if="locating" class="spinner"/><LocateFixed v-else/>
          </button>
          <button class="floating" title="검색 결과 전체 보기" aria-label="검색 결과 전체 보기" @click="thematic ? fitDistrict() : map.fitRegion()"><Maximize/></button>
          <div class="zoom floating">
            <button aria-label="확대" :disabled="a.view.zoom>=18.9999" :title="a.view.zoom>=18.9999 ? '최대 확대' : '확대'" @click="map.zoomBy(1)"><Plus/></button>
            <button aria-label="축소" :disabled="a.view.zoom<=3.0001" title="축소" @click="map.zoomBy(-1)"><Minus/></button>
          </div>
          <button class="floating" aria-label="북쪽으로 정렬" title="북쪽으로 정렬" @click="map.resetNorth()"><Navigation class="north"/></button>
        </div>
        <div class="map-badges">
          <span v-if="isMap" class="floating"><MapPin :size="17"/>전국 민방위 대피시설 <b>{{ num(a.shelters.length) }}곳</b></span>
          <span v-else-if="thematic && d.layer" class="floating"><MapPinned :size="16"/>{{d.current?.name || d.scope}} <b>{{hourly && !h.research && h.counts ? h.hour+'시 ' : ''}}{{d.layer.meta.title}}</b></span>
          <span v-else-if="!thematic && a.area" class="floating"><Route :size="17"/>{{a.area.name}} <b>연구용 모의 인구</b></span>
          <button v-if="a.location" class="floating" @click="a.location = null"><Crosshair :size="15"/>내 위치 해제 <X :size="14"/></button>
        </div>
        <div v-if="detail" class="detail floating" :class="{'building-info':building}">
          <button class="close-btn" @click="dismiss" aria-label="상세 닫기"><X/></button>
          <template v-if="a.selected">
            <div class="eyebrow">{{a.selected.virtual ? '시뮬레이션 후보지' : '민방위 대피시설'}}</div>
            <h2>{{a.selected.name}}</h2>
            <p>{{a.selected.address}}</p>
            <div class="attributes">
              <span v-if="!a.selected.virtual"><Building2/>{{ground(a.selected)}}</span>
              <span><Users/>{{a.selected.capacity ? '정원 ' + num(a.selected.capacity) + '명' : '정원 미확인'}}</span>
              <span v-if="a.location" class="distance"><MapPin/>직선 {{km(distance(a.location,a.selected))}}</span>
            </div>
            <div v-if="!isMap && !thematic && a.result" class="allocation">
              {{a.closed.includes(a.selected.id) ? '폐쇄를 가정한 시설' : '예상 배정 ' + num((a.tab === 'sim' ? a.result : a.reference).occupancy.get(a.selected.id) || 0) + '명'}}
            </div>
            <div v-if="!a.selected.virtual" class="action-row">
              <button v-if="buildingUrl" class="secondary" @click="nearby"><Box :size="15"/>주변 3D</button>
              <button class="secondary" @click="copyAddress"><component :is="copied ? Check : Copy" :size="15"/>{{copied ? '복사 완료' : '주소 복사'}}</button>
              <button v-if="a.tab === 'sim'" class="secondary" @click="toggleClosed">{{ a.closed.length && a.closed[0] === a.selected.id ? '폐쇄 해제' : '폐쇄 가정' }}</button>
            </div>
            <small v-if="!a.selected.virtual">등록 정원은 실시간 잔여 인원이 아닙니다.</small>
          </template>
          <HomePanel v-else-if="home" :home="home" :p="p" :globe="hasGlobe" :roof="roof?.id===home.id ? roof : null"
            @play="showPlan(home.id)" @zoom="showHome(home,true)" />
          <BuildingPanel v-else-if="building" :building="building" :rows="d.rows" :observed="hourly ? h.result : null" @center="nearby" @site="nearestSite"/>
          <template v-else-if="cell">
            <div class="eyebrow">500m 격자 · {{hourly ? h.hour+'시 집계' : '모의 인구'}}</div>
            <h2>{{replay ? a.minute : a.config.minutes}}분 경과</h2>
            <p>{{hourly ? '집계된' : '가정한'}} {{num(cell.population)}}명 중 {{num(cell.arrived)}}명 도착</p>
            <b>이동 중 {{num(cell.travelling)}}명 · 미배정 {{num(cell.unassigned)}}명</b>
            <button v-for="r in replay ? cell.routes : []" :key="r.id" class="stacked" @click="routePreview(r)">
              <Route :size="15"/> {{num(r.people)}}명 · {{km(r.meters)}} · {{r.minutes}}분 경로 재생
            </button>
          </template>
          <template v-else>
            <h2>이 위치의 시설 {{stack.length}}곳</h2>
            <button v-for="s in stack" :key="s.id" class="stacked" @click="pick(s)">{{s.name}}</button>
          </template>
        </div>
        <div v-if="!isMap && !thematic && a.gridVisible" :class="['legend','floating',{raised: a.tab === 'sim'}]">
          <b>{{a.tab === 'sim' ? '미도착' : '미배정'}} 비율</b>
          <span>0%</span><i v-for="c in GRID_COLORS" :key="c" :style="{background: c}"></i><span>100%</span>
        </div>
        <div v-if="siting && p.layer?.metric==='heat' && a.mode!=='3d'" class="legend floating plan-key">
          <b>미배정 추정 인구</b><span>적음</span><i class="gradient" :style="{background:'linear-gradient(to right,'+heatColors.join(',')+')'}"></i><span>많음</span>
        </div>
        <div v-else-if="siting && p.result" :class="['legend','floating','plan-key',{raised:comparingPlan}]">
          <span v-if="a.mode!=='3d'"><i :style="{background:planColors.zero}"></i>{{p.weighted?'배정 없음':'연결 없음'}}</span>
          <span v-if="a.mode!=='3d'"><i :style="{background:planColors.served}"></i>{{p.weighted?'배정 있음':'연결 있음'}}</span>
          <span v-if="p.weighted && a.mode!=='3d'"><i :style="{background:noData}"></i>미집계</span>
          <span v-if="a.mode!=='3d' && p.after"><i :style="{background:planColors.gain}"></i>개선</span>
          <span v-if="p.after"><i style="background:#6343ac"></i>후보</span>
          <span v-if="!p.after && comparingPlan"><i style="background:#985016"></i>{{p.weighted?'미배정':'시간 내 경로 없음'}}</span>
          <span v-if="a.mode==='3d' && !p.after && !comparingPlan">설치 전 · 10분 기준</span>
        </div>
        <div v-else-if="city && c.disaster && c.status==='ready'" :class="['legend','floating','thematic-key','disaster-key',{raised:cityPlaying}]">
          <div><b>연구 가정</b><template v-for="l in c.disaster.layers" :key="l.kind">
            <i :style="{background:disasterColors[l.kind]}"></i><span>{{risks[l.kind]}}{{c.disaster.seconds<l.start?' 대기':''}}</span>
          </template></div>
          <div>진할수록 강함 · 점선은 최종 범위{{c.disaster.layers.length>1?' · 빗금은 중첩':''}}</div>
          <div v-if="d.layer?.activity">{{d.layer.meta.title}} · 명
            <span v-for="b in d.layer.buckets" :key="b.label" :style="{borderTop:'4px solid '+b.color}">{{b.label}}</span>
          </div>
          <div v-else-if="d.layer && a.mode!=='3d' && !cityPlaying" class="breaks">
            <span v-for="b in d.layer.buckets" :key="b.min"><i :style="{background:b.color}"></i>{{b.label}}</span>
            <span>100%</span>
          </div>
        </div>
        <div v-else-if="city && d.layer?.activity && d.status==='ready'" :class="['legend','floating','thematic-key','activity-key',{raised:cityPlaying}]">
          <div><b>{{d.layer.meta.title}}</b>단위 · 명</div>
          <div v-if="d.layer.hot.length" class="breaks"><span v-for="step in d.layer.buckets" :key="step.label"><i :style="{background:step.color}"></i>{{step.label}}</span></div>
          <div v-else>해당 구역에 표시할 값 없음</div>
        </div>
        <div v-else-if="!cityPlaying && thematic && d.status==='ready' && d.layer && a.mode!=='3d'" :class="['legend','floating','thematic-key',{raised:playingView}]">
          <div><b>{{d.layer.meta.title}}</b><span v-if="d.metric!=='heat'">{{d.layer.meta.unit}}</span><span v-else>상대 밀도</span>
            <span class="empty-swatch"><i :style="{background:noData}"></i>자료 없음</span></div>
          <template v-if="d.metric==='heat'">
            <div v-if="d.layer.hot.length">낮음<i class="gradient" :style="{background:'linear-gradient(to right,'+heatColors.join(',')+')'}"></i>높음</div>
            <div v-else-if="hourly && h.research">{{h.access.sum.n ? '단일 연결 격자 없음' : '격자 중심 없음'}}</div>
            <div v-else-if="hourly">{{h.result ? '관측 격자 0명' : '선택 범위 관측값 없음'}}</div>
            <div v-else>표시할 미배정 수요 없음</div>
          </template>
          <div v-else-if="d.layer.ceiling" class="breaks">
            <span v-for="step in d.layer.buckets" :key="step.label ?? step.min"><i :style="{background:step.color}"></i>{{step.label ?? statistic(step.min)}}</span>
            <span>{{statistic(d.layer.ceiling)}}</span>
          </div>
          <div v-else>{{d.layer.areas.some(r=>r.value!=null) ? '범위 내 최댓값 0' : '분석 자료 없음'}}</div>
        </div>
        <button v-if="thematic && !siting && !city && a.mode==='3d'" :class="['legend','floating',{raised:playingView}]" @click="a.mode='split'">2D 주제도 함께 보기</button>
        <div v-if="network" :class="['legend','floating',{raised: a.tab === 'sim'}]">
          <b>거리 계산</b><i style="background:#156e92"></i><span>도로망 근사</span>
          <i style="background:#bf641d"></i><span>직선거리 보정</span>
        </div>
        <div v-if="hasGlobe || showBuildings" class="height-hint" role="status">
          <span v-if="hasGlobe && useNative">{{sourceLabel}}</span>
          <span v-else-if="showBuildings">{{buildingLabel}}</span>
          <button v-if="hasGlobe && useNative && ['error','partial','empty'].includes(nativeState.model)" @click="useNative = false">추정 모형 보기</button>
          <button v-if="showBuildings && ['error','partial'].includes(buildingState.state)" @click="map.retryBuildings()">다시 조회</button>
          <span v-if="hasGlobe && !useNative && showBuildings && buildingState.count">건물 층당 {{METERS_PER_FLOOR}}m 추정</span>
          <span v-if="!city && showBuildings && a.view.zoom>=14 && !building">건물을 눌러 분석</span>
        </div>
        <SitingTimeline v-if="cityPlaying" :p="c" @close="c.stop();c.after=true;c.disaster && !c.current ? focusDisaster(c.result.settings.event) : fitDistrict()"/>
        <SitingTimeline v-else-if="comparingPlan" :p="p" @close="closePlan"/>
        <div v-else-if="routeView" class="timeline floating">
          <button class="play" @click="toggleRoute" :aria-label="h.running ? '경로 일시 정지' : '경로 재생'">
            <component :is="h.running ? Pause : Play" :size="18" fill="currentColor"/>
          </button>
          <div class="progress-box">
            <div><b>{{routeClock(h.progress)}} / {{routeClock(100)}}</b>
              <span>경로 예시 · {{Math.round(h.example.meters*h.progress/100)}}m</span>
            </div>
            <input v-model.number="h.progress" type="range" min="0" max="100" @input="h.running=false" aria-label="경로 진행률">
          </div>
          <button class="icon-btn" aria-label="경로 닫기" @click="h.preview=false"><X :size="17"/></button>
        </div>
        <div v-else-if="playingView && replay" class="timeline floating">
          <button class="play" @click="togglePlay" :aria-label="a.playing ? '일시 정지' : '재생'"><component :is="a.playing ? Pause : Play" :size="18" fill="currentColor"/></button>
          <div class="progress-box">
            <div><b>{{a.minute}}분 / {{a.config.minutes}}분</b><span>이동 {{num(replay.assigned - replay.arrivals[a.minute])}} · 도착 <strong>{{num(replay.arrivals[a.minute])}}</strong>명</span></div>
            <input v-model.number="a.minute" type="range" min="0" :max="a.config.minutes" @input="a.playing = false" aria-label="경과 시간">
          </div>
          <button class="icon-btn" aria-label="처음으로" @click="a.playing = false; a.minute = a.phase = 0"><RotateCcw :size="17"/></button>
        </div>
        <div v-if="message" role="status" class="notice">{{message}}</div>
      </section>
    </main>

    <dialog ref="info" aria-labelledby="about-heading" @click.self="info.close()">
      <article>
        <button class="close-btn" aria-label="이용 안내 닫기" @click="info.close()"><X/></button>
        <div class="eyebrow"><Database :size="16"/>데이터와 분석 방법</div>
        <h2 id="about-heading">대피지도 이용 안내</h2>
        <p>민방위 대피시설의 분포와 접근성을 살펴보는 연구용 서비스입니다. 재난 시에는 관계기관이 제공하는 최신 안내를 우선 확인하세요.</p>
        <h3>어떤 자료인가요?</h3>
        <p>기존 전국 민방위 시설 CSV 17,290건을 사용합니다. 원본의 마지막 갱신 기록은 2026년 1월 1일이며 실시간 정보는 제공하지 않습니다. 10만 명을 넘는 정원 64건은 검토 대상으로 표시합니다.</p>
        <a href="https://www.data.go.kr/data/15155067/openapi.do" target="_blank" rel="noopener">행정안전부 민방위대피시설 조회서비스 <ExternalLink :size="14"/></a>
        <h3>천안시 법정구역 주제도</h3>
        <p>국토교통부 브이월드의 법정리와 도심 법정동을 기준으로 집계합니다. 표시는 경계를 단순화했으며 집계는 원래 경계에 포함된 격자 중심과 시설 좌표를 사용합니다. 동남구 경계 밖 15개 격자는 주제도 집계에서 제외합니다. 회색은 자료 없음, 색상 구간은 현재 범위 기준입니다.</p>
        <p>모의 수요와 배정은 출발 격자를, 정원과 시설 수는 대피시설 위치를 기준으로 합니다. 평균 이동 시간은 배정된 인원으로 가중하며 배정자가 없는 경우 계산하지 않습니다. 주제도는 폐쇄·가상 시설을 제외한 기준안입니다. 등록 정원에는 원본의 대규모 수치도 포함합니다.</p>
        <a href="https://www.data.go.kr/data/15059008/openapi.do" target="_blank" rel="noopener">국토교통부 행정구역도 <ExternalLink :size="14"/></a>
        <h3>위치를 어떻게 사용하나요?</h3>
        <p>내 위치 버튼을 누르면 브라우저에서 직선거리를 계산합니다. 위치 좌표를 별도로 저장하지 않습니다. 배경지도를 불러올 때 지도 범위의 타일 번호를 OpenStreetMap 또는 Supabase를 거쳐 브이월드에 전달합니다. 3D 입체모형은 브이월드에서 직접 가져옵니다.</p>
        <h3>2D와 3D 함께 보기</h3>
        <p>2D+3D를 누르면 두 지도의 중심과 확대 단계가 연결됩니다. 대피소와 모의 인구, 이동 그룹은 한 번에 조절할 수 있습니다. 회전은 3D에만 적용되며 레이어에서 보는 각도를 바꿀 수 있습니다.</p>
        <p>천안시 주제도는 <a href="https://www.data.go.kr/data/15059008/openapi.do" target="_blank" rel="noopener">국토교통부 브이월드 법정구역 경계</a>를 사용합니다. 148개 리와 리가 없는 31개 동을 함께 표시합니다. 격자 중심이 구 경계 밖에 있는 15개는 주제도에서 제외합니다. 정원과 시설 수는 시설 위치 기준이며 배정 인원은 출발 격자 기준입니다. 평균 시간은 배정 인원으로 가중합니다.</p>
        <p v-if="buildingUrl">건물 확대를 누르면 선택한 시설 또는 지도 중심 주변을 확대합니다. 브이월드 3D 지도 API의 표고와 입체모형을 불러옵니다. 지역에 따라 건물의 세부 수준이 다르고 2D 도로명주소 외곽선과 다를 수 있습니다. 레이어에서 3D 지형·모형을 끄면 층당 {{METERS_PER_FLOOR}}m를 적용한 추정 모형으로 전환합니다. 표시 높이는 선택한 지점의 모형 표면과 지표의 차이 또는 지상 층수로 추정합니다. 건물 외곽 면적은 수평 투영 면적입니다. 천안 대피소 추가 입지에서는 주거동별 추정 인구와 도로 경사를 반영합니다. 공개 화면은 리별 도착 인원과 공통 도로 구간을 보여 줍니다.</p>
        <template v-if="showHourly">
          <h3>천안시 대피소 접근성</h3>
          <p>천안 연구에서는 같은 구의 대피소 한 곳 이상에 시간 안에 연결되는 격자 중심 수를 전체 격자 중심 수로 나눕니다. 격자 중심이 없는 구역은 회색입니다. 단일 연결 밀도는 한 곳에만 연결된 중심의 분포입니다. 인구와 시설 정원은 반영하지 않습니다.</p>
          <h3>시간대별 관측 자료가 있는 경우</h3>
          <p>관측 화면에서는 한국 시각 기준으로 선택한 시간의 500m 격자별 인구를 합산합니다. 빈칸은 미관측으로 제외하고 0명은 관측 격자에 포함합니다. 유동인구 화면이 열려 있을 때 Supabase에서 최신 집계를 확인합니다. 리·동 합계만 있으면 구역별 주제도만 표시합니다.</p>
          <p>히트맵은 선택 범위 내 하루 최대 격자 인구를 기준으로 표시합니다. 도로 배정은 집계된 인구가 함께 이동한다고 가정합니다. </p>
        </template>
        <h3>격자 색상과 모의실험</h3>
        <p>레이어에서 기존 거리 계산 근거를 켜면 이전 모형에서 천안·아산 격자별로 이동 비용이 가장 낮은 시설까지의 거리 산출 방식을 볼 수 있습니다. 파랑은 도로망 근사, 주황은 직선거리의 1.3배입니다. 폐쇄와 후보 추가 전의 자료를 GeoServer에서 미리 그렸습니다.</p>
        <p>2025년 500m 격자에 가상 인구를 배치하고 선택한 주의 통신 모바일 시군구 관외 유입·유출 건수 비율을 적용합니다. 반복 이동이 포함되므로 실제 체류 인구로 해석할 수 없습니다. 천안 두 구와 아산의 시설 인근만 계산하며 권역을 넘는 이동은 제외합니다.</p>
        <p>국토교통부 표준노드링크(2026년 12월 1일)에서 일반 구간을 선별해 양방향 최단거리를 구합니다. 격자 중심과 대피소를 각각 250m 이내 도로에 연결하고, 연결 거리를 포함해 제한 시간 안에 갈 수 있는 시설에 배정합니다. 단절 구간은 미배정합니다. 최대 배정은 배정 인원을 최대로 하고, Huff는 정원이 크고 가까운 시설을 먼저 선택합니다. 입구 대기나 도로 혼잡은 포함하지 않습니다.</p>
        <p>지도 색은 남은 인원의 비율입니다. 25% 미만은 녹청, 50% 미만은 노랑, 75% 미만은 주황, 그 이상은 빨강입니다. 격자를 누르면 인원수를 볼 수 있습니다. 재생 중 청록색 점은 배정된 그룹의 이동 진척을 나타냅니다. 실선은 도로 형상, 주황색 점선은 도로까지의 추정 연결입니다. 차량용 도로 자료여서 보도와 횡단보도, 실제 통행 가능 여부는 확인할 수 없습니다.</p>
        <p>가상 후보지는 10분 기준 접근 취약 격자를 유전 알고리즘으로 탐색한 결과입니다. 실제 대피시설이나 입지 적합성을 확인한 장소가 아닙니다.</p>
      </article>
    </dialog>
  </div>
</template>
