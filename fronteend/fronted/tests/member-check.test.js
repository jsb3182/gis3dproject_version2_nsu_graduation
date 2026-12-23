import test from 'node:test'
import assert from 'node:assert/strict'
import {verifyMember} from '../scripts/member-check.mjs'

function fixture() {
  let confirmed = false, session = null, nickname, saved
  const events = []
  const user = {
    async register(input) {
      events.push('register')
      nickname = input.nickname
      return 'email'
    },
    async current() {return session},
    async login() {
      events.push('login')
      if (!confirmed) throw Object.assign(new Error(),{code:'email_not_confirmed'})
      session = {label:nickname}
    },
    async logout() {events.push('logout'); session = null},
    async create(data) {
      events.push('create')
      saved = {...data,id:'created'}
      return saved.id
    },
    async read(id) {return {...saved,mine:id === saved.id}},
    async edit(id,data) {
      assert.equal(id,saved.id)
      events.push('edit')
      saved = {...saved,...data}
    },
    async remove(id) {
      assert.equal(id,'created')
      events.push('remove')
      saved = null
    }
  }
  const guest = {
    async read() {return {...saved,mine:false}},
    async list() {return {items:[{id:'unrelated'},...(saved ? [saved] : [])]}}
  }
  const input = {user,guest,progress:()=>{},confirmEmail:async()=>{events.push('confirm');confirmed=true}}
  return {events,input}
}

test('운영 점검은 메일 확인을 기다리고 새로 만든 글만 수정·삭제한다',async()=>{
  const {input,events} = fixture()
  await verifyMember(input)
  assert.deepEqual(events,['register','login','confirm','login','create','edit','remove','logout'])
})

test('인증 전 로그인 허용이나 인증 취소 시 게시판을 수정하지 않는다',async()=>{
  const first = fixture()
  first.input.user.login = async()=>{}
  await assert.rejects(verifyMember(first.input))
  assert.deepEqual(first.events,['register','logout'])
  const second = fixture()
  second.input.confirmEmail = async()=>{throw new Error('취소')}
  await assert.rejects(verifyMember(second.input),/취소/)
  assert.deepEqual(second.events,['register','login'])
})

test('글 작성 이후 조회가 실패해도 이번 글을 정리하고 로그아웃한다', async()=>{
  const {input,events} = fixture()
  input.guest.read = async()=>{throw new Error('조회 실패')}
  await assert.rejects(verifyMember(input),/조회 실패/)
  assert.deepEqual(events.slice(-3),['create','remove','logout'])
})

test('삭제 실패를 숨기지 않고 계정 로그아웃을 수행한다', async()=>{
  const {input,events} = fixture()
  input.user.remove = async()=>{throw new Error('삭제 실패')}
  await assert.rejects(verifyMember(input),{cause:'cleanup'})
  assert.equal(events.at(-1),'logout')
})
