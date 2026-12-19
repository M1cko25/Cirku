import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import { createApp, nextTick } from 'vue'
import { createPinia } from 'pinia'
import { createDesktopPlatform, createMockPlatform, installPlatform, isTauri } from '@cirku/ui'
import App from './App.vue'
import { router } from './router'
import {
  prepareCompilerForSplash,
  reportStartupError,
  reportStartupStatus,
  signalAppReady,
} from './services/startup'
import './style.css'

// The desktop window starts hidden behind the splash (ADR-070): report progress, then ask for
// the main window once the first view is mounted, or show the failure on the splash.
window.addEventListener('error', (ev) => void reportStartupError(ev.error ?? ev.message))
window.addEventListener('unhandledrejection', (ev) => void reportStartupError(ev.reason))

async function start() {
  void reportStartupStatus('Loading parts…')
  const app = createApp(App)
  app.use(createPinia())
  app.use(router)
  // In `npm run dev:web` (plain browser) there is no Tauri, so use the mock platform.
  installPlatform(app, isTauri() ? createDesktopPlatform() : createMockPlatform())
  void reportStartupStatus('Opening Cirku…')
  app.mount('#app')
  await router.isReady()
  await nextTick()
  // First launch copies the compiler data: do it behind the splash so its bar shows it.
  void reportStartupStatus('Preparing the Arduino compiler…')
  await prepareCompilerForSplash()
  await signalAppReady()
}

start().catch((err: unknown) => void reportStartupError(err))
