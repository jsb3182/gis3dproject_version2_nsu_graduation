import test from 'node:test'
import assert from 'node:assert/strict'
import {probe} from '../scripts/probe.mjs'

test('배포 사전 검사에서 일시적인 502와 시간 초과만 제한적으로 재시도한다', async () => {
  const delays = [], signals = []
  const response = await probe('https://test.invalid',{}, async (_,opts) => {
    signals.push(opts.signal)
    assert.equal(opts.redirect,'error')
    if (signals.length === 1) return new Response('',{status:502})
    if (signals.length === 2) throw new DOMException('timeout','TimeoutError')
    return new Response('ok')
  },ms=>delays.push(ms))
  assert.equal(await response.text(),'ok')
  assert.deepEqual(delays,[1000,2000])
  assert.equal(new Set(signals).size,3)
})

test('인증 오류와 할당량 제한은 즉시, 지속적인 공급자 장애는 세 번 후 실패로 돌려준다',async()=>{
  for (const status of [400,401,403,429,503,504]) {
    let attempts = 0
    const response = await probe('https://test.invalid',{},async()=>{
      attempts++
      return new Response('',{status})
    },()=>{})
    assert.equal(response.status,status)
    assert.equal(attempts,status >= 500 ? 3 : 1)
  }
})
