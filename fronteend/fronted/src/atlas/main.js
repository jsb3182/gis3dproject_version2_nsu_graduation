import { createApp } from 'vue'
import { createPinia } from 'pinia'
import '@fontsource-variable/noto-sans-kr'
import 'bootstrap/dist/css/bootstrap-reboot.min.css'
import 'ol/ol.css'
import './atlas.css'
import './districts.css'
import Atlas from './Atlas.vue'

createApp(Atlas).use(createPinia()).mount('#app')
