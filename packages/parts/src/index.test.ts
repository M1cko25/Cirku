import { expect, it } from 'vitest'
import { getPartThumbnail, partCatalog, partThumbnails } from './index'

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
