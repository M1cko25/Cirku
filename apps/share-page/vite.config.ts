import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { templateCompilerOptions } from '@tresjs/core'

// Static viewer. `npm run dev -w @cirku/share-page` serves it at http://127.0.0.1:4321/?s=<slug>
// (or /p/<slug>: the dev server falls back to index.html). Pages has no rewrites, so the
// hosted address is /Cirku/p/?s=<slug> (ADR-088); build it with `--base /Cirku/p/`.
// Env: VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY come from the repo root .env /
// .env.local (envDir) or, in CI, from process env (pages.yml). Process env wins in Vite.
export default defineConfig({
  plugins: [vue({ ...templateCompilerOptions })],
  envDir: '../..',
  // Built-in part models are .glb files bundled from @cirku/parts.
  assetsInclude: ['**/*.glb'],
  worker: { format: 'es' },
  server: { host: '127.0.0.1', port: 4321, strictPort: true },
  preview: { host: '127.0.0.1', port: 4321, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
  test: { name: 'share-page', environment: 'node' },
})
