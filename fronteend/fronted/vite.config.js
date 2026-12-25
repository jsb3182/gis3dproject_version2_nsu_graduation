import {dataBase} from './src/atlas/endpoints.js'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import { communityMode } from './src/api/community.js'
import vue from '@vitejs/plugin-vue'
import { viteStaticCopy } from 'vite-plugin-static-copy'

// Keep Cesium out of the initial map bundle. All workers are served on our own origin.
export default defineConfig({
  base: process.env.PAGES_BASE || '/',
  plugins: [
    // 잘못된 주소나 관리자 키가 소스 번들에 들어가기 전에 중단한다.
    {name:'atlas-public-config', config(_, {mode}) {
      const env = loadEnv(mode,process.cwd(),'VITE_ATLAS_')
      dataBase(env)
      const backend = communityMode(env)
      if (process.env.PAGES_BASE && backend === 'spring') {
        throw new Error('Pages에서는 같은 출처의 Spring 세션을 사용할 수 없습니다.')
      }
    }},
    vue(),
    viteStaticCopy({
      targets: ['index.js', 'Workers', 'Assets', 'ThirdParty', 'Widgets'].map(file => ({
        src: 'node_modules/cesium/Build/Cesium/' + file, dest: 'cesium', rename: { stripBase: 4 },
        // 브이월드와 OSM만 사용한다. Cesium 배포본에서 Ion 기본 토큰을 초기화하는 문자열만 비운다.
        transform: file === 'index.js' ? source => source.replace(
          /([\w$]+)="eyJ[\w-]+\.[\w-]+\.[\w-]+"(?=,[\w$]+=\{\};[\w$]+\.defaultAccessToken=\1;)/, '$1=""'
        ) : undefined
      }))
    })
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: '127.0.0.1', port: 5173,
    proxy: {
      '/api-geoserver': {
        target: 'http://localhost:8080', changeOrigin: true,
        rewrite: path => path.replace(/^\/api-geoserver/, '/geoserver')
      },
      '^/(api/|login$|logout$)': { target: 'http://127.0.0.1:8081', changeOrigin: true }
    }
  }
})
