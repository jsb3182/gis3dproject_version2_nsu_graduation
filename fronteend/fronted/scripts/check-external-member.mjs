// Windows 보안 입력창에서만 호출한다. 원격 주소와 메일 반환 경로는 변경할 수 없다.
import {createInterface} from 'node:readline'
import {createClient} from '@supabase/supabase-js'
import {supabaseCommunity} from '../src/api/community.js'
import {verifyMember} from './member-check.mjs'
import {checkSignupPolicy} from './probe.mjs'

const endpoint = 'https://ftmeorpmpdjklymzvnha.supabase.co'
globalThis.location = new URL('https://jsb3182.github.io/gis3dproject_version2_nsu_graduation/')
const key = process.env.ATLAS_TEST_PUBLIC
const input = createInterface({input:process.stdin,terminal:false})
const lines = input[Symbol.asyncIterator]()
const app = () => supabaseCommunity(createClient(endpoint,key,{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,flowType:'pkce'},
  global:{fetch:(url,opts)=>fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(15000)})}
}))

try {
  if (process.env.CI || process.argv[2] !== '--interactive' || !/^sb_publishable_[\w-]{20,}$/.test(key || '')) {
    throw new Error()
  }
  const {account,password} = JSON.parse((await lines.next()).value)
  if (typeof account !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account) ||
      typeof password !== 'string' || password.length < 10 || Buffer.byteLength(password)>72) throw new Error()
  await checkSignupPolicy(endpoint,key)
  await verifyMember({
    user:app(), guest:app(), account, password, progress:stage=>console.log('검사',stage),
    async confirmEmail() {
      console.log('WAIT_FOR_CONFIRMATION')
      if ((await lines.next()).value !== 'confirmed') throw new Error()
    }
  })
  console.log('통과 외부 계정 로그인·게시판·로그아웃')
} catch (error) {
  // 오류 본문, 메일 주소, 인증 링크 또는 세션을 로그로 내보내지 않는다.
  const code = /^[a-z_]{1,50}$/.test(error.code || '') ? error.code : ''
  console.log('중단',error.cause==='cleanup' ? '테스트 글 정리 확인 필요' : code)
  process.exitCode=1
} finally {
  input.close()
  process.stdin.pause()
}
