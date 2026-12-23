import {setTimeout as pause} from 'node:timers/promises'

// 배포 전 읽기 요청에만 쓴다. 회원가입·메일 발송은 재시도하지 않는다.
export async function probe(url, options, request = fetch, wait = pause) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await request(url, {...options, redirect:'error', signal:AbortSignal.timeout(17000)})
      if (![502,503,504].includes(result.status) || attempt === 2) return result
      await result.body?.cancel()
    } catch (error) {
      if (attempt === 2 || (error.name !== 'TimeoutError' && !['ECONNRESET','ETIMEDOUT','EAI_AGAIN'].includes(error.cause?.code))) throw error
    }
    await wait(1000 * 2 ** attempt)
  }
}

// 로그인 없이 공개되는 설정만 확인한다. SMTP 연결이나 실제 메일 수신을 판정할 수는 없다.
export async function checkSignupPolicy(endpoint, publicKey, request = fetch) {
  const response = await probe(new URL('/auth/v1/settings', endpoint), {
    headers: {apikey: publicKey}
  }, request)
  if (!response.ok) throw new Error('Supabase 가입 정책 조회 실패 HTTP ' + response.status)
  const settings = await response.json()
  if (settings?.disable_signup !== false || settings.external?.email !== true) {
    throw new Error('Supabase 이메일 회원가입 허용 여부를 확인하세요.')
  }
  if (settings.mailer_autoconfirm !== false) {
    throw new Error('Supabase 가입 이메일 확인이 필수인지 확인하세요.')
  }
}
