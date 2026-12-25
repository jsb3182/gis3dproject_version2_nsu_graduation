import {rollup} from './subcells.mjs'

// 공급처와 키는 함수의 환경 설정에서만 읽는다. 요청자가 대상 주소·쿼리·인증을 고를 수 없다.
const MAX_ROWS=70000, MAX_BYTES=10*1024*1024
const TTL=10*60*1000
const validDay=s=>typeof s==='string' && /^(?:19|20)\d{2}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s+'T')
function requireValid(ok) {
  if (!ok) throw Error('invalid_feed')
}

export function readConfig(value) {
  const {url,source,unit,fields={},sourceSize=500,exclusive=false,layout='hourly'}=JSON.parse(value)
  const endpoint=new URL(url)
  const odcloud=endpoint.hostname==='api.odcloud.kr'
  const allowed=odcloud || /^[a-z0-9.-]+\.(?:go|or|ac|re)\.kr$/.test(endpoint.hostname)
  requireValid(allowed && endpoint.protocol==='https:' && !endpoint.port && !endpoint.hash &&
    !endpoint.username && !endpoint.password && !endpoint.search && !endpoint.pathname.includes('..'))
  requireValid(typeof source==='string' && source.trim().length>0 && source.length<=100 &&
    !/[\r\n<>]/.test(source) && ['grid','area'].includes(unit))
  requireValid(sourceSize===500 || (unit==='grid' && sourceSize===100 && exclusive===true))
  requireValid(layout==='hourly' || (sourceSize===100 && layout==='daily'))
  const columns=['code','date','hour','population'].map((field,i)=>
    fields[field] ?? (i ? field : unit==='grid' ? 'GRID_CD' : 'AREA_CD'))
  requireValid(new Set(columns).size===4 && columns.every(v=>typeof v==='string' && v && v.length<=64))
  return {endpoint,odcloud,source:source.trim(),unit,columns,sourceSize:unit==='grid'?sourceSize:null,exclusive,layout}
}

function knownCodes(grid,unit) {
  if (unit==='grid') return new Set(Object.values(grid.codes).flat())
  return new Set(Object.values(grid.regions).flatMap(r=>r.rows.filter(row=>
    row.code.length===10 || row.name.endsWith('동')).map(row=>row.code)))
}

// 구 단위 합계나 주민등록 인구 등 다른 지표를 보정·분배하지 않는다.
export function aggregate(rows,config,grid,now,quality={}) {
  const latest=new Date(now+9*3600000).toISOString().slice(0,13)
  requireValid(Array.isArray(rows) && rows.length<=MAX_ROWS)
  if (config.sourceSize===100) {
    const result=rollup(rows,config,grid.subcells,latest,validDay)
    quality.incomplete=result.incomplete
    return result.hours
  }
  const {unit,columns}=config, codes=knownCodes(grid,unit)
  const hours={}, seen=new Set()
  for (const row of rows) {
    requireValid(row && typeof row==='object' && columns.every(field=>Object.hasOwn(row,field)))
    let [code,date,hour,value]=columns.map(field=>row[field])
    requireValid(typeof code==='string' && validDay(date) &&
      ['string','number'].includes(typeof hour) && /^(?:[01]?\d|2[0-3])$/.test(hour))
    // 표준 10자리 법정동 코드와 지도에 저장된 8자리 동 코드를 대응한다.
    if (unit==='area' && /^\d{8}00$/.test(code) && !codes.has(code)) code=code.slice(0,8)
    const stamp=date+'T'+String(hour).padStart(2,'0')
    requireValid(codes.has(code) && stamp<=latest && !seen.has(stamp+code))
    seen.add(stamp+code)
    if (value===null || value==='') continue
    requireValid(['number','string'].includes(typeof value) && /^\d{1,7}$/.test(value))
    const counts=hours[stamp] ??= {}
    counts[code]=Number(value)
  }
  return hours
}

async function json(response,budget) {
  requireValid(response.ok && /^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(response.headers.get('content-type') || ''))
  const reader=response.body.getReader()
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let text=''
  for (;;) {
    const {done,value}=await reader.read()
    if (done) break
    budget.left-=value.byteLength
    if (budget.left<0) { await reader.cancel(); throw Error('size') }
    text+=decoder.decode(value,{stream:true})
  }
  return JSON.parse(text+decoder.decode())
}

async function download(config,key,get) {
  const {endpoint,odcloud}=config
  const headers={Accept:'application/json'}
  if (key && !odcloud) headers.Authorization='Bearer '+key
  if (key && odcloud) endpoint.searchParams.set('serviceKey',key)
  const signal=AbortSignal.timeout(15000), budget={left:MAX_BYTES}
  const rows=[]
  let expected
  for (let page=1;page<=14;page++) {
    if (odcloud) {
      endpoint.searchParams.set('page',String(page))
      endpoint.searchParams.set('perPage','5000')
    }
    const body=await json(await get(endpoint.toString(),{signal,redirect:'error',headers}),budget)
    requireValid(Array.isArray(body.data) && rows.length+body.data.length<=MAX_ROWS)
    rows.push(...body.data)
    const count=body.matchCount ?? body.totalCount
    if (!odcloud) {
      requireValid(count==null || count===rows.length)
      return rows
    }
    expected ??= count
    requireValid(Number.isInteger(count) && count<=MAX_ROWS && count===expected && body.page===page &&
      body.currentCount===body.data.length && rows.length<=count)
    if (rows.length===count) return rows
    requireValid(body.data.length===5000)
  }
  throw Error('incomplete')
}

// 동일 작업자에서 상태와 지도 요청을 합친다. 조회 실패 시 이전 값을 현재값으로 재사용하지 않는다.
export function createFeed(grid,settings,key,get=fetch,clock=Date.now) {
  let cached,pending
  async function update() {
    const empty={unit:null,source:null,hours:{},checkedAt:null}
    if (!settings) return {...empty,state:'unconfigured'}
    try {
      const config=readConfig(settings)
      const rows=await download(config,key,get)
      const quality={incomplete:0}
      const hours=aggregate(rows,config,grid,clock(),quality)
      return {state:Object.keys(hours).length ? 'available':'empty',unit:config.unit,
        source:config.source,sourceSize:config.sourceSize,incomplete:quality.incomplete,hours,checkedAt:new Date(clock()).toISOString()}
    } catch {
      return {...empty,state:'unavailable',checkedAt:new Date(clock()).toISOString()}
    }
  }
  return async()=>{
    if (cached && cached.expires>clock()) return cached.value
    if (!pending) pending=update().then(value=>{
      cached={value,expires:clock()+(value.state==='unavailable' ? 60000 : TTL)}
      return value
    }).finally(()=>{pending=null})
    return pending
  }
}
