import { local } from './api.mjs'
import { serveTile } from '../atlas-vworld/tile.mjs'
import { serveBuildings } from '../atlas-buildings/buildings.mjs'
import { createService } from '../atlas-vworld3d/bootstrap.mjs'

// 기존 웹 서비스의 허용 출처는 그대로 두고 로컬 지도 요청만 같은 검증기를 거친다.
export function localMaps(key,registration) {
  const bootstrap=createService()
  return request=>{
    const url=new URL(request.url)
    const match=/^\/(?:functions\/v1\/)?atlas-hourly\/(atlas-vworld3d|atlas-vworld|atlas-buildings)(\/.*)$/.exec(url.pathname)
    if (!match) return null
    const origin=request.headers.get('origin')
    if (!origin || !local.test(origin)) return new Response(null,{status:403})
    url.pathname='/'+match[1]+match[2]
    const input=new Request(url,{method:request.method,headers:{origin}})
    if (match[1]==='atlas-vworld') return serveTile(input,key,origin)
    if (match[1]==='atlas-buildings') return serveBuildings(input,key,origin,fetch,registration)
    return bootstrap(input,key,origin)
  }
}
