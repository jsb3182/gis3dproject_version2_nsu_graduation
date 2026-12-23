import test from 'node:test'
import assert from 'node:assert/strict'
import {communityMode, supabaseCommunity, springCommunity} from '../src/api/community.js'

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

test('가입은 이메일과 비밀번호, 공개 닉네임만 전달하고 세션을 바로 확인한다', async () => {
  const input = {account:'member@example.invalid',password:'test-value',nickname:'회원',role:'unused'}
  const calls = []
  const client = supabaseCommunity({auth:{
    signUp: async params => {calls.push(params); return {data:{session:{user:{id:'member'}}}}}
  }})
  assert.equal(await client.register(input),'signed-in')
  assert.deepEqual(calls,[{email:input.account,password:input.password,options:{data:{nickname:input.nickname}}}])
})

test('가입 세션이 없거나 이메일이 중복되면 로그인 성공으로 처리하지 않는다', async () => {
  for (const result of [{data:{session:null}},{data:{session:{}}},{error:{code:'user_already_exists'}}]) {
    const client = supabaseCommunity({auth:{signUp:async()=>result}})
    await assert.rejects(client.register({}),{code:result.error?.code ?? 'signup_session_missing'})
  }
})
