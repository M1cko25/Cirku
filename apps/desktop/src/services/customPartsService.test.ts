import { describe, expect, it } from 'vitest'
import { customPartMetaSchema, type CustomPartPackage } from '@cirku/parts/custom'
import { partManifestSchema } from '@cirku/parts/sdk'
import { createEmptyProject } from '@cirku/project-format'
import { createMockPlatform } from '@cirku/ui'
import {
  embedUsedCustomParts,
  extractEmbeddedCustomParts,
  loadLocalCustomParts,
  saveLocalCustomPart,
  deleteLocalCustomPart,
} from './customPartsService'

const pkg: CustomPartPackage = {
  manifest: partManifestSchema.parse({
    id: 'custom_led_bar_x1',
    name: 'LED bar',
    category: 'lights',
    fidelity: 'logic-level',
    pins: [{ id: 'A', label: 'A', type: 'digital', voltage: 5, position3d: [0, 0.01, 0] }],
  }),
  spec: null,
  meta: customPartMetaSchema.parse({ modelSource: 'glb' }),
  modelGlb: new Uint8Array([9, 9, 9]),
  thumbnailPng: null,
  behaviourScript: null,
  sourceMd: '# LED bar\n',
}

function projectUsing(partIds: string[]) {
  const p = createEmptyProject({ id: 'p1', name: 'Test', now: '2026-12-16T00:00:00.000Z' })
  return {
    ...p,
    parts: partIds.map((partId, i) => ({
      id: `part-${i}`,
      partId,
      name: partId,
      transform: {
        position: [0, 0, 0] as [number, number, number],
        rotation: [0, 0, 0, 1] as [number, number, number, number],
        scale: 1,
      },
      properties: {},
      pinLabels: {},
    })),
  }
}

describe('customPartsService', () => {
  it('embeds only used custom parts and reads them back', () => {
    const map = new Map([[pkg.manifest.id, pkg]])
    const withPart = embedUsedCustomParts(projectUsing(['uno', pkg.manifest.id]), map)
    expect(withPart.customParts?.map((e) => e.partId)).toEqual([pkg.manifest.id])
    const extracted = extractEmbeddedCustomParts(withPart)
    expect(extracted[0]!.manifest.name).toBe('LED bar')
    expect([...extracted[0]!.modelGlb!]).toEqual([9, 9, 9])

    const without = embedUsedCustomParts({ ...withPart, parts: [] }, map)
    expect(without.customParts).toBeUndefined()
  })

  it('keeps an embedded part that is not in the local library', () => {
    const withPart = embedUsedCustomParts(
      projectUsing([pkg.manifest.id]),
      new Map([[pkg.manifest.id, pkg]]),
    )
    const again = embedUsedCustomParts(withPart, new Map())
    expect(again.customParts).toEqual(withPart.customParts)
  })

  it('saves, lists and deletes parts in custom-parts/', async () => {
    const platform = createMockPlatform()
    await saveLocalCustomPart(platform, pkg)
    const loaded = await loadLocalCustomParts(platform)
    expect(loaded.errors).toEqual([])
    expect(loaded.packages.map((p) => p.manifest.id)).toEqual([pkg.manifest.id])
    await deleteLocalCustomPart(platform, pkg.manifest.id)
    expect((await loadLocalCustomParts(platform)).packages).toEqual([])
  })
})
