import { dataRoot } from './endpoints.js'
import { computed, shallowRef, ref, reactive } from 'vue'
import { defineStore } from 'pinia'
import { attachRoads } from './roads.js'
import { BASE, simulate, frame, movementFrame } from './simulation.js'
import { DEFAULT_ZONE, HOME, distance, indexShelters, normalize } from './locations.js'

async function read(name) {
  const response = await fetch(dataRoot + name + '.json')
  if (!response.ok) throw new Error(name)
  return response.json()
}

export const useAtlas = defineStore('atlas', () => {
  const shelters = shallowRef([]), regions = shallowRef({})
  const loading = ref(true), failed = ref(false), simulationError = ref(false)
  const tab = ref('map'), mode = ref('2d'), view = shallowRef(HOME), location = shallowRef(null)
  const province = ref(''), district = ref(''), query = ref(''), onlyBelow = ref(false)
  const zone = ref(DEFAULT_ZONE), config = reactive({...BASE}), minute = ref(BASE.minutes)
  const selectedId = ref(null), focus = shallowRef(null), gridVisible = ref(true)
  const phase = ref(0)
  const pinsVisible = ref(true), playing = ref(false), showMovements = ref(true)
  const provinces = computed(() => [...new Set(shelters.value.map(s => s.province))])
  const districts = computed(() => [...new Set(shelters.value.filter(s => s.province === province.value)
    .map(s => s.district))].sort((a, b) => a.localeCompare(b, 'ko')))
  const filtered = computed(() => {
    const text = normalize(query.value)
    return shelters.value.filter(s => (!text || s.search.includes(text)) &&
      (!province.value || s.province === province.value) && (!district.value || s.district === district.value)
      && (!onlyBelow.value || s.underground))
  })
  const ordered = computed(() => {
    const center = location.value || view.value
    return filtered.value.map(s => ({site: s, meters: distance(center, s)}))
      .sort((a, b) => a.meters - b.meters)
  })
  const groups = computed(() => Object.fromEntries(Object.keys(regions.value).map(key =>
    [key, shelters.value.filter(s => s.region === key)])))
  const area = computed(() => regions.value[zone.value])
  const sites = computed(() => groups.value[zone.value] || [])
  const reference = computed(() => area.value ? simulate(area.value, sites.value, {
    speed: config.speed, minutes: config.minutes, week: config.week,
    demand: config.demand, strategy: config.strategy
  }) : null)
  const result = computed(() => area.value ? simulate(area.value, sites.value, config) : null)
  const visible = computed(() => tab.value === 'map' ? filtered.value :
    ['themes','hourly','siting'].includes(tab.value) ? shelters.value.filter(s=>s.region==='34011'||s.region==='34012') :
    tab.value === 'analysis' ? sites.value : sites.value.concat(result.value?.additions || []))
  const selected = computed(() => selectedId.value && visible.value.find(s => s.id === selectedId.value))
  const cells = computed(() => {
    if (['map','themes','hourly','siting'].includes(tab.value) || !area.value) return []
    if (tab.value === 'analysis') return frame(reference.value, config.minutes)
    return frame(result.value, minute.value)
  })
  const closed = computed(() => tab.value === 'sim' && config.closed ? [config.closed] : [])
  const tracks = computed(() => tab.value === 'sim' && result.value && showMovements.value
    ? result.value.tracks : [])
  const movements = computed(() => tab.value === 'sim' && result.value && showMovements.value
    ? movementFrame(result.value,visible.value,minute.value+phase.value / 10) : [])
  const comparisons = computed(() => Object.entries(regions.value).map(([key, item]) => ({
    key, name: item.name, count: groups.value[key].length,
    stats: simulate(item, groups.value[key], {week: config.week, minutes: config.minutes,
      speed: config.speed, demand: config.demand, strategy: config.strategy})
  })))

  async function load() {
    try {
      loading.value = true
      failed.value = simulationError.value = false
      const data = await read('shelters')
      shelters.value = indexShelters(data)
      loading.value = false
      const [dataSet,roads] = await Promise.all([read('simulation'),read('road-routes')])
      regions.value = attachRoads(dataSet.regions,roads)
    } catch {
      if (loading.value) failed.value = true
      else simulationError.value = true
    } finally {
      loading.value = false
    }
  }
  function resetSearch() {
    query.value = province.value = district.value = ''
    onlyBelow.value = false
    selectedId.value = null
  }
  function select(site) {
    selectedId.value = site?.id || null
    if (site) {
      pinsVisible.value = true
      focus.value = {lon: site.lon, lat: site.lat, zoom: Math.max(view.value.zoom, 16)}
    }
  }
  function resetSim() {
    playing.value = false
    showMovements.value = true
    Object.assign(config, BASE)
    minute.value = BASE.minutes
  }
  return {shelters, regions, loading, failed, simulationError, tab, mode, view, location,
    province, district, query, onlyBelow, zone, config, minute, selectedId, focus, gridVisible, pinsVisible,
    playing, phase, tracks, provinces, districts, filtered, ordered, groups, area, sites, result, reference, visible,
    selected, cells, closed, movements, showMovements, comparisons, load, resetSearch, select, resetSim}
})
