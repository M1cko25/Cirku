import { expect, it } from 'vitest'
import {
  getPartModelUrl,
  getPartThumbnail,
  isValidPartPin,
  partCatalog,
  partModels,
  partThumbnails,
  resolveBreadboardHoleNet,
} from './index'

it('loads the part manifests', () => {
  expect(partCatalog.size).toBeGreaterThan(50)
  const uno = partCatalog.get('uno')
  expect(uno?.category).toBe('boards')
  expect(uno?.pins.length).toBeGreaterThan(0)
})

it('resolves thumbnails for parts in the catalog', () => {
  expect(partThumbnails.size).toBe(partCatalog.size)
  expect(getPartThumbnail('uno')).toBeTruthy()
  expect(getPartThumbnail('led_5mm')).toBeTruthy()
  expect(getPartThumbnail('nonexistent_part')).toBeUndefined()
})

it('resolves GLB model URLs for every part in the catalog', () => {
  expect(partModels.size).toBe(partCatalog.size)
  expect(getPartModelUrl('uno')).toBeTruthy()
  expect(getPartModelUrl('led_5mm')).toBeTruthy()
  expect(getPartModelUrl('pi4b')).toBeTruthy()
  expect(getPartModelUrl('nonexistent_part')).toBeUndefined()
})

it('defines valid breadboard connectivity metadata matching anchor pins', () => {
  for (const id of ['breadboard_170', 'breadboard_400', 'breadboard_830']) {
    const manifest = partCatalog.get(id)
    expect(manifest?.connectivity?.kind).toBe('breadboard')
    if (manifest?.connectivity?.kind !== 'breadboard') continue
    for (const pin of manifest.pins) {
      expect(resolveBreadboardHoleNet(manifest.connectivity, pin.id)).not.toBeNull()
      expect(isValidPartPin(manifest, pin.id)).toBe(true)
    }
    expect(resolveBreadboardHoleNet(manifest.connectivity, 'a1')).toBe(
      resolveBreadboardHoleNet(manifest.connectivity, 'e1'),
    )
    expect(resolveBreadboardHoleNet(manifest.connectivity, 'a1')).not.toBe(
      resolveBreadboardHoleNet(manifest.connectivity, 'f1'),
    )
    expect(resolveBreadboardHoleNet(manifest.connectivity, 'a999')).toBeNull()
  }
})
