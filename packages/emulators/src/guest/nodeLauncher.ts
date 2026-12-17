import { Worker } from 'node:worker_threads'
import type { GuestLauncher } from './GuestEmulator'

/**
 * Starts guest boards in Node worker threads (headless tests, `tools/perf`). Not for the app,
 * which starts them from its sim worker with `guest.worker.ts`.
 */
export function createNodeGuestLauncher(): GuestLauncher {
  return (init) => {
    const worker = new Worker(new URL('./nodeGuestEntry.mjs', import.meta.url), {
      workerData: init,
    })
    worker.unref()
    return {
      terminate() {
        void worker.terminate()
      },
    }
  }
}
