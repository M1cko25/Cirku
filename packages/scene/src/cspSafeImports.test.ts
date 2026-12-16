/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import indexSource from './index.ts?raw'
import modelCacheSource from './modelCache.ts?raw'
import modelImportClientSource from './modelImportClient.ts?raw'
import partSpecGlbSource from './partSpecGlb.ts?raw'

/**
 * `modelImport.ts` pulls in `@gltf-transform/functions` → `ndarray-ops`, which calls `Function(...)`
 * when it loads. The desktop CSP has no `unsafe-eval`, so if that module reaches the main bundle
 * the release app shows a blank window. Only workers (and a lazy `import()`) may load it.
 */
describe('main-thread modules never statically import modelImport.ts', () => {
  const staticModelImport = /from '\.\/modelImport'/

  it.each([
    ['index.ts', indexSource],
    ['modelCache.ts', modelCacheSource],
    ['modelImportClient.ts', modelImportClientSource],
    ['partSpecGlb.ts', partSpecGlbSource],
  ])('%s', (_name, source) => {
    expect(source).not.toMatch(staticModelImport)
  })
})
