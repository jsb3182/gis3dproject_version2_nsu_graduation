import {setTimeout as pause} from 'node:timers/promises'

// 배포 전의 비회원 목록 조회와 지도 GET에만 쓴다. 회원가입·메일 발송은 재시도하지 않는다.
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
