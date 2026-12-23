// GitHub의 일회성 로컬 스택에서만 회원을 만든다. 운영 주소는 받지 않는다.
import {randomBytes} from 'node:crypto'
import {createClient} from '@supabase/supabase-js'
import {supabaseCommunity} from '../src/api/community.js'
import {checkSignupPolicy} from './probe.mjs'
import {verifyMember} from './member-check.mjs'

const endpoint = 'http://127.0.0.1:54321'
const key = process.env.LOCAL_PUBLIC
const app = () => supabaseCommunity(createClient(endpoint,key,{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
}))

let stage = '가입 설정'
try {
  await checkSignupPolicy(endpoint,key)
  await verifyMember({
    user:app(), guest:app(),
    account:'atlas-' + randomBytes(10).toString('hex') + '@example.test',
    password:randomBytes(20).toString('base64url') + 'x1H!',
    progress(name) {stage=name; console.log('검사',name)}
  })
  console.log('통과 가입 직후 로그인·재로그인·게시판·로그아웃')
} catch (error) {
  console.error('실패',stage, /^[a-z_]{1,50}$/.test(error.code||'') ? error.code : '')
  process.exitCode=1
}
