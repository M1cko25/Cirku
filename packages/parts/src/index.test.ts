import { expect, it } from 'vitest'
import { partCatalog } from './index'

it('loads the part manifests', () => {
  expect(partCatalog.size).toBeGreaterThan(50)
  const uno = partCatalog.get('uno')
  expect(uno?.category).toBe('boards')
  expect(uno?.pins.length).toBeGreaterThan(0)
})
