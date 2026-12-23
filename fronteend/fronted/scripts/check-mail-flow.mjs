// GitHub의 일회성 로컬 스택에서만 사용한다. 원격 회원이나 실제 메일함에 접근하지 않는다.
import {randomBytes} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {createClient} from '@supabase/supabase-js'
import {supabaseCommunity} from '../src/api/community.js'

const api = 'http://127.0.0.1:54321'
const mail = 'http://127.0.0.1:54324/api/v1'
globalThis.location = new URL('http://127.0.0.1:3000/')
const account = 'atlas-' + randomBytes(8).toString('hex') + '@example.test'
const password = randomBytes(20).toString('base64url') + 'x1H!'
const app = () => supabaseCommunity(createClient(api,process.env.LOCAL_PUBLIC,{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,flowType:'pkce'}
}))

async function received(previous = '') {
  for (let i=0; i<25; i++) {
    const response = await fetch(mail + '/messages',{redirect:'error'})
    if (!response.ok) throw new Error()
    const {messages} = await response.json()
    const item = messages.find(m=>m.ID !== previous && m.To.some(to=>to.Address===account))
    if (item) return item.ID
    await wait(400)
  }
  throw new Error()
}

let stage = '로컬 인증 서버 연결'
function check(ok) {
  if (!ok) throw new Error()
  console.log('통과',stage)
}

try {
  const user = app(), guest = app()
  stage = '이메일 가입 후 인증 전 세션 차단'
  check(await user.register({account,password,nickname:'메일검사'}) === 'email' && !await user.current())
  stage = 'Mailpit에서 가입 메일 수신'
  const first = await received()
  check(!!first)
  stage = '인증 전 비밀번호 로그인 차단'
  let rejected = false
  try { await user.login({account,password}) }
  catch (e) { rejected = e.code === 'email_not_confirmed' }
  check(rejected)
  stage = '같은 계정으로 인증 메일 다시 받기'
  await wait(2100) // 격리된 CI에서만 1초 주기를 사용한다.
  await user.resend(account)
  const latest = await received(first)
  check(!!latest)
  stage = '최신 가입 링크의 수신 주소 및 인증 반환 경로'
  const letter = await (await fetch(mail+'/message/'+encodeURIComponent(latest),{redirect:'error'})).json()
  const url = new URL(letter.HTML.match(/href=["']([^"']+)["']/i)[1].replaceAll('&amp;','&'))
  if (!['127.0.0.1','localhost'].includes(url.hostname) || url.port !== '54321' ||
      url.pathname !== '/auth/v1/verify' || url.searchParams.get('type') !== 'signup') throw new Error()
  const result = await fetch(api+url.pathname+url.search,{redirect:'manual'})
  const back = new URL(result.headers.get('location'))
  check(result.status >= 300 && result.status < 400 && back.origin===location.origin &&
    back.pathname==='/' && !back.searchParams.has('error') && !back.hash.includes('error='))
  stage = '비밀번호 로그인과 회원 정보'
  await user.login({account,password})
  check((await user.current())?.label==='메일검사')
  stage = '작성자 글 등록과 비회원 검색·조회'
  const title = '검증 글'
  const id = await user.create({title,content:'검증 내용'})
  check((await user.read(id)).mine && !(await guest.read(id)).mine && (await guest.list(title,0)).items.length===1)
  stage = '수정·삭제 및 로그아웃'
  await user.edit(id,{title,content:'내용 수정'})
  const edited = (await guest.read(id)).content === '내용 수정'
  await user.remove(id)
  await user.logout()
  check(edited && !await user.current() && (await guest.list(title,0)).items.length===0)
} catch (error) {
  // 인증 링크와 회원 정보를 로그에 포함하지 않는다.
  console.error('실패',stage, /^[a-z0-9_]{1,60}$/.test(error.code||'') ? error.code : '')
  process.exitCode=1
}
