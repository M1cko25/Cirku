import { WebIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'

/**
 * A glTF reader/writer with every extension and the meshopt codec registered.
 *
 * Kept apart from `modelImport.ts` on purpose: that module pulls in `@gltf-transform/functions`,
 * whose `ndarray-ops` dependency calls `Function(...)` at load time and is blocked by the app CSP
 * (no `unsafe-eval`). Main-thread code may import this file; only workers import `modelImport.ts`'s
 * pipeline.
 */
export function createConfiguredWebIO(): WebIO {
  return new WebIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  })
}
