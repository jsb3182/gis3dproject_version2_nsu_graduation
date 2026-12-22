import { communityMode } from '../src/api/community.js'

const backend = communityMode(process.env)
if (backend === 'supabase') {
  const url = new URL('/rest/v1/rpc/atlas_feed',process.env.VITE_ATLAS_SUPABASE_URL)
  const result = await fetch(url,{
    method:'POST', redirect:'error', signal:AbortSignal.timeout(15000),
    headers:{apikey:process.env.VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY, 'Content-Type':'application/json'},
    body:JSON.stringify({p_query:'',p_page:0})
  })
  if (!result.ok || !Array.isArray(await result.json())) {
    throw new Error('Supabase 게시판 조회 실패. 마이그레이션과 공개 키를 확인하세요. HTTP ' + result.status)
  }
  console.log('Supabase 익명 게시판 조회 검증 완료')
} else if (backend === 'off') {
  console.log('Supabase 미설정. 기존 공개 지도 기능만 게시합니다.')
} else {
  throw new Error('Pages에서 Spring 로컬 세션 설정을 사용할 수 없습니다.')
}
