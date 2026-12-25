import {siteOrigin} from './site-origin.mjs'
import {mapService} from '../src/atlas/map/wms.js'
import {checkSignupPolicy, probe} from './probe.mjs'
import { communityMode } from '../src/api/community.js'
import { tileBase, mapSources } from '../src/atlas/map/basemap.js'

const backend = communityMode(process.env)
if (backend === 'supabase') {
  await checkSignupPolicy(process.env.VITE_ATLAS_SUPABASE_URL, process.env.VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY)
  console.log('Supabase 이메일 가입 허용 및 가입 직후 로그인 설정 검증 완료')
  const url = new URL('/rest/v1/rpc/atlas_feed',process.env.VITE_ATLAS_SUPABASE_URL)
  const result = await probe(url,{
    method:'POST',
    headers:{apikey:process.env.VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY, 'Content-Type':'application/json'},
    body:JSON.stringify({p_query:'',p_page:0})
  })
  if (!result.ok || !Array.isArray(await result.json())) {
    throw new Error('Supabase 게시판 조회 실패. 마이그레이션과 공개 키를 확인하세요. HTTP ' + result.status)
  }
  console.log('Supabase 익명 게시판 조회 검증 완료')
  const tiles = tileBase(process.env)
  if (tiles) {
    const origin = siteOrigin(process.env)
    for (const name of ['street','aerial']) {
      for (const source of mapSources(name, tiles)) {
        // Cesium이 시작할 때 쓰는 최저 단계와 상세 단계의 응답을 모두 검증한다.
        for (const xyz of [source.minZoom + '/54/24','10/873/398']) {
          const response = await probe(source.url.replace('{z}/{x}/{y}', xyz), {
            headers:{Origin:origin}
          })
          if (!response.ok || response.headers.get('x-sb-edge-region') !== 'ap-northeast-2' ||
              response.headers.get('access-control-allow-origin') !== origin ||
              response.headers.get('content-type') !== (source.layer === 'Satellite' ? 'image/jpeg' : 'image/png')) {
            throw new Error('브이월드 ' + source.layer + ' ' + xyz + ' 배포 사전 검사 실패 ' + response.status + ' (' + response.headers.get('x-sb-edge-region') + ')')
          }
          await response.arrayBuffer()
        }
      }
    }
    console.log('배포 출처에서 브이월드 일반지도·위성영상·지명 시작·상세 단계 응답 검증 완료')
    if (process.env.ATLAS_HOSTING_ORIGIN) {
      // 지도 타일이 정상이더라도 건물 조회의 인증 도메인이나 3D 표고 요청은 실패할 수 있다.
      const check = async path => {
        const url = '/functions/v1/' + path + '?forceFunctionRegion=ap-northeast-2'
        const response = await probe(new URL(url,process.env.VITE_ATLAS_SUPABASE_URL), {headers:{Origin:origin}})
        if (!response.ok || response.headers.get('access-control-allow-origin') !== origin) {
          throw Error('출처별 지도 응답 오류 ' + path + ' HTTP ' + response.status)
        }
        return response
      }
      const hourly = await (await check('atlas-hourly/status')).json()
      if (hourly.timezone !== 'Asia/Seoul' || hourly.coverage?.length !== 2 ||
          !['available','empty','unconfigured'].includes(hourly.state)) {
        throw Error('천안시 시간별 집계 API 응답 오류')
      }
      console.log('유동인구 API 조회 완료', hourly.state)
      const batch = await (await check('atlas-buildings/16/55913/25549')).json()
      const config = await (await check('atlas-vworld3d/bootstrap')).json()
      const dem = await (await check('atlas-vworld3d/dem/12/34946/6050')).arrayBuffer()
      if (!batch.buildings?.length || config.version !== '3.0' || dem.byteLength !== 65*65*4) {
        throw Error('브이월드 건물 또는 표고 자료 오류')
      }
      console.log('건물 외곽선·3D 초기 설정·천안 표고 타일 확인 완료')
    }
  }
} else if (backend === 'off') {
  console.log('Supabase 미설정. 기존 공개 지도 기능만 게시합니다.')
} else {
  throw new Error('정적 배포에서 Spring 로컬 세션 설정을 사용할 수 없습니다.')
}

const service = mapService(process.env.VITE_ATLAS_GEOSERVER_ORIGIN)
if (service) {
  const query = new URLSearchParams({...service.params,LAYERS:service.layer,SERVICE:'WMS',REQUEST:'GetMap',
    SRS:'EPSG:4326',BBOX:'126.90,36.68,127.36,36.96',WIDTH:'256',HEIGHT:'256'})
  const response = await probe(service.url + '?' + query,{})
  if (!response.ok || response.headers.get('content-type') !== 'image/png' ||
      response.headers.get('access-control-allow-origin') !== '*' ||
      (await response.arrayBuffer()).byteLength < 1024) {
    throw new Error('GeoServer 공개 WMS 응답을 확인하세요.')
  }
  console.log('공개 GeoServer WMS 응답 확인')
}
