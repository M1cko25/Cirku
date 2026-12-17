import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { templateCompilerOptions } from '@tresjs/core'

/**
 * Pyodide (Raspberry Pi Tier 1, ADR-047) ships with the app: its runtime files are served from
 * node_modules in dev and copied to `dist/pyodide/` in a build, so nothing downloads at run time.
 */
const PYODIDE_FILES = [
  'pyodide.asm.mjs',
  'pyodide.asm.wasm',
  'python_stdlib.zip',
  'pyodide-lock.json',
  'pyodide.mjs',
]

function pyodideAssets(): Plugin {
  const require = createRequire(import.meta.url)
  const dir = dirname(
    require.resolve('pyodide/package.json', {
      paths: [fileURLToPath(new URL('../../packages/emulators', import.meta.url))],
    }),
  )
  let outDir = 'dist'
  return {
    name: 'cirku-pyodide-assets',
    configResolved(config) {
      outDir = config.build.outDir
    },
    configureServer(server) {
      server.middlewares.use('/pyodide/', (req, res, next) => {
        const name = (req.url ?? '').split('?')[0]!.replace(/^\//, '')
        if (!PYODIDE_FILES.includes(name)) return next()
        const type = name.endsWith('.wasm')
          ? 'application/wasm'
          : name.endsWith('.mjs')
            ? 'text/javascript'
            : name.endsWith('.json')
              ? 'application/json'
              : 'application/zip'
        res.setHeader('Content-Type', type)
        res.end(readFileSync(join(dir, name)))
      })
    },
    closeBundle() {
      const target = join(fileURLToPath(new URL('.', import.meta.url)), outDir, 'pyodide')
      if (!existsSync(dirname(target))) return
      mkdirSync(target, { recursive: true })
      for (const name of PYODIDE_FILES) cpSync(join(dir, name), join(target, name))
    },
  }
}

// Tauri expects a fixed port and must not clear its Rust output.
const host = process.env.TAURI_DEV_HOST

const CROSS_ORIGIN_ISOLATION = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

/**
 * Vite only adds `server.headers` to full (200) responses. A 304 from the browser cache then
 * carries no COOP/COEP, and the webview keeps the headers it cached earlier, so a page cached
 * before these headers existed stays not cross-origin isolated (no SharedArrayBuffer for the Pi
 * and ESP32 guest boards). Setting them first, on every response, avoids that.
 */
function crossOriginIsolation(): Plugin {
  const setHeaders = (
    _req: unknown,
    res: { setHeader(name: string, value: string): unknown },
    next: () => void,
  ) => {
    for (const [name, value] of Object.entries(CROSS_ORIGIN_ISOLATION)) res.setHeader(name, value)
    next()
  }
  return {
    name: 'cirku-cross-origin-isolation',
    configureServer(server) {
      server.middlewares.use(setHeaders)
    },
    configurePreviewServer(server) {
      server.middlewares.use(setHeaders)
    },
  }
}

export default defineConfig({
  plugins: [
    crossOriginIsolation(),
    vue({ ...templateCompilerOptions }),
    tailwindcss(),
    pyodideAssets(),
  ],
  // Module workers: the sim worker starts guest-board workers, which load code on demand.
  worker: { format: 'es' },
  assetsInclude: ['**/*.glb'],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**'] },
    // Guest boards (ESP32 HAL, Pi) need SharedArrayBuffer, so the page must be cross-origin
    // isolated (ADR-045); the Tauri app sends the same headers (tauri.conf.json).
    headers: CROSS_ORIGIN_ISOLATION,
  },
  preview: { headers: CROSS_ORIGIN_ISOLATION },
  // .env files live in the repo root (see .env.example)
  envDir: '../..',
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    // WebView2 (Chromium) on Windows, WebKit on macOS and Linux
    target: process.env.TAURI_ENV_PLATFORM === 'windows' ? 'chrome110' : 'safari15',
    minify: !process.env.TAURI_ENV_DEBUG,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
  test: {
    name: 'desktop',
    environment: 'jsdom',
  },
})
