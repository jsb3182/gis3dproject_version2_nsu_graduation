// 두 렌더러가 같은 레이어 순서와 범위, 확대 단계를 사용한다.
export const VWorldBounds = [123,32,133,40]
export const baseMaps = {
  street: {name:'일반지도', layers:['Base']},
  aerial: {name:'위성 + 지명', layers:['Satellite','Hybrid']},
  osm: {name:'OpenStreetMap', layers:[]}
}

export function tileBase(env) {
  if (env.VITE_ATLAS_VWORLD !== 'true') return ''
  const url = env.VITE_ATLAS_SUPABASE_URL?.trim()
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)) throw new Error('브이월드 함수 주소를 확인하세요.')
  return url + '/functions/v1/atlas-vworld'
}

export function buildingEndpoint(tiles) {
  return tiles ? tiles.replace(/\/atlas-vworld$/, '/atlas-buildings') : ''
}

export function mapSources(name, endpoint) {
  if (!endpoint || !Object.hasOwn(baseMaps,name)) return []
  // 해외 실행기에서도 국내 타일 서버에 연결하도록 Supabase 처리 리전을 통일한다.
  return baseMaps[name].layers.map(layer => ({
    layer, url: endpoint + '/' + layer + '/{z}/{x}/{y}?forceFunctionRegion=ap-northeast-2', minZoom:6, maxZoom:18
  }))
}
