import * as Comlink from 'comlink'
import type { GuestLauncher } from '@cirku/emulators'
import guestWorkerUrl from '@cirku/emulators/guest-worker?worker&url'
import { createSimWorkerTarget } from './simWorkerApi'
import type { ScriptWorkerLauncher } from './scriptHost'

// The whole simulation (emulators, part bridges, world, circuit solve) runs here, off the
// render thread (ADR-031). The main thread only renders and sends user input.

/**
 * Starts a guest worker from inside this (sim) worker. In the desktop app (WebView2 + Tauri's
 * asset protocol) a worker created by a worker cannot load its script from the app's URL (the
 * load fails with a bare error event), but a blob worker can `import()` that URL. So a tiny blob
 * module queues the first messages, imports the guest entry (which sets `self.onmessage`) and
 * replays them.
 */
function startGuestWorker(): Worker {
  const entry = new URL(guestWorkerUrl, self.location.href).href
  const source =
    'const queued = []\n' +
    'const queue = (event) => queued.push(event)\n' +
    'self.onmessage = queue\n' +
    `await import(${JSON.stringify(entry)})\n` +
    'if (self.onmessage !== queue) for (const event of queued) self.onmessage?.(event)\n'
  const blobUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  const worker = new Worker(blobUrl, { type: 'module' })
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000)
  return worker
}

/**
 * Guest boards (ESP32 HAL sketches, Raspberry Pi Python) each get a worker of their own, in
 * lockstep with this one (ADR-045). Pyodide's files are served next to the page, under
 * `pyodide/` (the shared project page lives in a subfolder, so the base path counts).
 */
const guestLauncher: GuestLauncher = (init) => {
  const worker = startGuestWorker()
  worker.onerror = (event) => console.error('Guest worker failed to load', event.message ?? event)
  const pyodideIndexURL = new URL(`${import.meta.env.BASE_URL}pyodide/`, self.location.href).href
  worker.postMessage({ ...init, pyodideIndexURL })
  return { terminate: () => worker.terminate() }
}

/**
 * Behaviour scripts of custom parts (7.9, ADR-071) run in classic blob workers that remove every
 * network, storage and timer API before the script loads (see `scriptHost.ts`).
 */
const scriptLauncher: ScriptWorkerLauncher = ({ source, sab, onError }) => {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  const worker = new Worker(url)
  worker.onerror = (event) => {
    event.preventDefault()
    onError(event.message || 'the script has a syntax error')
  }
  worker.postMessage({ sab })
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return { terminate: () => worker.terminate() }
}

Comlink.expose(
  createSimWorkerTarget(undefined, {
    guestLauncher,
    scriptLauncher,
    // Real-internet MQTT events come back from the main thread (Phase 8, ADR-077).
    wrapRealNetEvents: (events) => Comlink.proxy(events),
  }),
)
