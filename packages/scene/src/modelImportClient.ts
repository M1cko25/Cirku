import { convertModelToGlb, type ModelImportOptions, type ModelImportResult } from './modelImport'
import type { ModelImportWorkerRequest, ModelImportWorkerResponse } from './modelImport.worker'

let nextRequestId = 1

/**
 * Run 3D model conversion (GLB/glTF/OBJ/STL -> centered, meshopt-compressed GLB)
 * inside a dedicated Web Worker in browser/Tauri, falling back to direct execution in Node/tests.
 */
export async function runModelImportInWorker(
  options: ModelImportOptions,
): Promise<ModelImportResult> {
  if (typeof Worker === 'undefined') {
    return convertModelToGlb(options)
  }

  let worker: Worker
  try {
    worker = new Worker(new URL('./modelImport.worker.ts', import.meta.url), {
      type: 'module',
    })
  } catch {
    // Fallback if worker bundling is unavailable in a test/preview environment
    return convertModelToGlb(options)
  }

  const requestId = nextRequestId++
  const copyBuffer = options.bytes.buffer.slice(
    options.bytes.byteOffset,
    options.bytes.byteOffset + options.bytes.byteLength,
  ) as ArrayBuffer

  return new Promise<ModelImportResult>((resolve, reject) => {
    const cleanup = () => {
      worker.terminate()
    }

    worker.onmessage = (ev: MessageEvent<ModelImportWorkerResponse>) => {
      const msg = ev.data
      if (msg.id !== requestId) return
      if (msg.type === 'progress') {
        options.onProgress?.(msg.stage, msg.percent, msg.message)
      } else if (msg.type === 'result') {
        cleanup()
        const { glbBuffer, ...rest } = msg.result
        resolve({
          ...rest,
          glbBytes: new Uint8Array(glbBuffer),
        })
      } else if (msg.type === 'error') {
        cleanup()
        reject(new Error(msg.message))
      }
    }

    worker.onerror = (err) => {
      cleanup()
      reject(new Error(err.message || 'Model import worker failed.'))
    }

    const req: ModelImportWorkerRequest = {
      id: requestId,
      fileName: options.fileName,
      bytes: copyBuffer,
      unitScale: options.unitScale,
      extraScale: options.extraScale,
      orientationDeg: options.orientationDeg,
      compress: options.compress,
    }
    worker.postMessage(req, [copyBuffer])
  })
}
