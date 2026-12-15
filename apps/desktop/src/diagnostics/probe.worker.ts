import { createRng } from '@cirku/sim-core'

// Step 0.9: proves Web Workers run in the webview and can import workspace packages.
self.onmessage = (event: MessageEvent<{ seed: number }>) => {
  const rng = createRng(event.data.seed)
  self.postMessage({ values: [rng.next(), rng.next(), rng.next()] })
}
