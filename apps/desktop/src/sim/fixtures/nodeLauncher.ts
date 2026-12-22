import { Worker } from 'node:worker_threads'
import type { ScriptWorkerLauncher } from '../scriptHost'

/** Node stand-in for the sim worker's blob launcher: same source, same lockdown, worker thread. */
export const nodeLauncher: ScriptWorkerLauncher = ({ source, sab, onError }) => {
  // One line, so line numbers in the source stay the same as in a real worker.
  const shim =
    `const { parentPort } = require('node:worker_threads'); ` +
    `globalThis.self = globalThis; globalThis.postMessage = (m) => parentPort.postMessage(m); ` +
    `parentPort.once('message', (d) => globalThis.onmessage && globalThis.onmessage({ data: d })); `
  const worker = new Worker(shim + source, { eval: true })
  worker.on('error', (e) => onError(e.message))
  worker.unref()
  worker.postMessage({ sab })
  return { terminate: () => void worker.terminate() }
}
