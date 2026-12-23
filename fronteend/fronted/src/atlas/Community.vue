<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { X, ArrowLeft, ChevronLeft, ChevronRight, Search, SquarePen, LogOut, UserRound, Eye, LoaderCircle, MessageSquareText } from '@lucide/vue'
import { connectCommunity } from '../api/community.js'
import './community.css'

const props = defineProps({mode:{type:String,required:true}})
const emit = defineEmits(['session','close'])
const dialog = ref(), titleEl = ref(), busy = ref(false), error = ref(''), info = ref('')
const page = ref(0), hasMore = ref(false), items = shallowRef([]), query = ref(''), filter = ref('')
const selected = shallowRef(), user = shallowRef(), screen = ref('list')
const account = ref(''), nickname = ref(''), password = ref(''), repeat = ref('')
const birthday = ref(''), gender = ref(''), title = ref(''), content = ref('')
const remote = computed(() => props.mode === 'supabase')
const emailInput = ref(), cooldown = ref(0)
const externalMail = import.meta.env.VITE_ATLAS_EMAIL_DELIVERY === 'verified'
let countdown
function pauseResend() {
  clearInterval(countdown)
  cooldown.value = 60
  countdown = setInterval(() => {
    if (--cooldown.value <= 0) clearInterval(countdown)
  },1000)
}
onUnmounted(() => clearInterval(countdown))
const signup = computed(() => screen.value === 'signup')
const form = computed(() => ['login','signup'].includes(screen.value))
const heading = computed(() => ({list:'지역 게시판', read:'게시글', create:'새 글 쓰기', edit:'게시글 수정',
  login:'로그인', signup:'회원가입', account:'내 계정', remove:'게시글 삭제', discard:'작성을 취소할까요?'}[screen.value]))
const date = value => new Date(value).toLocaleDateString('ko-KR',{year:'numeric',month:'short',day:'numeric'})
let client, afterLogin = 'list', previous = 'list', loaded = false
function show(name, notice = '') {
  if (form.value) password.value = repeat.value = ''
  screen.value = name
  error.value = ''
  info.value = notice
  nextTick(() => { if (dialog.value?.open) {dialog.value.scrollTop = 0; titleEl.value?.focus()} })
}
function session(value) { user.value = value; emit('session',value) }
let connecting
async function ensureClient() {
  if (!connecting) connecting = connectCommunity(props.mode,{
    VITE_ATLAS_SUPABASE_URL:import.meta.env.VITE_ATLAS_SUPABASE_URL,
    VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY:import.meta.env.VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY
  }).catch(e => { connecting = null; throw e })
  client = await connecting
}
onMounted(async () => {
  try {
    await ensureClient()
    const current = await client.current()
    if (!dialog.value?.open) session(current)
  } catch { /* 지도는 인증 서버가 중단되어도 계속 사용할 수 있다. */ }
})
async function run(action) {
  if (busy.value) return
  error.value = info.value = ''
  busy.value = true
  try { await ensureClient(); await action() }
  catch (e) {
    if (e.status === 401 || e.code === 'invalid_credentials') {
      session(null)
      error.value = screen.value === 'login' ? '로그인 정보를 확인해 주세요.' : '세션이 만료됐습니다. 다시 로그인해 주세요.'
    } else if (e.code === 'email_not_confirmed') error.value = '받은 편지함에서 이메일 인증을 완료해 주세요.'
    else if (e.code === 'email_address_not_authorized') error.value = '현재 인증 메일은 프로젝트 팀 주소로만 발송됩니다. 게시판 조회와 지도는 로그인 없이 이용할 수 있습니다.'
    else if (e.code === 'email_address_invalid') error.value = '사용할 수 있는 이메일 주소를 입력해 주세요.'
    else if (e.code === 'over_email_send_rate_limit') error.value = '인증 메일 발송 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.'
    else if (e.status === 429) error.value = '요청이 많습니다. 잠시 후 다시 시도해 주세요.'
    else if (e.status === 403 || e.code === '42501') error.value = '변경 권한이 없습니다. 로그인 상태를 확인해 주세요.'
    else if (e.status === 404) error.value = '삭제됐거나 변경할 수 없는 글입니다.'
    else if (e.status === 400 || e.status === 422) error.value = signup.value ? '가입 정보와 중복 여부를 확인해 주세요.' : '입력 정보를 확인해 주세요.'
    else error.value = '게시판 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.'
  } finally { busy.value = false }
}
async function list(index = 0, search = filter.value, notice = '') {
  const data = await client.list(search,index)
  if (index && !data.items.length) return list(index - 1,search,notice)
  items.value = data.items
  hasMore.value = data.hasMore
  page.value = index
  filter.value = query.value = search
  loaded = true
  show('list',notice)
}
// 같은 탭의 주소 이동으로 작성 내용이나 확인 중인 작업을 잃지 않게 한다.
function navigationBlocked() {
  return busy.value || ['create','edit','discard','remove'].includes(screen.value)
}
function closeForNavigation() {
  if (dialog.value.open && !navigationBlocked()) dialog.value.close()
}
async function open(initial = 'list', notice = '') {
  if (dialog.value.open && navigationBlocked()) return
  loaded = false
  items.value = []
  page.value = 0
  hasMore.value = false
  query.value = filter.value = ''
  selected.value = null
  afterLogin = 'list'
  show(initial,notice)
  if (!dialog.value.open) dialog.value.showModal()
  await run(async () => {
    session(await client.current())
    if (initial === 'list') await list(0,'',notice)
    else show(user.value ? 'account' : initial,notice)
  })
}
function clearPrivate() {
  password.value = repeat.value = nickname.value = account.value = birthday.value = gender.value = ''
  title.value = content.value = ''
  selected.value = null
  emit('close')
}
function dismiss() {
  if (busy.value) return
  if (['create','edit'].includes(screen.value) && (title.value || content.value)) {
    previous = screen.value
    return show('discard')
  }
  dialog.value.close()
}
function back() {
  if (screen.value === 'discard') return show(previous)
  if (screen.value === 'remove') return show('read')
  if (screen.value === 'signup') return show('login')
  if (screen.value === 'create' || screen.value === 'edit') {
    if (title.value || content.value) { previous = screen.value; return show('discard') }
  }
  afterLogin = 'list'
  run(() => list(page.value))
}
function compose(edit = false) {
  if (!user.value) { afterLogin = 'create'; return show('login','로그인하면 글을 쓸 수 있습니다.') }
  title.value = edit ? selected.value.title : ''
  content.value = edit ? selected.value.content : ''
  show(edit ? 'edit' : 'create')
}
async function resendEmail() {
  if (!remote.value || cooldown.value || !emailInput.value?.reportValidity()) return
  await run(async () => {
    await client.resend(account.value.trim())
    pauseResend()
    info.value = '인증 대기 중인 계정이면 메일을 다시 보냈습니다. 스팸함도 확인해 주세요.'
  })
}
async function authenticate() {
  if (!password.value.trim()) { error.value = '비밀번호를 입력해 주세요.'; return }
  if (signup.value) {
    if (!nickname.value.trim()) { error.value = '닉네임을 입력해 주세요.'; return }
    if (password.value !== repeat.value) { error.value = '비밀번호가 일치하지 않습니다.'; return }
    if (new TextEncoder().encode(password.value).length > 72) { error.value = '비밀번호는 72바이트 이하로 입력해 주세요.'; return }
    const state = await client.register({account:account.value.trim(),password:password.value,
      nickname:nickname.value.trim(),gender:gender.value,birthday:birthday.value})
    if (state === 'email') pauseResend()
    if (state !== 'signed-in') return show('login',state === 'email'
      ? '인증 메일을 확인한 후 로그인해 주세요. 이미 가입했다면 바로 로그인할 수 있습니다.' : '가입이 완료됐습니다. 로그인해 주세요.')
  } else await client.login({account:account.value.trim(),password:password.value})
  password.value = repeat.value = ''
  session(await client.current())
  if (afterLogin === 'create') { afterLogin = 'list'; compose(); return }
  await list(0,'','로그인했습니다.')
}
async function logout() {
  await client.logout()
  session(null)
  await list(0,'','로그아웃했습니다.')
}
async function read(id) {
  selected.value = await client.read(id)
  show('read')
}
async function save() {
  const data = {title:title.value.trim(),content:content.value.trim()}
  if (!data.title || !data.content) { error.value = '제목과 내용을 입력해 주세요.'; return }
  if (screen.value === 'edit') await client.edit(selected.value.id,data)
  else await client.create(data)
  title.value = content.value = ''
  show('list','게시글을 저장했습니다.')
  loaded = false
  await list(0,'','게시글을 저장했습니다.')
}
async function remove() {
  await client.remove(selected.value.id)
  selected.value = null
  show('list')
  loaded = false
  await list(page.value,filter.value,'게시글을 삭제했습니다.')
}
defineExpose({open,closeForNavigation})
</script>

<template>
  <dialog class="community" ref="dialog" :class="{compact: form || ['account','remove','discard'].includes(screen)}"
    @cancel.prevent="dismiss" @close="clearPrivate" aria-labelledby="community-title">
    <header>
      <button v-if="screen !== 'list'" class="plain" aria-label="뒤로" @click="back" :disabled="busy"><ArrowLeft/></button>
      <MessageSquareText v-else class="board-symbol"/>
      <h2 id="community-title" ref="titleEl" tabindex="-1">{{heading}}</h2>
      <button class="plain end" aria-label="게시판 닫기" @click="dismiss" :disabled="busy"><X/></button>
    </header>
    <div class="board-body" :aria-busy="busy">
      <div v-if="error" role="alert" class="board-error">{{error}}</div>
      <div v-if="info" role="status" class="board-info">{{info}}</div>
      <div v-if="busy" role="status" class="board-loading"><LoaderCircle class="spinner" :size="17"/>처리 중입니다.</div>
      <template v-if="screen === 'list'">
        <div class="board-bar">
          <form role="search" @submit.prevent="run(() => list(0,query.trim()))">
            <input v-model="query" aria-label="글 제목 검색" placeholder="글 제목 검색" type="search" maxlength="80">
            <button class="plain" aria-label="게시글 검색" :disabled="busy"><Search/></button>
          </form>
          <button class="plain member-link" @click="show(user ? 'account' : 'login')" :disabled="busy"><UserRound/>{{user ? '내 계정' : '로그인'}}</button>
          <button class="primary" @click="compose()" :disabled="busy"><SquarePen/>글쓰기</button>
        </div>
        <div class="post-list" v-if="loaded && items.length">
          <button v-for="post in items" :key="post.id" @click="run(() => read(post.id))" :disabled="busy">
            <span class="row-title">{{post.title}}<small v-if="post.mine">내 글</small></span>
            <span class="board-meta">{{post.nickname}}<time>{{date(post.created_at)}}</time><span><Eye/>{{post.views}}</span></span>
          </button>
        </div>
        <div v-else-if="!busy" class="board-empty">
          <strong>{{error ? '목록을 불러올 수 없습니다.' : filter ? '검색 결과가 없습니다.' : '아직 등록된 글이 없습니다.'}}</strong>
          <button v-if="error || filter" class="plain link" @click="run(() => list(0,''))">{{error ? '다시 시도' : '전체 글 보기'}}</button>
          <p v-else>대피소 위치나 이용 환경에 대한 의견을 남겨 주세요.</p>
        </div>
        <footer v-if="page || hasMore" class="board-pages">
          <button class="plain" aria-label="이전 페이지" @click="run(() => list(page-1))" :disabled="busy || !page"><ChevronLeft/></button>
          {{page+1}}
          <button class="plain" aria-label="다음 페이지" @click="run(() => list(page+1))" :disabled="busy || !hasMore"><ChevronRight/></button>
        </footer>
        <small class="board-foot">회원이 작성한 글입니다. 재난 시에는 관계기관의 안내를 확인하세요.</small>
      </template>
      <form v-else-if="form" class="board-form" @submit.prevent="run(authenticate)">
        <small v-if="remote && signup">{{externalMail
          ? '인증 링크를 받을 이메일을 입력해 주세요. 게시판에는 닉네임만 공개됩니다.'
          : '현재 인증 메일은 프로젝트 팀 주소로만 발송됩니다. 게시판 글은 누구나 읽을 수 있습니다.'}}</small>
        <label>{{remote ? '이메일' : '아이디'}}
          <input ref="emailInput" v-model.trim="account" :type="remote ? 'email' : 'text'" autocomplete="username" required
            :pattern="!remote && signup ? '[a-zA-Z0-9_.\\-]{4,20}' : undefined" :maxlength="remote ? 254 : 20"
            :placeholder="remote ? '이메일 주소' : signup ? '영문, 숫자, 점, 밑줄, 하이픈 4~20자' : '아이디'">
        </label>
        <label v-if="signup">닉네임<input v-model="nickname" maxlength="20" required autocomplete="nickname" placeholder="공개할 닉네임"></label>
        <label>비밀번호<input v-model="password" type="password" :autocomplete="signup ? 'new-password' : 'current-password'"
          :minlength="signup ? 10 : 1" :placeholder="signup ? '10자 이상' : '비밀번호'" required></label>
        <label v-if="signup">비밀번호 확인<input v-model="repeat" type="password" autocomplete="new-password" required></label>
        <div v-if="signup && !remote" class="legacy-fields">
          <label>생년월일<input v-model="birthday" type="date" required :max="new Date().toISOString().slice(0,10)"></label>
          <label>성별<select v-model="gender" required><option disabled value="">선택</option><option value="M">남성</option><option value="F">여성</option></select></label>
        </div>
        <button class="primary" :disabled="busy">{{signup ? '가입하기' : '로그인'}}</button>
        <button v-if="remote && !signup" type="button" class="plain link" :disabled="busy || cooldown > 0" @click="resendEmail">
          인증 메일 다시 받기{{cooldown ? ' (' + cooldown + '초 후)' : ''}}
        </button>
        <button type="button" class="plain link" :disabled="busy" @click="show(signup ? 'login' : 'signup')">{{signup ? '로그인으로 돌아가기' : '회원가입'}}</button>
      </form>
      <template v-else-if="screen === 'account'">
        <strong class="account-label">{{user?.label}}</strong>
        <button class="secondary" @click="run(logout)" :disabled="busy"><LogOut/>로그아웃</button>
      </template>
      <template v-else-if="screen === 'read'">
        <h3 class="post-heading">{{selected.title}}</h3>
        <div class="board-meta">{{selected.nickname}}<time>{{date(selected.created_at)}}</time><span><Eye/>{{selected.views}}</span><span v-if="selected.modified_at">수정됨</span></div>
        <p class="post-text">{{selected.content}}</p>
        <footer><button class="secondary" @click="back" :disabled="busy">목록</button>
          <template v-if="selected.mine && user">
            <button class="plain end danger" @click="show('remove')" :disabled="busy">삭제</button>
            <button class="primary" @click="compose(true)" :disabled="busy">수정</button>
          </template>
        </footer>
      </template>
      <template v-else-if="screen === 'remove' || screen === 'discard'">
        <p>{{screen === 'remove' ? '이 글을 삭제하면 게시판에서 사라집니다. 삭제할까요?' : '저장하지 않은 내용은 사라집니다.'}}</p>
        <footer><button class="secondary" @click="back" :disabled="busy">돌아가기</button>
          <button v-if="screen === 'remove'" class="primary destructive" :disabled="busy" @click="run(remove)">삭제하기</button>
          <button v-else class="primary destructive" :disabled="busy" @click="title = content = ''; run(() => list(page))">작성 취소</button>
        </footer>
      </template>
      <form v-else class="board-form" @submit.prevent="run(save)">
        <label>제목<input v-model="title" maxlength="200" placeholder="제목을 입력하세요" required></label>
        <label>내용<textarea v-model="content" maxlength="10000" placeholder="전화번호나 개인 정보는 적지 마세요." rows="8" required></textarea></label>
        <small>등록한 글은 누구나 볼 수 있습니다.</small>
        <footer><button type="button" class="secondary" @click="back" :disabled="busy">취소</button>
          <button class="primary" :disabled="busy">{{screen === 'edit' ? '수정 저장' : '등록하기'}}</button>
        </footer>
      </form>
    </div>
  </dialog>
</template>
