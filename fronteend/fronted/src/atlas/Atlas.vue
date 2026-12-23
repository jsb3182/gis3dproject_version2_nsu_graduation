<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { BarChart3, Map as MapIcon, Route, Info, LocateFixed, Layers, Minus, Plus, Maximize, X,
  Building2, Users, Copy, Check, Play, Pause, RotateCcw, ChevronUp, ChevronDown, Box, MapPin, Navigation,
  Crosshair, ExternalLink, Database, LoaderCircle, MessageSquareText, UserRound } from '@lucide/vue'
import { useAtlas } from './store.js'
import { km, num, distance, ground, HOME } from './locations.js'
import { GRID_COLORS } from './map/atlasData.js'
import { baseMaps, mapSources, tileBase } from './map/basemap.js'
import AtlasMap from './map/AtlasMap.vue'
import SearchPanel from './SearchPanel.vue'
import ResearchPanel from './ResearchPanel.vue'
import Community from './Community.vue'
import { communityMode, emailReturn } from '../api/community.js'

const community = ref(), member = shallowRef(null)
const tileEndpoint = tileBase({
  VITE_ATLAS_VWORLD:import.meta.env.VITE_ATLAS_VWORLD,
  VITE_ATLAS_SUPABASE_URL:import.meta.env.VITE_ATLAS_SUPABASE_URL
})
const basemap = ref(tileEndpoint ? 'street' : 'osm')
const imagery = computed(() => mapSources(basemap.value, tileEndpoint))
function fallbackMap() {
  if (basemap.value === 'osm') return
  basemap.value = 'osm'
  notify('브이월드 연결이 지연돼 OpenStreetMap으로 전환했습니다. 레이어에서 다시 선택할 수 있습니다.')
}
const provider = communityMode({
  DEV:import.meta.env.DEV,
  VITE_ATLAS_SPRING:import.meta.env.VITE_ATLAS_SPRING,
  VITE_ATLAS_SUPABASE_URL:import.meta.env.VITE_ATLAS_SUPABASE_URL,
  VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY:import.meta.env.VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY
})

const confirmation = provider === 'supabase' && emailReturn(location)
if (confirmation) history.replaceState(null, '', location.pathname)

const a = useAtlas()
const tabs = [{id: 'map', title: '지도 탐색', icon: MapIcon}, {id: 'analysis', title: '지역 분석', icon: BarChart3},
  {id: 'sim', title: '시뮬레이션', icon: Route}]
const map = ref(), info = ref(), message = ref(''), layers = ref(false), open = ref(false), locating = ref(false)
const stack = shallowRef([]), cell = ref(null), copied = ref(false)
const network = ref(false)
const detail = computed(() => a.selected || stack.value.length || cell.value)
const isMap = computed(() => a.tab === 'map')
let noticeTimer, playTimer, copyTimer, searchTimer
function notify(text) {
  message.value = text
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => { message.value = '' }, 4400)
}
function dismiss() {
  a.select(null)
  stack.value = []
  cell.value = null
  copied.value = false
}
function pick(site) {
  dismiss()
  if (site) { a.select(site); open.value = false }
}
function onPin(id) {
  dismiss()
  if (id) { a.selectedId = id; open.value = false }
}
function showCell(value) {
  dismiss()
  cell.value = value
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
function chooseTab(id, update = true, fitArea = true) {
  if (!tabs.some(t => t.id === id)) id = 'map'
  if (update && location.hash !== '#' + id) history.pushState(null, '', '#' + id)
  if (id === a.tab) { dismiss(); open.value = true; return }
  a.playing = false
  a.minute = a.config.minutes
  hideLayers()
  dismiss()
  network.value = false
  a.tab = id
  a.pinsVisible = a.gridVisible = true
  if (fitArea) fit()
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
    if (detail.value) dismiss()
    else if (layers.value) hideLayers()
    else open.value = false
  }
}
watch(() => a.playing, active => {
  clearInterval(playTimer)
  if (active) playTimer = setInterval(() => {
    a.minute = Math.min(a.config.minutes, a.minute + 1)
    if (a.minute === a.config.minutes) a.playing = false
  }, 700)
})
watch(() => a.config, () => { cell.value = null }, {deep: true})
watch(() => a.minute, () => { cell.value = null })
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
  if (confirmation) {
    community.value.open('login',confirmation === 'invalid'
      ? '인증 링크가 만료됐거나 사용할 수 없습니다. 가입한 이메일을 입력하고 인증 메일을 다시 받아 주세요.'
      : '이메일 확인 링크로 돌아왔습니다. 가입한 이메일로 로그인해 주세요.')
  } else if (location.hash) restoreTab()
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
        <button v-for="t in tabs" :key="t.id" @click="chooseTab(t.id)" :aria-current="a.tab === t.id ? 'page' : undefined">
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
          <span></span>{{open ? '지도 보기' : isMap ? '검색 및 목록' : '분석 조건과 결과'}}
          <component :is="open ? ChevronDown : ChevronUp" :size="15"/>
        </button>
        <div v-if="a.loading" class="empty"><LoaderCircle class="spinner"/>시설 정보를 불러오는 중입니다.</div>
        <div v-else-if="a.failed || (!isMap && a.simulationError)" class="empty">
          자료를 불러오지 못했습니다.<button class="secondary" @click="a.load">다시 시도</button>
        </div>
        <SearchPanel v-else-if="isMap" @fit="fit" @locate="requestLocation" @pick="pick" @expand="open = true"/>
        <ResearchPanel v-else-if="a.area" @simulate="chooseTab('sim')" @info="info.showModal()"/>
        <div v-else class="empty">분석 결과를 준비하고 있습니다.</div>
      </aside>
      <section class="geography" aria-label="대피소 지도">
        <AtlasMap ref="map" :shelters="a.visible" :mode="a.mode" :selected-id="a.selectedId" :focus="a.focus"
          :user-location="a.location" :cells="a.cells" :closed-ids="a.closed" :show-grid="a.gridVisible"
          :show-network="network" @network-error="disableNetwork"
          :imagery="imagery" @imagery-error="fallbackMap"
          :movements="a.movements"
          :show-shelters="a.pinsVisible" @view="a.view = $event" @select="onPin" @stack="showStack" @cell="showCell"
          @error="a.mode = '2d'; notify($event)"/>
        <div class="map-top">
          <div class="mode-control floating">
            <button :aria-pressed="a.mode === '2d'" @click="a.mode = '2d'"><MapIcon/>2D</button>
            <button :aria-pressed="a.mode === '3d'" @click="a.mode = '3d'"><Box/>3D</button>
          </div>
          <button class="layers-btn floating" aria-label="레이어" @click.stop="layers = !layers" :aria-expanded="layers"><Layers/>레이어</button>
          <div v-if="layers" class="layer-panel floating" @click.stop>
            <template v-if="tileEndpoint">
              <label class="map-select">배경지도
                <select v-model="basemap">
                  <option v-for="(option,key) in baseMaps" :key="key" :value="key">
                    {{ key === 'osm' ? option.name : '브이월드 ' + option.name }}
                  </option>
                </select>
              </label>
            </template>
            <label class="switch-label"><input type="checkbox" v-model="a.pinsVisible">대피소 위치</label>
            <label v-if="a.tab === 'sim'" class="switch-label"><input type="checkbox" v-model="a.showMovements">이동 중인 그룹</label>
            <label v-if="!isMap" class="switch-label"><input type="checkbox" v-model="a.gridVisible" @change="network = false; cell = null">모의 인구 격자</label>
            <label class="switch-label"><input type="checkbox" v-model="network" @change="a.gridVisible = !network; cell = null">거리 계산 근거</label>
            <small>천안·아산의 3개 분석 권역 전체를 표시합니다. 시설 폐쇄와 후보 추가 전의 기준입니다.</small>
          </div>
        </div>
        <div class="toolbox">
          <button class="floating" title="내 위치로 이동" aria-label="내 위치로 이동" @click="requestLocation">
            <LoaderCircle v-if="locating" class="spinner"/><LocateFixed v-else/>
          </button>
          <button class="floating" title="검색 결과 전체 보기" aria-label="검색 결과 전체 보기" @click="map.fitRegion()"><Maximize/></button>
          <div class="zoom floating">
            <button aria-label="확대" title="확대" @click="map.zoomBy(1)"><Plus/></button>
            <button aria-label="축소" title="축소" @click="map.zoomBy(-1)"><Minus/></button>
          </div>
          <button class="floating" aria-label="북쪽으로 정렬" title="북쪽으로 정렬" @click="map.resetNorth()"><Navigation class="north"/></button>
        </div>
        <div class="map-badges">
          <span v-if="isMap" class="floating"><MapPin :size="17"/>전국 민방위 대피시설 <b>{{ num(a.shelters.length) }}곳</b></span>
          <span v-else-if="a.area" class="floating"><Route :size="17"/>{{a.area.name}} <b>연구용 모의 인구</b></span>
          <button v-if="a.location" class="floating" @click="a.location = null"><Crosshair :size="15"/>내 위치 해제 <X :size="14"/></button>
        </div>
        <div v-if="detail" class="detail floating">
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
            <div v-if="!isMap && a.result" class="allocation">
              {{a.closed.includes(a.selected.id) ? '폐쇄를 가정한 시설' : '예상 배정 ' + num((a.tab === 'sim' ? a.result : a.reference).occupancy.get(a.selected.id) || 0) + '명'}}
            </div>
            <div v-if="!a.selected.virtual" class="action-row">
              <button class="secondary" @click="copyAddress"><component :is="copied ? Check : Copy" :size="15"/>{{copied ? '복사 완료' : '주소 복사'}}</button>
              <button v-if="a.tab === 'sim'" class="secondary" @click="toggleClosed">{{ a.closed.length && a.closed[0] === a.selected.id ? '폐쇄 해제' : '폐쇄 가정' }}</button>
            </div>
            <small v-if="!a.selected.virtual">등록 정원은 실시간 잔여 인원이 아닙니다.</small>
          </template>
          <template v-else-if="cell">
            <div class="eyebrow">500m 격자 · 모의 인구</div>
            <h2>{{a.tab === 'sim' ? a.minute : a.config.minutes}}분 경과</h2>
            <p>가정한 {{num(cell.population)}}명 중 {{num(cell.arrived)}}명 도착</p>
            <b>이동 중 {{num(cell.travelling)}}명 · 미배정 {{num(cell.unassigned)}}명</b>
          </template>
          <template v-else>
            <h2>이 위치의 시설 {{stack.length}}곳</h2>
            <button v-for="s in stack" :key="s.id" class="stacked" @click="pick(s)">{{s.name}}</button>
          </template>
        </div>
        <div v-if="!isMap && a.gridVisible" :class="['legend','floating',{raised: a.tab === 'sim'}]">
          <b>{{a.tab === 'sim' ? '미도착' : '미배정'}} 비율</b>
          <span>0%</span><i v-for="c in GRID_COLORS" :key="c" :style="{background: c}"></i><span>100%</span>
        </div>
        <div v-if="network" :class="['legend','floating',{raised: a.tab === 'sim'}]">
          <b>거리 계산</b><i style="background:#156e92"></i><span>도로망 근사</span>
          <i style="background:#bf641d"></i><span>직선거리 보정</span>
        </div>
        <div v-if="a.mode === '3d'" class="height-hint">기둥 높이는 시설 정원의 상대적 크기입니다.</div>
        <div v-if="a.tab === 'sim' && a.result" class="timeline floating">
          <button class="play" @click="togglePlay" :aria-label="a.playing ? '일시 정지' : '재생'"><component :is="a.playing ? Pause : Play" :size="18" fill="currentColor"/></button>
          <div class="progress-box">
            <div><b>{{a.minute}}분 / {{a.config.minutes}}분</b><span>이동 {{num(a.result.assigned - a.result.arrivals[a.minute])}} · 도착 <strong>{{num(a.result.arrivals[a.minute])}}</strong>명</span></div>
            <input v-model.number="a.minute" type="range" min="0" :max="a.config.minutes" @input="a.playing = false" aria-label="경과 시간">
          </div>
          <button class="icon-btn" aria-label="처음으로" @click="a.playing = false; a.minute = 0"><RotateCcw :size="17"/></button>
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
        <h3>위치를 어떻게 사용하나요?</h3>
        <p>내 위치 버튼을 누르면 브라우저에서 직선거리를 계산합니다. 위치 좌표를 별도로 저장하지 않습니다. 배경지도를 불러올 때 표시 영역의 타일 번호를 OpenStreetMap 또는 Supabase를 거쳐 브이월드에 전달합니다.</p>
        <h3>격자 색상과 모의실험</h3>
        <p>레이어에서 거리 계산 근거를 켜면 천안·아산 격자별로 이동 비용이 가장 낮은 시설까지의 거리 산출 방식을 볼 수 있습니다. 파랑은 도로망 근사, 주황은 직선거리의 1.3배입니다. 폐쇄와 후보 추가 전의 자료를 GeoServer에서 미리 그렸습니다.</p>
        <p>2025년 500m 격자에 가상 인구를 배치하고 선택한 주의 통신 모바일 시군구 관외 유입·유출 건수 비율을 적용합니다. 반복 이동이 포함되므로 실제 체류 인구로 해석할 수 없습니다. 천안 두 구와 아산의 시설 인근만 계산하며 권역을 넘는 이동은 제외합니다.</p>
        <p>선택한 시간 내에 연결되는 최대 12개 시설을 대상으로 수용 정원을 지키며 배정합니다. 최대 배정은 배정 인원을 최대로 하고, Huff는 정원이 크고 가까운 시설을 먼저 선택합니다. 입구 대기나 도로 혼잡은 포함하지 않습니다.</p>
        <p>지도 색은 남은 인원의 비율입니다. 25% 미만은 녹청, 50% 미만은 노랑, 75% 미만은 주황, 그 이상은 빨강입니다. 격자를 누르면 인원수를 볼 수 있습니다. 재생 중 청록색 점은 배정된 그룹의 이동 진척을 나타냅니다. 연결선은 실제 보행 경로와 다릅니다.</p>
        <p>가상 후보지는 10분 기준 접근 취약 격자를 유전 알고리즘으로 탐색한 결과입니다. 실제 대피시설이나 입지 적합성을 확인한 장소가 아닙니다. 3D 기둥은 건물의 높이가 아닌 정원을 나타냅니다.</p>
      </article>
    </dialog>
  </div>
</template>
