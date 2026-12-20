import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// Multi-page static site: `npm run build -w @cirku/site` writes apps/site/dist (any static host).
// Dev: `npm run dev -w @cirku/site` at http://127.0.0.1:4322. Deployed to GitHub Pages by .github/workflows/pages.yml.
export default defineConfig({
  // Relative asset paths so the same build works at a domain root or under /Cirku/ on GitHub Pages.
  base: './',
  server: { host: '127.0.0.1', port: 4322, strictPort: true },
  preview: { host: '127.0.0.1', port: 4322, strictPort: true },
  build: {
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'index.html'),
        docs: resolve(__dirname, 'docs/index.html'),
        gettingStarted: resolve(__dirname, 'docs/getting-started.html'),
        ownSupabase: resolve(__dirname, 'docs/own-supabase.html'),
      },
    },
  },
  test: { name: 'site', environment: 'node' },
})
