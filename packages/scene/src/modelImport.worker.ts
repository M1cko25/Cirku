import {
  convertModelToGlb,
  type ImportUnitScale,
  type ModelImportResult,
  type ModelImportStage,
} from './modelImport'
import type { Vec3 } from './camera'

export interface ModelImportWorkerRequest {
  id: number
  fileName: string
  bytes: ArrayBuffer
  unitScale?: ImportUnitScale
  extraScale?: number
  orientationDeg?: Vec3
  compress?: boolean
}

export type ModelImportWorkerResponse =
  | {
      id: number
      type: 'progress'
      stage: ModelImportStage
      percent: number
      message: string
    }
  | {
      id: number
      type: 'result'
      result: Omit<ModelImportResult, 'glbBytes'> & { glbBuffer: ArrayBuffer }
    }
  | {
      id: number
      type: 'error'
      message: string
    }

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<ModelImportWorkerRequest>) => void) | null
  postMessage: (msg: ModelImportWorkerResponse, transfer?: Transferable[]) => void
}

workerScope.onmessage = (ev) => {
  const req = ev.data
  void (async () => {
    try {
      const result = await convertModelToGlb({
        fileName: req.fileName,
        bytes: new Uint8Array(req.bytes),
        unitScale: req.unitScale,
        extraScale: req.extraScale,
        orientationDeg: req.orientationDeg,
        compress: req.compress,
        onProgress(stage, percent, message) {
          workerScope.postMessage({
            id: req.id,
            type: 'progress',
            stage,
            percent,
            message,
          })
        },
      })
      const glbBuffer = result.glbBytes.buffer.slice(
        result.glbBytes.byteOffset,
        result.glbBytes.byteOffset + result.glbBytes.byteLength,
      ) as ArrayBuffer
      const { glbBytes: _unused, ...rest } = result
      void _unused
      workerScope.postMessage(
        {
          id: req.id,
          type: 'result',
          result: { ...rest, glbBuffer },
        },
        [glbBuffer],
      )
    } catch (err) {
      workerScope.postMessage({
        id: req.id,
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      })
    }
  })()
}
