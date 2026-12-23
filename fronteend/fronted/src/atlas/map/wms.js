// 빌드 운영자가 등록한 전용 서버 하나만 사용한다. 검색어, 계정, 위치 정보는 전송하지 않는다.
export function mapService(origin) {
  if (!origin) return null
  if (!/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(origin)) {
    throw new Error('GeoServer 공개 주소에는 HTTPS 호스트만 입력하세요.')
  }
  return {
    url:origin + '/wms', layer:'atlas:network',
    params:{VERSION:'1.1.1',STYLES:'',FORMAT:'image/png',TRANSPARENT:'TRUE'}
  }
}
