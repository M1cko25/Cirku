import type { PartSpec } from '@cirku/parts/spec'
import { buildPartSpecGlb, type PartSpecBuildResult } from './partSpecGlb'
import type { PartSpecBuildRequest, PartSpecBuildResponse } from './partSpecBuild.worker'

let worker: Worker | null = null
let nextId = 1
const pending = new Map<
  number,
  { resolve: (r: PartSpecBuildResult) => void; reject: (e: Error) => void }
>()

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null
  if (worker) return worker
  try {
    worker = new Worker(new URL('./partSpecBuild.worker.ts', import.meta.url), { type: 'module' })
  } catch {
    return null
  }
  worker.onmessage = (ev: MessageEvent<PartSpecBuildResponse>) => {
    const msg = ev.data
    const entry = pending.get(msg.id)
    if (!entry) return
    pending.delete(msg.id)
    if (msg.type === 'result') {
      entry.resolve({ glbBytes: new Uint8Array(msg.glbBuffer), geometry: msg.geometry })
    } else {
      entry.reject(new Error(msg.message))
    }
  }
  worker.onerror = (err) => {
    for (const entry of pending.values())
      entry.reject(new Error(err.message || 'Part build failed.'))
    pending.clear()
    worker?.terminate()
    worker = null
  }
  return worker
}

/** Build a custom part GLB from `spec.json` in a long-lived Web Worker (direct call in Node/tests). */
export function buildPartSpecInWorker(spec: PartSpec): Promise<PartSpecBuildResult> {
  const w = getWorker()
  if (!w) return buildPartSpecGlb(spec)
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    const req: PartSpecBuildRequest = { id, spec: JSON.parse(JSON.stringify(spec)) as PartSpec }
    w.postMessage(req)
  })
}
