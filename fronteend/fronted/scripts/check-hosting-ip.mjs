// CDN 숫자 주소는 변경될 수 있다. DNS에 실제로 있는 IPv4에 연결하고
// Host, SNI 및 인증서 검증에는 프로젝트의 HTTPS 도메인을 그대로 사용한다.
import assert from 'node:assert/strict'
import {lookup} from 'node:dns/promises'
import {get} from 'node:https'
import {readFileSync} from 'node:fs'
import {isIPv4} from 'node:net'
import {HOST} from '../src/atlas/endpoints.js'

function fromEdge(ip,path) {
  return new Promise((resolve,reject)=>{
    const req=get(HOST+path,{
      family:4,agent:false,rejectUnauthorized:true,
      lookup:(_host,_options,callback)=>callback(null,ip,4),
      signal:AbortSignal.timeout(18000),headers:{'Cache-Control':'no-cache'},
    },res=>{
      const {remoteAddress,authorized}=res.socket
      const chunks=[]
      res.on('error',reject)
      res.on('data',chunk=>chunks.push(chunk))
      res.on('end',()=>resolve({remoteAddress,authorized,status:res.statusCode,body:Buffer.concat(chunks)}))
    })
    req.on('error',reject)
  })
}

export async function checkHostingIP({address,dist=false,indexPath}={}) {
  const records=await lookup(new URL(HOST).hostname,{family:4,all:true})
  const ip=address??records[0]?.address
  assert.ok(isIPv4(ip) && records.some(r=>r.address===ip),'공유 IPv4가 현재 DNS 응답과 다릅니다.')
  async function read(path) {
    const res=await fromEdge(ip,path)
    assert.equal(res.remoteAddress,ip)
    assert.equal(res.authorized,true)
    assert.equal(res.status,200,path)
    if(dist) {
      const file=new URL('../dist'+(path==='/'?'/index.html':path),import.meta.url)
      assert.ok(readFileSync(file).equals(res.body),'배포본과 로컬 빌드 불일치 '+path)
    }
    return res.body.toString('utf8')
  }
  const html=await read('/')
  const script=html.match(/<script[^>]+src="(\/assets\/index-[\w-]+\.js)"/)?.[1]
  assert.ok(script,'공유 IP에서 지도 화면을 확인할 수 없습니다.')
  if(indexPath) assert.equal(script,indexPath,'일반 HTTPS와 공유 IP의 배포 버전 불일치')
  const js=await read(script)
  const worker=js.match(/\/assets\/cityWorker-[\w-]+\.js/)?.[0]
  assert.ok(worker,'천안시 분석 코드 경로 누락')
  assert.ok((await read(worker)).length>0,'빈 분석 워커')
  console.log('Firebase 공유 IPv4',ip,'도메인 인증서 및 HTTP 200 확인',HOST,script,worker)
}

if(import.meta.main) {
  const args=process.argv.slice(2)
  const addresses=args.filter(v=>v!=='--dist')
  assert.ok(addresses.length<=1,'사용법: node scripts/check-hosting-ip.mjs [공유IPv4] [--dist]')
  await checkHostingIP({address:addresses[0],dist:args.includes('--dist')})
}
