// 웹 배포본과 로컬 개발 서버가 같은 공간 자료 경로를 구성한다.
export const PROJECT = 'https://ftmeorpmpdjklymzvnha.supabase.co'
export const HOST = 'https://shelter-atlas-jsb3182.web.app'
export const STORAGE = PROJECT + '/storage/v1/object/public/atlas-map/'

export function dataBase(env = {}) {
  const url = env.VITE_ATLAS_DATA_URL
  if (url === undefined) return (env.BASE_URL || '/') + 'data/'
  if (!url.startsWith(STORAGE) || !/^v[1-9]\d*\/$/.test(url.slice(STORAGE.length))) {
    throw Error('shelter-atlas 공간 자료 버전 주소를 확인하세요.')
  }
  return url
}

export const dataRoot = dataBase(import.meta.env)
