import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { viteStaticCopy } from 'vite-plugin-static-copy'

// Keep Cesium out of the initial map bundle. All workers are served on our own origin.
export default defineConfig({
  base: process.env.PAGES_BASE || '/',
  plugins: [
    vue(),
    viteStaticCopy({
      targets: ['index.js', 'Workers', 'Assets', 'ThirdParty', 'Widgets'].map(file => ({
        src: 'node_modules/cesium/Build/Cesium/' + file, dest: 'cesium', rename: { stripBase: 4 }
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
      '/api': { target: 'http://localhost:8081', changeOrigin: true }
    }
  }
})
