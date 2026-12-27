import {VWorldBounds} from './basemap.js'

const SEOUL = '?forceFunctionRegion=ap-northeast-2'
const WIDTH = 65
const MAX_LEVEL = 12

// VWorld 3.0은 위경도 36도 타일 10×5개로 시작한다. Y축 변환은 서버에서 한 번만 한다.
export function inBounds(x,y,level) {
  const step = 36 / 2 ** level
  const west = x*step-180, north = 90-y*step
  const [w,s,e,n] = VWorldBounds
  return west < e && west+step > w && north > s && north-step < n
}

export function elevationProvider(C,endpoint,report) {
  const tilingScheme = new C.GeographicTilingScheme({numberOfLevelZeroTilesX:10,numberOfLevelZeroTilesY:5})
  const error = C.TerrainProvider.getEstimatedLevelZeroGeometricErrorForAHeightmap(tilingScheme.ellipsoid,WIDTH,10)
  function heightmap(buffer,mask=15) {
    return new C.HeightmapTerrainData({buffer,width:WIDTH,height:WIDTH,childTileMask:mask})
  }
  return {
    tilingScheme, errorEvent:new C.Event(), hasWaterMask:false, hasVertexNormals:false,
    getLevelMaximumGeometricError:level=>error / 2 ** level,
    getTileDataAvailable:(x,y,z)=>z<=MAX_LEVEL && (z < 3 || inBounds(x,y,z)),
    loadTileDataAvailability:()=>undefined,
    requestTileGeometry(x,y,z,request) {
      if (z < 5 || !inBounds(x,y,z)) return Promise.resolve(heightmap(new Float32Array(WIDTH*WIDTH)))
      const job = C.Resource.fetchArrayBuffer({url:`${endpoint}/dem/${z}/${x}/${y}${SEOUL}`,request})
      if (!job) return undefined
      return job.then(data=>{
        if (data?.byteLength !== WIDTH*WIDTH*4) throw Error('표고 응답 크기 오류')
        report(true)
        return heightmap(new Float32Array(data), z < MAX_LEVEL ? 15 : 0)
      }).catch(error=>{
        if (!request?.cancelled) report(false)
        // Cesium이 상위 타일의 높이를 보간하도록 한다.
        throw error
      })
    }
  }
}

// scene.sampleHeight는 경로, 점, 강조 도형까지 읽을 수 있다. 브이월드 건물 타일의
// 삼각망에 직접 교차한 표면과 같은 위치의 지형을 각각 구한다.
export function meshHeight(tiles,scene,position) {
  try {
    if (!tiles?.show || typeof tiles.getHeight!=='function') return null
    const ground = scene.globe.getHeight(position)
    if (!Number.isFinite(ground)) return null
    const surface = tiles.getHeight(position,scene)
    const height = surface-ground
    return Number.isFinite(surface) && height>1.5 && height<650 ? Math.round(height*10)/10 : null
  } catch {
    return null
  }
}

export function nativeLayers(C,scene,endpoint,onState,onSurface) {
  let model, enabled = false, visible = false, revision = 0, failures = 0
  const state = {terrain:'off',model:'off'}
  function status(part,value) {
    if (state[part] === value) return
    state[part] = value
    onState({...state})
  }
  function show(buildings) {
    visible = buildings
    if (model && model.show !== buildings) {
      model.show = buildings
      scene.requestRender()
    }
  }
  function clear() {
    revision++
    if (model) scene.primitives.remove(model)
    model = undefined
    failures = 0
  }
  async function start() {
    const attempt = ++revision
    const current = () => attempt === revision && !scene.isDestroyed()
    status('terrain','loading')
    status('model','loading')
    try {
      const res = await fetch(endpoint + '/bootstrap' + SEOUL,{signal:AbortSignal.timeout(16000)})
      if (!res.ok) throw Error()
      const {version,buildings} = await res.json()
      if (!current()) return
      if (version !== '3.0' || buildings !== 'https://cdn.vworld.kr/TDServer/services/map4/LoDALL.json') throw Error()
      scene.terrainProvider = elevationProvider(C,endpoint,ok=>{
        if (!current()) return
        if (ok) {
          if (state.terrain === 'loading') status('terrain','ready')
          onSurface()
        } else if (++failures >= 3) status('terrain','partial')
      })
      scene.requestRender()
      const tiles = await C.Cesium3DTileset.fromUrl(buildings,{
        maximumScreenSpaceError:12,cacheBytes:64*1024*1024,maximumCacheOverflowBytes:32*1024*1024,
        dynamicScreenSpaceError:true,skipLevelOfDetail:false,show:visible
      })
      if (!current()) { tiles.destroy(); return }
      tiles.show = visible
      model = scene.primitives.add(tiles)
      model.tileVisible.addEventListener(tile=>{
        if (tile.content?.trianglesLength > 0) status('model','ready')
      })
      model.tileFailed.addEventListener(()=>{ if (state.model !== 'ready') status('model','partial') })
      model.allTilesLoaded.addEventListener(()=>{
        if (visible && state.model === 'loading') status('model','empty')
      })
      scene.requestRender()
    } catch {
      if (!current()) return
      if (!scene.terrainProvider || scene.terrainProvider instanceof C.EllipsoidTerrainProvider) status('terrain','error')
      status('model','error')
    }
  }
  return {
    update(use,buildings) {
      show(buildings)
      if (enabled === use) return
      enabled = use
      if (enabled) start()
      else {
        clear()
        scene.terrainProvider = new C.EllipsoidTerrainProvider()
        status('terrain','off')
        status('model','off')
        onSurface()
      }
    },
    roof(home) {
      if (!enabled || !visible || state.terrain==='error' || state.model==='error') return null
      // undefined는 현재 화면의 로딩이 끝나기 전, null은 판독할 수 없는 경우다.
      if (!model?.tilesLoaded || !scene.globe.tilesLoaded || state.terrain==='loading') return undefined
      if (state.terrain!=='ready' || state.model!=='ready') return null
      return meshHeight(model,scene,C.Cartographic.fromDegrees(home.lon,home.lat))
    },
    owns(picked) { return !!model && (picked?.tileset === model || picked?.primitive === model) },
    destroy:clear
  }
}
