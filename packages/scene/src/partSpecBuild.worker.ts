import type { PartSpec, SpecGeometry } from '@cirku/parts/spec'
import { buildPartSpecGlb } from './partSpecGlb'

export interface PartSpecBuildRequest {
  id: number
  spec: PartSpec
}

export type PartSpecBuildResponse =
  | { id: number; type: 'result'; glbBuffer: ArrayBuffer; geometry: SpecGeometry }
  | { id: number; type: 'error'; message: string }

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PartSpecBuildRequest>) => void) | null
  postMessage: (msg: PartSpecBuildResponse, transfer?: Transferable[]) => void
}

workerScope.onmessage = (ev) => {
  const req = ev.data
  void buildPartSpecGlb(req.spec)
    .then(({ glbBytes, geometry }) => {
      const glbBuffer = glbBytes.buffer.slice(
        glbBytes.byteOffset,
        glbBytes.byteOffset + glbBytes.byteLength,
      ) as ArrayBuffer
      workerScope.postMessage({ id: req.id, type: 'result', glbBuffer, geometry }, [glbBuffer])
    })
    .catch((err: unknown) => {
      workerScope.postMessage({
        id: req.id,
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      })
    })
}
