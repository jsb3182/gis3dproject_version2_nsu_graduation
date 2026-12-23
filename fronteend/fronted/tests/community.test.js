import test from 'node:test'
import assert from 'node:assert/strict'
import {communityMode, emailReturn, supabaseCommunity, springCommunity} from '../src/api/community.js'

test('Pages는 공개용 키만 허용하고 잘못된 연결을 거부한다', () => {
  const config = {VITE_ATLAS_SUPABASE_URL:'https://'+'a'.repeat(20)+'.supabase.co',
    VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_'+'x'.repeat(24)}
  assert.equal(communityMode(config), 'supabase')
  assert.equal(communityMode({}), 'off')
  assert.equal(communityMode({DEV:true}), 'spring')
  assert.throws(() => communityMode({...config,VITE_ATLAS_SUPABASE_URL:'http://localhost'}))
  for (const key of ['', 'service_role','sb_secret_'+'x'.repeat(24)]) {
    assert.throws(() => communityMode({...config,VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY:key}))
  }
})

test('Supabase RPC는 내 글 여부를 서버에서 얻고 타인 글 변경 실패를 처리한다', async () => {
  const requests = []
  const client = supabaseCommunity({
    rpc(name, args) {
      requests.push({name,args})
      if (name === 'atlas_feed') return {data:Array.from({length:11},(_,id)=>({id}))}
      if (name === 'atlas_read') return {data:[{mine:false,content:'본문'}]}
      if (name === 'atlas_create') return {data:'post-1'}
      return {data:null}
    }
  })
  const result = await client.list('제목',2)
  assert.equal(result.items.length,10)
  assert.ok(result.hasMore)
  assert.deepEqual(requests[0],{name:'atlas_feed',args:{p_query:'제목',p_page:2}})
  assert.equal((await client.read('p')).mine,false)
  assert.equal(await client.create({title:'글',content:'내용',author_id:'fake'}),'post-1')
  assert.deepEqual(requests[2].args,{p_title:'글',p_content:'내용'})
  await assert.rejects(client.edit('p',{title:'제목',content:'내용'}),{status:404})
  await assert.rejects(client.remove('p'),{status:404})
})

test('Spring 요청은 로그인 전후의 서로 다른 CSRF 토큰을 사용한다', async t => {
  const seen = []
  let seq = 0
  t.mock.method(globalThis,'fetch',async (path,opts) => {
    if (path.endsWith('/csrf')) return Response.json({token:'t'+(++seq)})
    if (path.endsWith('/session')) return Response.json({id:10,loginId:'tester'})
    if (path === '/api/posts/1') return Response.json({writerId:10,title:'제목',content:'본문'})
    seen.push([path,opts.headers['X-CSRF-TOKEN'],opts.credentials])
    return new Response(null,{status:204})
  })
  const client = springCommunity()
  await client.login({account:'tester',password:'test'})
  await client.current()
  assert.equal((await client.read(1)).mine,true)
  await client.create({title:'글',content:'내용'})
  await client.logout()
  assert.deepEqual(seen,[['/login','t1','same-origin'],['/api/posts','t2','same-origin'],['/logout','t3','same-origin']])
})

test('가입과 인증 메일 재전송은 동일한 Pages 경로만 사용하고 오류를 숨기지 않는다', async t => {
  globalThis.location = new URL('https://demo.invalid/map/?code=old#board')
  t.after(()=>{delete globalThis.location})
  const calls = []
  const client = supabaseCommunity({auth:{
    signUp: async params => {calls.push(params); return {data:{session:null}}},
    resend: async params => {
      calls.push(params)
      return {error:Object.assign(new Error(),{code:'email_address_not_authorized'})}
    }
  }})
  const account = 'demo@example.invalid'
  assert.equal(await client.register({account,password:'unused',nickname:'닉네임'}),'email')
  await assert.rejects(client.resend(account),{code:'email_address_not_authorized'})
  assert.equal(calls[0].options.emailRedirectTo,'https://demo.invalid/map/')
  assert.deepEqual(calls[1],{type:'signup',email:account,options:{emailRedirectTo:'https://demo.invalid/map/'}})
})

test('인증 링크 반환 상태는 세션을 만들지 않고 만료·정상·지도 경로만 구분한다', () => {
  const back = tail => emailReturn(new URL('https://demo.invalid/map/'+tail))
  assert.equal(back('?code=abc'),'confirm')
  assert.equal(back('#access_token=abc&type=signup'),'confirm')
  assert.equal(back('#error_code=otp_expired&error_description=sample'),'invalid')
  assert.equal(back('?error=access_denied&code=abc'),'invalid')
  for (const page of ['#login','#board','#sim','#analysis','']) assert.equal(back(page),null)
})
