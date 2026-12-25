// 조회 비용과 범위를 고정한다. 국내 확대 단계 16에서 한 타일은 약 0.25km²다.
export function buildingBounds(path) {
  const match = /^\/(?:functions\/v1\/)?atlas-buildings\/16\/(\d{5})\/(\d{5})$/.exec(path)
  if (!match) return null
  const x = Number(match[1]), y = Number(match[2])
  const lon = col => col / 65536 * 360 - 180
  const lat = row => Math.atan(Math.sinh(Math.PI * (1 - row / 32768))) * 180 / Math.PI
  const box = [lon(x), lat(y+1), lon(x+1), lat(y)]
  if (box[0] >= 133 || box[1] >= 40 || box[2] <= 123 || box[3] <= 32) return null
  return box.map(value => +value.toFixed(7))
}

function footprint(geometry, [west,south,east,north]) {
  const shapes = geometry?.type === 'Polygon' ? [geometry.coordinates] :
    geometry?.type === 'MultiPolygon' ? geometry.coordinates : null
  if (!Array.isArray(shapes) || !shapes.length) return null
  let count = 0
  const polygons = []
  for (const shape of shapes) {
    if (!Array.isArray(shape) || !shape.length) return null
    const rings = []
    for (const ring of shape) {
      if (!Array.isArray(ring) || ring.length < 4 || (count += ring.length) > 5000) return null
      const coords = []
      for (const xy of ring) {
        // 경계에 걸친 건물은 잘라내지 않는다. 동일 관리번호는 지도에서 한 번만 그린다.
        if (!Array.isArray(xy)) return null
        const [x,y] = xy
        if (!Number.isFinite(x) || !Number.isFinite(y) || x < west-.03 || x > east+.03 ||
            y < south-.03 || y > north+.03) return null
        coords.push([+x.toFixed(7), +y.toFixed(7)])
      }
      if (coords[0][0] !== coords.at(-1)[0] || coords[0][1] !== coords.at(-1)[1]) return null
      rings.push(coords)
    }
    polygons.push(rings)
  }
  return polygons
}

function projectFeature(feature, bounds) {
  const p = feature?.properties
  const id = p?.bd_mgt_sn || feature?.id
  if (!p || typeof id !== 'string' || !/^[\w.-]{1,64}$/.test(id)) return null
  const polygons = footprint(feature.geometry, bounds)
  if (!polygons) return null
  const n = Number(p.gro_flo_co)
  const floors = Number.isInteger(n) && n > 0 && n <= 200 ? n : null
  // 도로명주소의 공개 건물 항목만 노출한다. 주소 부가정보와 상세 호수는 전달하지 않는다.
  const clean = value => typeof value==='string' || Number.isFinite(value)
    ? String(value).replace(/s+/g,' ').trim().slice(0,70) : ''
  const join = values => [...new Set(values.map(clean).filter(Boolean))].join(' ')
  const name = join([p.buld_nm,p.buld_nm_dc]).slice(0,90)
  const district = clean(p.sigungu)
  const gu = clean(p.gu)
  const address = clean(p.rd_nm) && join([p.sido,district,district.endsWith(gu) ? '' : gu,p.rd_nm,p.buld_no])
  return {id, floors, name, polygons, ...(address ? {address} : {})}
}

export async function serveBuildings(request, key, allowed, get = fetch, registeredDomain = allowed) {
  const origin = request.headers.get('origin')
  if (!allowed || origin !== allowed) return new Response(null, {status:403})
  const headers = {
    'Access-Control-Allow-Origin':origin, 'Access-Control-Allow-Methods':'GET, OPTIONS',
    'Vary':'Origin', 'X-Content-Type-Options':'nosniff', 'Cache-Control':'no-store'
  }
  const empty = status => new Response(null, {headers, status})
  if (request.method === 'OPTIONS') return empty(204)
  if (request.method !== 'GET') return empty(405)
  const url = new URL(request.url)
  const bounds = buildingBounds(url.pathname)
  if (!bounds || (url.search && url.search !== '?forceFunctionRegion=ap-northeast-2')) return empty(400)
  if (!key || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(key)) return empty(503)

  // 브이월드 서버 호출의 domain은 발급 시 등록한 서비스 URL이다. 브라우저의 Origin은 CORS에만 쓴다.
  if (!registeredDomain) return empty(503)
  const query = new URLSearchParams({
    service:'data', version:'2.0', request:'GetFeature', data:'LT_C_SPBD', key, domain:registeredDomain,
    format:'json', errorFormat:'json', size:'1000', page:'1', geometry:'true', attribute:'true',
    crs:'EPSG:4326', geomFilter:`BOX(${bounds.join(',')})`
  })
  try {
    const result = await get('https://api.vworld.kr/req/data?' + query, {
      redirect:'error', signal:AbortSignal.timeout(10000)
    })
    if (result.status !== 200 || Number(result.headers.get('content-length')) > 8000000) return empty(502)
    const raw = await result.text()
    if (raw.length > 8000000) return empty(502)
    const {response} = JSON.parse(raw)
    if (response?.status !== 'OK' && response?.status !== 'NOT_FOUND') return empty(502)
    const features = response.status === 'NOT_FOUND' ? [] : response.result?.featureCollection?.features
    if (!Array.isArray(features) || features.length > 1000) return empty(502)
    const buildings = features.map(f => projectFeature(f,bounds)).filter(Boolean)
    if (features.length && !buildings.length) return empty(502)
    const partial = Number(response.record?.total) > features.length || buildings.length !== features.length
    const body = JSON.stringify({buildings, partial})
    if (body.toLowerCase().includes(key.toLowerCase())) return empty(502)
    return new Response(body, {headers:{...headers,'Content-Type':'application/json; charset=utf-8',
      'Cache-Control':'private, max-age=300'}})
  } catch {
    // 원본 URL과 오류 응답에 인증키가 포함될 수 있어 외부로 전달하거나 기록하지 않는다.
    return empty(502)
  }
}
