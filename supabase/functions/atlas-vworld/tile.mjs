// 공개 지도 이미지 전용. 외부 주소, 임의 레이어, 인증 헤더는 전달받지 않는다.
const layers = {Base:'png', Satellite:'jpeg', Hybrid:'png'}

export function parseTile(path) {
  const match = /^\/(?:functions\/v1\/)?atlas-vworld\/(Base|Satellite|Hybrid)\/(\d{1,2})\/(\d{1,6})\/(\d{1,6})$/.exec(path)
  if (!match) return null
  const [,layer,level,column,row] = match
  const z = Number(level), x = Number(column), y = Number(row)
  if (z < 6 || z > 18 || [z,x,y].join('/') !== [level,column,row].join('/')) return null
  const side = 2 ** z
  const col = lon => Math.floor((lon + 180) / 360 * side)
  const line = lat => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * side)
  if (x < col(123) || x > col(133) || y < line(40) || y > line(32)) return null
  return {layer,z,x,y,format:layers[layer]}
}

export async function serveTile(request, key, allowed, get = fetch) {
  const origin = request.headers.get('origin')
  if (!allowed || !origin || origin !== allowed) return new Response(null,{status:403})
  const headers = {
    'Access-Control-Allow-Origin':origin, 'Access-Control-Allow-Methods':'GET, OPTIONS',
    'Vary':'Origin', 'X-Content-Type-Options':'nosniff', 'Cache-Control':'no-store'
  }
  const empty = status => new Response(null,{headers,status})
  if (request.method === 'OPTIONS') return empty(204)
  if (request.method !== 'GET') return empty(405)
  const url = new URL(request.url)
  const tile = parseTile(url.pathname)
  // SDK가 없는 지도 타일 요청은 서울 리전만 지정할 수 있다. 공급자에게 쿼리를 넘기지 않는다.
  if (!tile || (url.search && url.search !== '?forceFunctionRegion=ap-northeast-2')) return empty(400)
  if (!key || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(key)) return empty(503)
  const {layer,z,x,y,format} = tile
  const source = `https://api.vworld.kr/req/wmts/1.0.0/${key}/${layer}/${z}/${y}/${x}.${format}`
  try {
    const res = await get(source,{redirect:'error',signal:AbortSignal.timeout(7500)})
    const mime = 'image/' + format
    if (res.status !== 200 || res.headers.get('content-type')?.split(';')[0] !== mime ||
        Number(res.headers.get('content-length')) > 1048576) return empty(502)
    const data = new Uint8Array(await res.arrayBuffer())
    const magic = format === 'png' ? [137,80,78,71,13,10,26,10] : [255,216,255]
    if (data.length > 1048576 || !magic.every((v,i) => data[i] === v)) return empty(502)
    return new Response(data,{headers:{...headers,'Content-Type':mime,'Cache-Control':'private, max-age=300'}})
  } catch {
    // 예외에 공급자 키가 포함된 요청 URL이 들어갈 수 있으므로 원문을 기록하지 않는다.
    return empty(502)
  }
}
