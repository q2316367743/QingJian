import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHashHistory } from 'vue-router'
import TDesign from 'tdesign-vue-next'
import 'tdesign-vue-next/es/style/index.css'
import App from './App.vue'
import AppIcon from './components/common/AppIcon.vue'
import { routes } from './router'
import { installFfmpegBridge } from './lib/ffmpegBridge'
import { initTheme } from './lib/theme'
import { useAppStore } from './stores/app'
import './styles/main.css'

// 先应用主题再挂载，避免首屏闪白
initTheme()

const app = createApp(App)
const router = createRouter({ history: createWebHashHistory(), routes })

app.use(createPinia())
app.use(TDesign)
app.component('TIcon', AppIcon)
app.use(router)
app.mount('#app')

const store = useAppStore()
void store.subscribe().catch(() => undefined)
void store.bootstrap()

void installFfmpegBridge()
  .then((cleanup) => {
    window.addEventListener('pagehide', cleanup, { once: true })
  })
  .catch(() => undefined)
