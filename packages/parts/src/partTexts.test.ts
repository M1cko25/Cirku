import { describe, expect, it } from 'vitest'
import { partCatalog, partManifestSchema } from './index'

/*
 * Every built-in part says what it does and where it differs from the real one (10.5). The website's
 * part pages are made from these texts.
 */
describe('part texts', () => {
  it.each([...partCatalog.keys()])('%s has a description and its limits', (id) => {
    const manifest = partCatalog.get(id)!
    const text = manifest.description ?? manifest.info?.function ?? ''
    expect(text.length, `${id}: description`).toBeGreaterThan(20)
    expect(
      (manifest.limits?.length ?? 0) + (manifest.info?.notes?.length ?? 0),
      `${id}: limits, or notes in its datasheet`,
    ).toBeGreaterThan(0)
    expect(partManifestSchema.safeParse(manifest).success).toBe(true)
  })
})
