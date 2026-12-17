import { describe, expect, it } from 'vitest'
import type { SceneModel } from '@cirku/project-format'
import { roomBoundsFromModels } from './useNetworkOverlay'

function model(over: Partial<SceneModel>): SceneModel {
  return {
    id: 'm1',
    name: 'Room',
    sourceFileName: 'room.glb',
    sourceFormat: 'glb',
    unitScale: 'm',
    glbBase64: 'AA==',
    transform: { position: [1, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
    orientationDeg: [0, 0, 0],
    locked: true,
    visible: true,
    role: 'room',
    sizeM: [4, 2.6, 3],
    triangleCount: 12,
    ...over,
  }
}

describe('roomBoundsFromModels', () => {
  it('is the floor footprint of visible room models', () => {
    expect(roomBoundsFromModels([model({})])).toEqual({ minX: -1, maxX: 3, minZ: -1.5, maxZ: 1.5 })
    expect(roomBoundsFromModels(undefined)).toBeNull()
    expect(roomBoundsFromModels([model({ role: 'prop' }), model({ visible: false })])).toBeNull()
  })

  it('swaps width and depth for a room turned 90°', () => {
    const s = Math.SQRT1_2
    const b = roomBoundsFromModels([
      model({ transform: { position: [0, 0, 0], rotation: [0, s, 0, s], scale: 1 } }),
    ])!
    expect(b.maxX).toBeCloseTo(1.5)
    expect(b.maxZ).toBeCloseTo(2)
  })
})
