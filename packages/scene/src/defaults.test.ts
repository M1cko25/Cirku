import { expect, it } from 'vitest'
import { SCENE_DEFAULTS } from './defaults'

it('uses metre-scale defaults', () => {
  expect(SCENE_DEFAULTS.gridSizeM).toBe(1)
  expect(SCENE_DEFAULTS.cameraPosition.every((n) => n < 2)).toBe(true)
})
