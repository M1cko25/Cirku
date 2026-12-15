import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createDesktopPlatform, createMockPlatform, installPlatform, isTauri } from '@cirku/ui'
import App from './App.vue'
import { router } from './router'
import './style.css'

const app = createApp(App)
app.use(createPinia())
app.use(router)
// In `npm run dev:web` (plain browser) there is no Tauri, so use the mock platform.
installPlatform(app, isTauri() ? createDesktopPlatform() : createMockPlatform())
app.mount('#app')
