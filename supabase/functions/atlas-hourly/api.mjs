import { atlasOrigin } from '../_shared/atlas-origin.mjs'

// 공간 자료와 인구 집계는 별도 응답으로 제공한다. 미등록·미관측·오류는 모두 수요 계산에서 제외한다.
export const local=/^http:\/\/(?:127\.0\.0\.1|localhost):(?:5173|4173|5397)$/
export function hourlyAPI(grid,roads,readFeed,hosting,siting=null,residents=null,relief=null) {
  const {subcells,...publishedGrid}=grid
  const names=Object.keys(grid.codes)
  const subgrid=subcells ? {size:100,count:subcells.size,perCell:25} : undefined
  const coverage=names.map(zone=>({
    zone, district:grid.regions[zone].rows.find(r=>r.code.length===5).name,
    grids:grid.codes[zone].length, connected:roads.regions[zone].filter(r=>r[2].length).length,
    routes:roads.regions[zone].reduce((sum,r)=>sum+r[2].length,0)
  }))
  const basis={version:1,timezone:'Asia/Seoul',coverage,size:grid.size,crs:grid.crs,subgrid}
  return async request=>{
    const origin=request.headers.get('origin')
    if(origin !== null && !local.test(origin) && !atlasOrigin(request,undefined,hosting)) return new Response(null,{status:403})
    const headers={'Vary':'Origin','X-Content-Type-Options':'nosniff',
      'Access-Control-Allow-Methods':'GET, OPTIONS','Cache-Control':'no-store'}
    if(origin) headers['Access-Control-Allow-Origin']=origin
    const reply=(body,status=200)=>Response.json(body,{headers,status})
    if(request.method==='OPTIONS') return new Response(null,{headers,status:204})
    if(request.method!=='GET') return reply({error:'read_only'},405)
    const url=new URL(request.url)
    if(url.search && url.search!=='?forceFunctionRegion=ap-northeast-2') return reply({error:'query'},400)
    const path=url.pathname.replace(/^\/(?:functions\/v1\/)?atlas-hourly(?=\/|$)/,'')
    // 주민등록 기반 모형을 시간대별 관측 피드에 섞지 않는다.
    const spatial = new Map([['/grid', publishedGrid], ['/roads', roads], ['/siting', siting],
      ['/residents', residents], ['/relief', relief]])
    if(spatial.get(path)){
      headers['Cache-Control']='public, max-age=300'
      return reply(spatial.get(path))
    }
    const stamp=/^\/hours\/(\d{4}-\d{2}-\d{2})\/([01]\d|2[0-3])$/.exec(path)
    if (!stamp && !['','/','/status','/latest'].includes(path)) return reply({error:'path'},404)
    const {hours,unit,state,source,checkedAt,sourceSize=null,incomplete=0}=await readFeed()
    const stamps=Object.keys(hours).sort()
    const manifest={...basis,unit,state,source,checkedAt,stamps,sourceSize,incomplete,
      status:stamps.length ? 'available' : state==='unavailable' ? 'upstream_error' : 'no_observations'}
    if (path==='/latest') return reply({...manifest,hours})
    if (!stamp) return reply(manifest)
    if (state==='unavailable') return reply({error:'upstream_error'},503)
    const key=stamp[1]+'T'+stamp[2]
    if(!Object.hasOwn(hours,key)) return reply({error:'no_observations',stamp:key},404)
    return reply({stamp:key,timezone:basis.timezone,unit,sourceSize,counts:hours[key]})
  }
}
