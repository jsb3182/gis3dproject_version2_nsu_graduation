import {randomBytes} from 'node:crypto'

// 관리자 API 없이 가입 직후의 세션과 다시 로그인한 세션을 각각 확인한다.
export async function verifyMember({user, guest, account, password, progress}) {
  const run = randomBytes(6).toString('hex')
  const nickname = '가입점검' + run
  const title = '게시판 기능 점검 ' + run
  const verify = valid => { if (!valid) throw new Error('검증 결과 불일치') }
  let id, loggedIn = false
  try {
    progress('가입 직후 세션과 공개 닉네임 확인')
    const state = await user.register({account,password,nickname})
    loggedIn = state === 'signed-in'
    verify(loggedIn)
    const member = await user.current()
    verify(member?.id && member.label === nickname && !await guest.current())
    progress('로그아웃 후 같은 계정으로 다시 로그인')
    await user.logout()
    loggedIn = false
    verify(!await user.current())
    await user.login({account,password})
    loggedIn = true
    verify((await user.current())?.id === member.id)
    progress('테스트 글 등록과 비회원 조회')
    id = await user.create({title,content:'가입 후 게시판 동작을 확인하고 있습니다.'})
    verify((await user.read(id)).mine && !(await guest.read(id)).mine)
    const find = async postId => (await guest.list(title,0)).items.some(item=>item.id === postId)
    verify(await find(id))
    progress('작성자 수정과 공개 내용 확인')
    const content = '게시판 수정 기능을 확인하고 있습니다.'
    await user.edit(id,{title,content})
    verify((await guest.read(id)).content === content)
    progress('테스트 글 삭제와 목록 확인')
    await user.remove(id)
    const deleted = id
    id = null
    verify(!await find(deleted))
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
