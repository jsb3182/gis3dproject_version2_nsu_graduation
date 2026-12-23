// 두 계정 저장소를 혼용하거나 장애 시 다른 서버로 로그인 정보를 보내지 않는다.
export function communityMode(env) {
  const endpoint = env.VITE_ATLAS_SUPABASE_URL?.trim()
  const key = env.VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY?.trim()
  if (endpoint || key) {
    if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(endpoint) ||
        !/^sb_publishable_[a-zA-Z0-9_-]{20,}$/.test(key)) {
      throw new Error('Supabase 프로젝트 주소와 publishable 키를 확인하세요.')
    }
    return 'supabase'
  }
  return env.DEV || env.VITE_ATLAS_SPRING === 'same-origin' ? 'spring' : 'off'
}

async function request(path, options = {}) {
  const response = await fetch(path, {credentials: 'same-origin', cache: 'no-store',
    redirect: 'error', signal: AbortSignal.timeout(12000), ...options})
  if (!response.ok) throw Object.assign(new Error('요청 오류'), {status:response.status})
  if (response.status === 204) return null
  const type = response.headers.get('content-type') || ''
  if (type.includes('text/html')) throw new Error('백엔드 연결 확인 필요')
  return type.includes('application/json') ? response.json() : response.text()
}

export function springCommunity() {
  async function change(path, method, body) {
    // 로그인·로그아웃 시 CSRF 토큰이 바뀌므로 도중에 이전 토큰을 재사용하지 않는다.
    const csrf = await request('/api/members/csrf')
    const headers = {'X-CSRF-TOKEN': csrf.token}
    if (body && !(body instanceof URLSearchParams)) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(body)
    }
    return request(path, {method, headers, body})
  }
  let session = null
  const view = p => ({id: p.id, title: p.title, content: p.content,
    nickname: '회원 ' + p.writerId, created_at:p.createdDate, modified_at:p.modifiedDate,
    views:p.viewCnt, mine:session?.id === p.writerId})
  return {
    async current() {
      const user = await request('/api/members/session')
      session = user.id ? {id:user.id, label:user.loginId} : null
      return session
    },
    register: async ({account, password, nickname, gender, birthday}) => {
      await change('/api/members/signup', 'POST', {loginId:account, password, name:nickname, gender, birthday})
      return 'login'
    },
    login: ({account, password}) => change('/login','POST',new URLSearchParams({loginId:account,password})),
    logout: () => change('/logout','POST'),
    async list(query, page) {
      const result = await request('/api/posts/page?' + new URLSearchParams({query,page}))
      return {items:result.items.map(view), hasMore:result.hasMore}
    },
    read: async id => view(await request('/api/posts/' + id)),
    create: data => change('/api/posts','POST',data),
    edit: (id, data) => change('/api/posts/' + id,'PUT',data),
    remove: id => change('/api/posts/' + id,'DELETE')
  }
}

// 외부 브라우저에서 링크를 열 수도 있다. 주소에 들어온 값으로 로그인 여부를 판단하지 않는다.
export function emailReturn(url) {
  const query = new URLSearchParams(url.search)
  const hash = new URLSearchParams(url.hash.slice(1))
  const failed = [query,hash].some(params=>params.has('error') || params.has('error_code'))
  if (failed) return 'invalid'
  if (query.has('code') || hash.has('access_token')) return 'confirm'
  return null
}

function confirmationUrl() {
  return location.origin + location.pathname
}

export function supabaseCommunity(client) {
  async function unwrap(call) {
    const {data, error} = await call
    if (error) throw error
    return data
  }
  const rpc = (name, params) => unwrap(client.rpc('atlas_' + name, params))
  const required = value => {
    if (value == null) throw Object.assign(new Error('사용할 수 없는 글'), {status:404})
    return value
  }
  return {
    async current() {
      const {session} = await unwrap(client.auth.getSession())
      if (!session) return null
      const {user} = await unwrap(client.auth.getUser())
      return {id:user.id, label:String(user.user_metadata?.nickname || '회원').slice(0,20)}
    },
    async register({account,password,nickname}) {
      const {session} = await unwrap(client.auth.signUp({
        email:account, password, options:{data:{nickname}, emailRedirectTo:confirmationUrl()}
      }))
      return session ? 'signed-in' : 'email'
    },
    resend: account => unwrap(client.auth.resend({
      type:'signup', email:account, options:{emailRedirectTo:confirmationUrl()}
    })),
    login: ({account,password}) => unwrap(client.auth.signInWithPassword({email:account, password})),
    logout: () => unwrap(client.auth.signOut({scope:'local'})),
    async list(query, page) {
      const items = await rpc('feed',{p_query:query,p_page:page})
      return {items:items.slice(0,10),hasMore:items.length > 10}
    },
    read: async id => required((await rpc('read',{p_id:id}))[0]),
    create: async ({title,content}) => required(await rpc('create',{p_title:title,p_content:content})),
    edit: async (id,{title,content}) => required(await rpc('edit',{p_id:id,p_title:title,p_content:content})),
    remove: async id => required(await rpc('remove',{p_id:id}))
  }
}

export async function connectCommunity(mode, env) {
  if (mode === 'spring') return springCommunity()
  if (mode !== 'supabase') throw new Error('게시판 미연결')
  const {createClient} = await import('@supabase/supabase-js')
  const client = createClient(env.VITE_ATLAS_SUPABASE_URL.trim(), env.VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY.trim(), {
    auth: {flowType:'pkce', persistSession:true, storage:sessionStorage, detectSessionInUrl:false},
    global: {fetch: (url, opts) => fetch(url, {...opts, signal:opts?.signal || AbortSignal.timeout(15000)})}
  })
  return supabaseCommunity(client)
}
