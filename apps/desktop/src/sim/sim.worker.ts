import * as Comlink from 'comlink'
import type { GuestLauncher } from '@cirku/emulators'
import GuestWorker from '@cirku/emulators/guest-worker?worker'
import { createSimWorkerTarget } from './simWorkerApi'

// The whole simulation (emulators, part bridges, world, circuit solve) runs here, off the
// render thread (ADR-031). The main thread only renders and sends user input.

/**
 * Guest boards (ESP32 HAL sketches, Raspberry Pi Python) each get a worker of their own, in
 * lockstep with this one (ADR-045). Pyodide's files ship with the app under `/pyodide/`.
 */
const guestLauncher: GuestLauncher = (init) => {
  const worker = new GuestWorker()
  worker.postMessage({ ...init, pyodideIndexURL: new URL('/pyodide/', self.location.href).href })
  return { terminate: () => worker.terminate() }
}

Comlink.expose(createSimWorkerTarget(undefined, { guestLauncher }))
