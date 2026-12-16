import { defineConfig } from 'vitest/config'

// Static page. `npm run dev -w @cirku/share-page` serves it at http://127.0.0.1:4321/p/<slug>
// (the SPA fallback serves index.html for /p/*). It reads VITE_SUPABASE_URL and
// VITE_SUPABASE_PUBLISHABLE_KEY from the repo root .env / .env.local, like the app.
export default defineConfig({
  envDir: '../..',
  server: { host: '127.0.0.1', port: 4321, strictPort: true },
  preview: { host: '127.0.0.1', port: 4321, strictPort: true },
  test: { name: 'share-page', environment: 'node' },
})
