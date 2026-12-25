import { dataRoot } from './endpoints.js'
import { computed, ref, shallowRef, proxyRefs, watch } from 'vue'
import { atLevel, classify, districtRows, validateDistricts } from './districts.js'

export function useDistricts(a) {
  const status=ref('idle'), data=shallowRef(null)
  const level=ref('leaf'), metric=ref('missing'), gu=ref(''), town=ref(''), selected=ref('')
  let pending
  async function load() {
    if (data.value) return
    if (pending) return pending
    status.value='loading'
    pending=(async()=>{
      try {
        const res=await fetch(dataRoot+'cheonan.json')
        if (!res.ok) throw Error()
        data.value=validateDistricts(await res.json(),a.regions,a.shelters)
        status.value='ready'
      } catch { status.value='error' }
      finally { pending=null }
    })()
    return pending
  }
  const rows=computed(()=>data.value ? districtRows(data.value,a.comparisons,a.shelters) : [])
  const districts=computed(()=>rows.value.filter(r=>atLevel(r,'gu')))
  const towns=computed(()=>rows.value.filter(r=>atLevel(r,'town') && r.code.startsWith(gu.value))
    .sort((a,b)=>a.name.localeCompare(b.name,'ko')))
  const prefix=computed(()=>level.value==='leaf' && town.value || gu.value)
  const layer=computed(()=>classify(rows.value.filter(r=>atLevel(r,level.value) &&
    r.code.startsWith(prefix.value)),metric.value))
  const current=computed(()=>layer.value.areas.find(r=>r.code===selected.value))
  const scope=computed(()=>rows.value.find(r=>r.code===prefix.value)?.name || '천안시')
  const frame=computed(()=>current.value ? [current.value] : rows.value.filter(r=>r.code===prefix.value ||
    (!prefix.value && atLevel(r,'gu'))))
  const sites=computed(()=>layer.value.areas.flatMap(r=>r.facilities))
  watch([gu,level],()=>{town.value=''})
  watch([gu,town,level],()=>{selected.value=''})
  return proxyRefs({status,load,rows,districts,towns,level,metric,gu,town,layer,selected,current,scope,frame,sites})
}

export function extentPoints(areas) {
  const result=[]
  for (const row of areas) for (const [outer] of row.polygons) {
    for (const [lon,lat] of outer) result.push({lon,lat})
  }
  return result
}
