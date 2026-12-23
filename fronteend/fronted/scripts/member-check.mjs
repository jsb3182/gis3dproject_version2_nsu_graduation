import {randomBytes} from 'node:crypto'

// Mailpit 검사와 운영 점검이 같은 공개 회원 API를 호출한다. 메일함 접근은 호출자가 맡는다.
export async function verifyMember({user, guest, account, password, confirmEmail, progress}) {
  const run = randomBytes(6).toString('hex')
  const nickname = '가입점검' + run
  const title = '게시판 기능 점검 ' + run
  const verify = valid => { if (!valid) throw new Error('검증 결과 불일치') }
  let id, loggedIn = false
  try {
    progress('인증 메일 가입 신청')
    const state = await user.register({account,password,nickname})
    loggedIn = state === 'signed-in'
    verify(state === 'email' && !await user.current())
    progress('인증 전 로그인 차단')
    try {
      await user.login({account,password})
      loggedIn = true
    } catch (error) {
      if (error.code !== 'email_not_confirmed') throw error
    }
    verify(!loggedIn && !await user.current())
    await confirmEmail()
    progress('인증 후 로그인과 신규 회원 확인')
    await user.login({account,password})
    loggedIn = true
    // 기존 계정이면 공개 글을 쓰지 않는다.
    verify((await user.current())?.label === nickname)
    progress('테스트 글 등록과 비회원 조회')
    id = await user.create({title,content:'가입 후 게시판 동작을 확인하고 있습니다.'})
    verify((await user.read(id)).mine && !(await guest.read(id)).mine)
    const find = async () => (await guest.list(title,0)).items.some(item=>item.id === id)
    verify(await find())
    progress('작성자 수정과 공개 내용 확인')
    const content = '게시판 수정 기능을 확인하고 있습니다.'
    await user.edit(id,{title,content})
    verify((await guest.read(id)).content === content)
    progress('테스트 글 삭제와 목록 확인')
    await user.remove(id)
    const deleted = id
    id = null
    verify(!(await guest.list(title,0)).items.some(item=>item.id === deleted))
  } finally {
    // 중간 단계가 실패해도 이번 요청이 돌려준 글 ID만 정리한다.
    try {
      if (id) {
        try { await user.remove(id) }
        catch { throw new Error('테스트 글 정리 확인 필요', {cause:'cleanup'}) }
      }
    } finally {
      if (loggedIn) await user.logout()
    }
  }
  progress('로그아웃 후 세션 종료 확인')
  verify(!await user.current())
}
