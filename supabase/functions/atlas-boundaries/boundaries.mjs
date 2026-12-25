// 배포 전 경계 자료를 만드는 데 쓴다. 대상은 천안 두 구의 고정 레이어로 한정한다.
const types = {
  gu:['LT_C_ADSIGG_INFO','sig_cd',5],
  town:['LT_C_ADEMD_INFO','emd_cd',8],
  ri:['LT_C_ADRI_INFO','li_cd',10]
}
export async function serveBoundaries(request,key,domain,allowed,get=fetch) {
  const empty = status => new Response(null,{status,headers:{'Cache-Control':'no-store'}})
  if (!allowed || request.headers.get('origin') !== allowed) return empty(403)
  if (request.method !== 'GET') return empty(405)
  const url = new URL(request.url)
  const path = /^\/(?:functions\/v1\/)?atlas-boundaries\/(44131|44133)\/(ri|town|gu)\/([1-9]|1[0-2])$/.exec(url.pathname)
  if (!path || url.search !== '?forceFunctionRegion=ap-northeast-2') return empty(400)
  if (!domain || !key) return empty(503)
  const [,district,level,page] = path
  const [data,field,width] = types[level]
  const attrFilter = level === 'ri' ? field+':like:'+district : level === 'gu' ? field+':=:'+district :
    field+':between:'+district.padEnd(width,'0')+','+district.padEnd(width,'9')
  const query = new URLSearchParams({service:'data',version:'2.0',request:'GetFeature',data,
    format:'json',errorFormat:'json',size:'30',page,attribute:'true',geometry:'true',crs:'EPSG:4326',
    attrFilter,key,domain})
  try {
    const res = await get('https://api.vworld.kr/req/data?'+query,{redirect:'error',signal:AbortSignal.timeout(18000)})
    if (!res.ok || Number(res.headers.get('content-length'))>16000000) return empty(502)
    const raw = await res.text()
    if (raw.length>16000000 || raw.toLowerCase().includes(key.toLowerCase())) return empty(502)
    const {response} = JSON.parse(raw)
    if (response?.status === 'NOT_FOUND') return empty(404)
    if (response?.status !== 'OK') return empty(422)
    const features = response.result.featureCollection.features
    const total = Number(response.record.total)
    if (!Array.isArray(features) || !features.length || features.length>30 || !Number.isInteger(total) || total<features.length || total>360) return empty(413)
    const items = features.map(({properties,geometry})=>{
      const code = String(properties[field] ?? properties.ri_cd)
      const name = properties.full_nm
      if (code.length!==width || !code.startsWith(district) || !/^\d+$/.test(code) ||
          typeof name !== 'string' || !name.includes('천안시') || name.length>80 ||
          !['Polygon','MultiPolygon'].includes(geometry.type)) throw Error()
      return {code,name,polygons:geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates}
    })
    return Response.json({total,items},{headers:{'Cache-Control':'private, max-age=3600','Vary':'Origin'}})
  } catch {
    return empty(502)
  }
}
