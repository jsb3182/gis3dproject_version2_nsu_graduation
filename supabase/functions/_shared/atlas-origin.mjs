// 이전 주소와 새 웹 주소를 병행할 때에도, 요청한 실제 주소만 공급자와 CORS 응답에 쓴다.
export function atlasOrigin(request, primary, hosting) {
  const origin = request.headers.get('Origin')
  if (!origin || (origin !== primary && origin !== hosting)) return undefined
  if (!/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(origin)) return undefined
  return origin
}
