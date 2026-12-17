// Node worker_threads entry for guest boards in headless tests and tools (ADR-045). The app's
// sim worker uses `guest.worker.ts` instead. jiti runs the TypeScript sources directly.
import { workerData } from 'node:worker_threads'
import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url)
const { runGuest } = await jiti.import('./runGuest.ts')
const { loadPyodide } = await import('pyodide')
await runGuest(workerData, { loadPyodide })
