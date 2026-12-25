import {siteOrigin} from './site-origin.mjs'
import {probe} from './probe.mjs'
import {tileBase, mapSources} from '../src/atlas/map/basemap.js'

// 게시 전과 외부 검증에서 같은 공개 출처와 서울 리전의 지도 응답을 확인한다.
export async function checkMap(env) {
  const tiles = tileBase(env)
  if (tiles) {
    const origin = siteOrigin(env)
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
    if (env.ATLAS_HOSTING_ORIGIN) {
      // 지도 타일이 정상이더라도 건물 조회의 인증 도메인이나 3D 표고 요청은 실패할 수 있다.
      const check = async path => {
        const url = '/functions/v1/' + path + '?forceFunctionRegion=ap-northeast-2'
        const response = await probe(new URL(url,env.VITE_ATLAS_SUPABASE_URL), {headers:{Origin:origin}})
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
}
