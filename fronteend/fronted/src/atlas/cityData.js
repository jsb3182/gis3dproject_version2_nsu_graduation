import {STORAGE} from './endpoints.js'

export const cityBase=STORAGE+'v5/'
export async function decodeCity(envelope) {
  if(envelope?.schema!=='city-1' || typeof envelope.gzip!=='string' || envelope.gzip.length>6000000)
    throw Error('연구 자료 버전을 확인하세요.')
  const raw=Uint8Array.from(atob(envelope.gzip),ch=>ch.charCodeAt(0))
  const stream=new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))
  const data=await new Response(stream).json()
  const areas=Object.values(data.areas)
  if(data.version!==1||areas.length!==179||areas.filter(r=>r.people!=null).length!==178||
    data.nodes.length%2||data.links.length%5||data.sites.length!==130||
    data.cells.reduce((s,c)=>s+c.people,0)!==667381||data.cells.reduce((s,c)=>s+c.older,0)!==107663||
    !data.candidates.every(c=>data.areas[c.code] && ['priority','review','exclude'].includes(c.land.status)))
    throw Error('법정구역 또는 보행망 자료가 다릅니다.')
  return data
}
export async function loadCity() {
  const response=await fetch(cityBase+'city.json',{credentials:'omit',signal:AbortSignal.timeout(45000)})
  if(!response.ok) throw Error('천안시 연구 자료 응답 오류')
  return decodeCity(await response.json())
}
