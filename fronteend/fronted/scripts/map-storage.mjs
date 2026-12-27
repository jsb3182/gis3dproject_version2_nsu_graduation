// 공개 지도 자료만 버전별로 저장한다. 기존 객체와 다른 내용이면 덮어쓰지 않고 중단한다.
import assert from 'node:assert/strict'
import {lstatSync, readFileSync, readdirSync} from 'node:fs'
import {join} from 'node:path'
import {createClient} from '@supabase/supabase-js'
import {HOST, PROJECT, STORAGE, dataBase} from '../src/atlas/endpoints.js'
import {probe} from './probe.mjs'

const bucket = 'atlas-map'
const types = ['application/json','application/xml','image/png']
const maxSize = 6 * 1024 * 1024
const jsonNames = ['cheonan.json','simulation.json','road-routes.json','shelters.json']

export function releaseUrl(hosting) {
  assert.equal('https://' + hosting.site + '.web.app', HOST)
  assert.equal(hosting.public, 'dist')
  assert.ok(hosting.ignore.includes('data/**'))
  const rule = hosting.redirects.find(r => r.source === '/data/:file*')
  assert.equal(rule.type,302)
  assert.ok(rule.destination.endsWith('/:file'))
  return dataBase({VITE_ATLAS_DATA_URL:rule.destination.slice(0,-5)})
}

export function mapType(name) {
  if (jsonNames.includes(name)) return types[0]
  if (name === 'WMTSCapabilities.xml') return types[1]
  if (/^network\/\d+\/\d+\/\d+\.png$/.test(name)) return types[2]
  throw Error('공개 대상이 아닌 지도 파일 ' + name)
}

function files(url) {
  const root = 'dist/data'
  const tiles = JSON.parse(readFileSync('src/atlas/map/network.json')).count
  assert.ok(lstatSync(root).isDirectory())
  const entries = []
  for (const file of readdirSync(root,{recursive:true})) {
    const path = join(root,file)
    const stat = lstatSync(path)
    if (stat.isDirectory()) continue
    const name = file.replaceAll('\\','/')
    const type = mapType(name)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= maxSize, name)
    const bytes = readFileSync(path)
    if (type === types[0]) JSON.parse(bytes)
    if (type === types[1]) {
      assert.ok(bytes.includes(url+'network/') && bytes.includes(url+name))
    }
    entries.push({name,type,bytes})
  }
  assert.equal(entries.filter(e=>e.type === types[2]).length,tiles)
  assert.equal(entries.length,tiles+jsonNames.length+1)
  return entries
}

export async function openBucket(key) {
  if (!/^(?:sb_secret_[\w-]{20,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)$/.test(key)) throw Error('Storage 배포 권한 확인 실패')
  const {storage} = createClient(PROJECT,key,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:(url,options)=>fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(45000)})}
  })
  const {data,error} = await storage.getBucket(bucket)
  if (error?.code === 'NoSuchBucket' || error?.statusCode === '404') {
    const result = await storage.createBucket(bucket,{public:true,fileSizeLimit:maxSize,allowedMimeTypes:types})
    if (result.error) throw Error('지도 버킷 생성 실패 ' + result.error.status)
  } else {
    if (error) throw Error('지도 버킷 조회 실패 ' + error.status + ' ' + (error.code || ''))
    assert.ok(data.id === bucket && data.public && data.file_size_limit === maxSize)
    assert.deepEqual([...data.allowed_mime_types].sort(),[...types].sort())
  }
  return storage.from(bucket)
}

export async function syncFile(store,url,{name,type,bytes},get=probe) {
  const path=url.slice(STORAGE.length)+name
  if (store) {
    const {data:exists,error} = await store.exists(path)
    if (error && exists !== false) throw Error(name+' 저장 상태 확인 실패 '+error.status+' '+(error.code || ''))
    if (!exists) {
      const {error} = await store.upload(path,bytes,{contentType:type,cacheControl:'86400',upsert:false})
      if (error) throw Error(name+' 업로드 실패 '+error.status+' '+(error.code || ''))
    }
  }
  // 공개 주소를 자격 증명 없이 다시 내려받아 동일한 배포본인지 확인한다.
  const res = await get(url+name,{headers:{Origin:HOST}})
  assert.equal(res.status,200,name)
  assert.ok(['*',HOST].includes(res.headers.get('access-control-allow-origin')),name+' CORS')
  // Supabase 기본 주소는 XML만 일반 텍스트로 전달할 수 있다. 문서 자체는 아래에서 바이트 단위로 대조한다.
  const mime = res.headers.get('content-type')?.split(';')[0]
  if (name !== 'WMTSCapabilities.xml' || mime !== 'text/plain') assert.equal(mime,type,name)
  assert.ok(bytes.equals(Buffer.from(await res.arrayBuffer())),name+' 불일치. 새 버전 경로를 사용하세요.')
}

if (import.meta.main) {
  const url = releaseUrl(JSON.parse(readFileSync('firebase.json')).hosting)
  const mode = process.argv[2]
  if (mode === 'url') console.log(url)
  else {
    assert.ok(['publish','verify','check'].includes(mode))
    const entries = files(url)
    if (mode !== 'check') {
      const store = mode === 'publish' ? await openBucket(readFileSync(0,'utf8').trim()) : null
      const queue = entries.values()
      await Promise.all(Array.from({length:5},async()=>{
        for (const entry of queue) await syncFile(store,url,entry)
      }))
    }
    console.log('공개 지도 자료',mode,entries.length,'개 확인',url)
  }
}
