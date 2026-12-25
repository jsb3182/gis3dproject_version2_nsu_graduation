// VWorld WebGL 3.0의 서버 인증과 공개 레이어 설정만 사용한다.
// 브라우저에는 SDK 초기화 코드, 발급키나 내부 세션값을 전달하지 않는다.
const map = 'https://map.vworld.kr'
const configUrl = map + '/js/ws3dmap/WS3DRelease3/json/vworld.json'
const layerRoot = 'https://cdn.vworld.kr/TDServer/services/map4/'
const dem = 'https://xdworld.vworld.kr/XDServer/3DData'
const WIDTH = 65
export function demTile(path) {
  const match = /^\/(?:functions\/v1\/)?atlas-vworld3d\/dem\/(\d{1,2})\/(\d{1,6})\/(\d{1,6})$/.exec(path)
  if (!match) return null
  const [z,x,y] = match.slice(1).map(Number)
  if (z < 3 || z > 13 || [z,x,y].join('/') !== match.slice(1).join('/')) return null
  const size = 36 / 2 ** z
  const west = x * size - 180
  const north = 90 - y * size
  if (west >= 133 || west + size <= 123 || north <= 32 || north - size >= 40) return null
  return {z,x,y:5 * 2 ** z - y - 1}
}

async function connect(key, allowed, get) {
  const query = new URLSearchParams({version:'3.0',apiKey:key,domain:allowed})
  const opts = () => ({headers:{Referer:allowed+'/'},redirect:'error',signal:AbortSignal.timeout(8500)})
  const res = await get(map + '/js/webglMapInit.js.do?' + query,opts())
  if (!res.ok || !/vworldIsValid\s*=\s*['"]true['"]/.test(await res.text())) throw Error()
  const params = new URLSearchParams({apiKey:key,output:'json'})
  const [session,config] = await Promise.all([
    get(map + '/dtkmap/selectApiKeyJson.do?' + params,opts()),get(configUrl,opts())
  ])
  if (!session.ok || !config.ok) throw Error()
  const {apiKey} = await session.json()
  const {terrain,mapElements} = await config.json()
  const elevation = terrain?.elevationLayer
  const buildings = mapElements.find(e => e.id === 'facility_build_all' && e.elementType === 'ThreeDTileLayerElement')
  if (typeof apiKey !== 'string' || !apiKey || apiKey.length > 1024 ||
      elevation?.numberOfLevelZeroTilesX !== 10 || elevation?.numberOfLevelZeroTilesY !== 5 ||
      !elevation?.url?.includes('Layer=dem&') || !elevation?.subdomains?.includes('xdworld') ||
      buildings?.options?.url !== layerRoot + 'LoDALL.json') throw Error()
  return {apiKey,buildings:buildings.options.url}
}

export function createService(get = fetch) {
  let cached
  return async function bootstrap(request,key,allowed) {
    if (!allowed || request.headers.get('origin') !== allowed) return new Response(null,{status:403})
    const headers = {'Access-Control-Allow-Origin':allowed,'Access-Control-Allow-Methods':'GET, OPTIONS',
      Vary:'Origin','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}
    const empty = status => new Response(null,{status,headers})
    if (request.method === 'OPTIONS') return empty(204)
    if (request.method !== 'GET') return empty(405)
    const url = new URL(request.url)
    const tile = demTile(url.pathname)
    if ((!tile && !/^\/(?:functions\/v1\/)?atlas-vworld3d\/bootstrap$/.test(url.pathname)) ||
        (url.search && url.search !== '?forceFunctionRegion=ap-northeast-2')) return empty(400)
    if (!key || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(key)) return empty(503)
    try {
      if (!cached || cached.expires < Date.now() || cached.key !== key || cached.origin !== allowed) {
        cached = {key,origin:allowed,expires:Date.now()+180000,ready:connect(key,allowed,get)}
      }
      const {apiKey,buildings} = await cached.ready
      if (!tile) return Response.json({version:'3.0', buildings}, {headers})
      const query = new URLSearchParams({Version:'2.0.0.0',Request:'GetLayer',Layer:'dem',
        Level:String(tile.z), IDX:String(tile.x), IDY:String(tile.y), Key:apiKey})
      const result = await get(dem + '?' + query,{
        headers:{Accept:'application/octet-stream',Referer:allowed+'/'},
        redirect:'error',signal:AbortSignal.timeout(8500)
      })
      if (!result.ok) return empty(502)
      const data = await result.arrayBuffer()
      if (data.byteLength !== WIDTH*WIDTH*4 ||
          !new Float32Array(data).every(v=>Number.isFinite(v) && v >= -12000 && v <= 9000)) return empty(502)
      return new Response(data,{headers:{...headers,'Content-Type':'application/octet-stream','Cache-Control':'private, max-age=1800'}})
    } catch {
      // 공급자 요청 URL 및 응답 본문을 예외나 로그로 전달하지 않는다.
      cached = undefined
      return empty(502)
    }
  }
}
