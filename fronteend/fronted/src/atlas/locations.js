export const HOME = {lon: 127.1443, lat: 36.819, zoom: 14}
export const DEFAULT_ZONE = '34012'
export const km = meters => meters < 1000 ? Math.round(meters) + 'm' : (meters / 1000).toFixed(1) + 'km'
export const num = value => value == null ? '미확인' : value.toLocaleString('ko-KR')
export const ratio = (part, total) => total ? (100 * part / total).toFixed(1) + '%' : '—'
export const ground = item => item.underground ? '지하' : '지상'
export const formatWeek = w => w.replace(/^(\d{4})\.(\d+)\./, '$1년 $2월 ')
export const normalize = s => s.toLowerCase().replace(/\s/g, '')

export function distance(p, q) {
  const rad = Math.PI / 180
  const a = Math.sin((p.lat - q.lat) * rad / 2) ** 2 +
    Math.cos(p.lat * rad) * Math.cos(q.lat * rad) * Math.sin((p.lon - q.lon) * rad / 2) ** 2
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(a)))
}

export function indexShelters(records) {
  return records.map(s => {
    const [province, town, part] = s.address.split(/\s+/)
    const district = province.startsWith('세종') ? '세종시'
      : town + (town?.endsWith('시') && part?.endsWith('구') ? ' ' + part : '')
    return {...s, province, district, search: normalize(s.address + ' ' + s.name)}
  })
}
