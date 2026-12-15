import * as Comlink from 'comlink'
import type { AvrWorkerApi } from './avrWorkerApi'

export interface AvrWorkerHandle {
  readonly worker: Worker
  readonly api: Comlink.Remote<AvrWorkerApi>
  /** Release the Comlink proxy and terminate the underlying Web Worker. */
  dispose(): void
}

/** Wrap an existing Worker or Comlink Endpoint (e.g. MessagePort) as an AvrWorkerApi proxy. */
export function wrapAvrWorker(endpoint: Comlink.Endpoint): Comlink.Remote<AvrWorkerApi> {
  return Comlink.wrap<AvrWorkerApi>(endpoint)
}

/**
 * Spawn a dedicated module Web Worker running `avr.worker.ts` and wrap it with Comlink.
 * Uses `new URL('./avr.worker.ts', import.meta.url)` so Vite bundles it cleanly across OSes.
 */
export function createAvrWorker(): AvrWorkerHandle {
  const worker = new Worker(new URL('./avr.worker.ts', import.meta.url), { type: 'module' })
  const api = wrapAvrWorker(worker)
  return {
    worker,
    api,
    dispose() {
      api[Comlink.releaseProxy]()
      worker.terminate()
    },
  }
}
