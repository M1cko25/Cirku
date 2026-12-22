import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Vec3 } from './camera'
import type { ModelImportWorkerRequest } from './modelImport.worker'
import { runModelImportInWorker } from './modelImportClient'

/** Stands in for the browser Worker: clones messages with the same rules as `postMessage`. */
class CloningWorker {
  static lastRequest: ModelImportWorkerRequest | null = null
  onmessage: ((ev: { data: unknown }) => void) | null = null
  onerror: ((err: { message: string }) => void) | null = null

  postMessage(message: ModelImportWorkerRequest, transfer: ArrayBuffer[]) {
    const request = structuredClone(message, { transfer })
    CloningWorker.lastRequest = request
    queueMicrotask(() =>
      this.onmessage?.({
        data: { id: request.id, type: 'result', result: { glbBuffer: new ArrayBuffer(4) } },
      }),
    )
  }

  terminate() {}
}

afterEach(() => {
  vi.unstubAllGlobals()
  CloningWorker.lastRequest = null
})

describe('runModelImportInWorker', () => {
  it('sends an orientation that is a proxy, as a Vue ref gives', async () => {
    vi.stubGlobal('Worker', CloningWorker)
    const orientationDeg = new Proxy<Vec3>([-90, 0, 90], {})
    // The proxy itself cannot be cloned; this is the error the import dialog showed.
    expect(() => structuredClone(orientationDeg)).toThrow(/could not be cloned/)

    const bytes = new Uint8Array([1, 2, 3])
    const result = await runModelImportInWorker({ fileName: 'room.glb', bytes, orientationDeg })

    expect(CloningWorker.lastRequest?.orientationDeg).toEqual([-90, 0, 90])
    expect(result.glbBytes.byteLength).toBe(4)
    // The caller's bytes stay usable: the dialog converts again when units or rotation change.
    expect(bytes.byteLength).toBe(3)
  })
})
