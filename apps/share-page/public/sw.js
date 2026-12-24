// GitHub Pages can't send response headers, and ESP32, ESP8266 and Raspberry Pi boards need
// SharedArrayBuffer, which browsers only give to pages with these two (ADR-114). This service worker
// adds them. It stores nothing and never touches requests to other sites.

// Shared Python runs in a worker: it may not reach any other site.
const WORKER_CSP = [
  "default-src 'none'",
  "script-src 'self' blob: 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "connect-src 'self'",
].join('; ')

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (new URL(request.url).origin !== self.location.origin) return
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return
  event.respondWith(withHeaders(request))
})

async function withHeaders(request) {
  const response = await fetch(request)
  if (response.type === 'opaqueredirect' || response.status === 0) return response
  const headers = new Headers(response.headers)
  headers.set('Cross-Origin-Opener-Policy', 'same-origin')
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
  if (request.destination === 'worker') headers.set('Content-Security-Policy', WORKER_CSP)
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
