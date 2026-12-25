// 경계를 전처리할 때 검증한 하위 코드만 사용한다. 세부 코드는 공개 API로 보내지 않는다.
const GROUP = 25
function check(ok) {
  if (!ok) throw Error('invalid_subcells')
}

export function indexSubcells(grid, groups) {
  check(grid.size===500 && grid.crs==='EPSG:5179')
  const parents=Object.values(grid.codes).flat()
  check(Object.keys(groups).length===parents.length)
  const lookup=new Map()
  for (const parent of parents) {
    const ids=groups[parent]
    check(Array.isArray(ids) && ids.length===GROUP)
    ids.forEach((code,i)=>{
      check(typeof code==='string' && /^[가-힣]{2}\d{6}$/.test(code) && !lookup.has(code))
      const id=code.slice(0,4)+(code[4]<'5'?'a':'b')+code.slice(5,7)+(code[7]<'5'?'a':'b')
      check(id===parent)
      lookup.set(code,{parent,bit:1<<i})
    })
  }
  return lookup
}

// 제공기관이 한 시각에 사람당 한 격자만 배정했다고 확인한 자료만 합산한다.
// 25개 중 비공개·미관측이 하나라도 있으면 해당 500m 격자와 시각 전체를 제외한다.
export function rollup(rows,config,lookup,latest,validDay) {
  check(lookup?.size>0 && config.exclusive===true)
  const [id,day,time,count]=config.columns
  const groups=new Map()
  const daily=config.layout==='daily'
  const days=new Map()
  for (const row of rows) {
    check(row && typeof row==='object' && Object.hasOwn(row,id) && Object.hasOwn(row,day) && Object.hasOwn(row,count))
    const cell=lookup.get(row[id])
    const date=row[day], values=row[count]
    check(cell)
    if (!days.has(date)) {
      check((!daily || !days.size) && validDay(date) && date<=latest.slice(0,10))
      days.set(date,Array.from({length:24},(_,h)=>date+'T'+String(h).padStart(2,'0')))
    }
    const stamps=days.get(date)
    let first=0,last=23
    if (daily) {
      check(!Object.hasOwn(row,time) && Array.isArray(values) && values.length===24)
    } else {
      check(Object.hasOwn(row,time) && ['string','number'].includes(typeof row[time]) &&
        /^(?:[01]?\d|2[0-3])$/.test(row[time]))
      first=last=Number(row[time])
    }
    for (let h=first;h<=last;h++) {
      const stamp=stamps[h]
      const value=daily ? values[h] : values
      const missing=value===null || value===''
      if (stamp>latest) {
        check(daily && missing)
        continue
      }
      let batch=groups.get(stamp)
      if (!batch) {
        batch=new Map()
        groups.set(stamp,batch)
      }
      let sum=batch.get(cell.parent)
      if (!sum) {
        sum={mask:0,valid:0,total:0}
        batch.set(cell.parent,sum)
      }
      check(!(sum.mask & cell.bit))
      sum.mask|=cell.bit
      if (missing) continue
      check((typeof value==='number' && Number.isInteger(value) && value>=0 && value<=9999999) ||
        (typeof value==='string' && /^\d{1,7}$/.test(value)))
      sum.valid++
      sum.total+=Number(value)
      check(sum.total<=9999999)
    }
  }
  const hours={}
  let incomplete=0
  for (const [stamp,batch] of groups) {
    for (const [parent,sum] of batch) {
      if (sum.valid!==GROUP) { incomplete++; continue }
      const counts=hours[stamp] ??= {}
      counts[parent]=sum.total
    }
  }
  return {hours,incomplete}
}
