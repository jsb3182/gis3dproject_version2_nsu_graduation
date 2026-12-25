// 로컬 전용 화면은 공개 가능한 집계와 연결 기준만 읽는다. 파일 경로는 상수로 제한한다.
export const local=/^http:\/\/(?:127\.0\.0\.1|localhost):(?:5173|4173|5397)$/
export function hourlyAPI(grid,roads,population) {
  const {hours,timezone,source}=population
  const stamps=Object.keys(hours).sort()
  const names=Object.keys(grid.codes)
  const coverage=names.map(zone=>({
    zone, district:grid.regions[zone].rows.find(r=>r.code.length===5).name,
    grids:grid.codes[zone].length, connected:roads.regions[zone].filter(r=>r[2].length).length,
    routes:roads.regions[zone].reduce((sum,r)=>sum+r[2].length,0)
  }))
  const manifest={version:1,timezone,source,coverage,stamps,
    status:stamps.length ? 'available' : 'no_observations',size:grid.size,crs:grid.crs}
  return request=>{
    const origin=request.headers.get('origin')
    if(origin && !local.test(origin)) return new Response(null,{status:403})
    const headers={'Vary':'Origin','X-Content-Type-Options':'nosniff',
      'Access-Control-Allow-Methods':'GET, OPTIONS','Cache-Control':'no-cache'}
    if(origin) headers['Access-Control-Allow-Origin']=origin
    const reply=(body,status=200)=>Response.json(body,{headers,status})
    if(request.method==='OPTIONS') return new Response(null,{headers,status:204})
    if(request.method!=='GET') return reply({error:'read_only'},405)
    const url=new URL(request.url)
    if(url.search && url.search!=='?forceFunctionRegion=ap-northeast-2') return reply({error:'query'},400)
    const path=url.pathname.replace(/^\/(?:functions\/v1\/)?atlas-hourly(?=\/|$)/,'')
    if(path==='' || path==='/' || path==='/status') return reply(manifest)
    if(path==='/grid' || path==='/roads'){
      headers['Cache-Control']='public, max-age=300'
      return reply(path==='/grid' ? grid : roads)
    }
    const stamp=/^\/hours\/(\d{4}-\d{2}-\d{2})\/([01]\d|2[0-3])$/.exec(path)
    if(!stamp) return reply({error:'path'},404)
    const key=stamp[1]+'T'+stamp[2]
    if(!Object.hasOwn(hours,key)) return reply({error:'no_observations',stamp:key},404)
    return reply({stamp:key,timezone,counts:hours[key]})
  }
}
