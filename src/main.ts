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

// 等 ffmpeg 桥就绪后再挂载，避免启动阶段的探测请求落在监听注册之前
async function boot(): Promise<void> {
  try {
    const cleanup = await installFfmpegBridge()
    window.addEventListener('pagehide', cleanup, { once: true })
  } catch {
    // 桥接装不上时照常挂载，视频处理会按超时给结论
  }
  app.mount('#app')
  const store = useAppStore()
  void store.subscribe().catch(() => undefined)
  void store.bootstrap()
}

void boot()
