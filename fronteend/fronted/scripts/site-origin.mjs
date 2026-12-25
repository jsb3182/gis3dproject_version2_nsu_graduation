import assert from 'node:assert/strict'

// 배포 검사와 WMTS가 동일한 HTTPS 주소를 쓰도록 한 곳에서 결정한다.
export function siteOrigin(env) {
  if (env.ATLAS_HOSTING_ORIGIN !== undefined) {
    assert.match(env.ATLAS_HOSTING_ORIGIN, /^https:\/\/[a-z0-9-]+\.web\.app$/)
    return env.ATLAS_HOSTING_ORIGIN
  }
  const owner = env.GITHUB_REPOSITORY_OWNER || 'jsb3182'
  assert.match(owner, /^[A-Za-z0-9-]+$/)
  if (env.PAGES_BASE) return `https://${owner}.github.io`
  return env.VITE_ATLAS_SPRING === 'same-origin' ? 'http://127.0.0.1:8092' : 'http://127.0.0.1:4173'
}
