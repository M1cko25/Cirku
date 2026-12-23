import { createWaterItem, type WaterHose, type WaterItem } from '@cirku/project-format'
import { Color, Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { hosePath, waterLook, WaterView, type ViewportWater } from './waterVisuals'

const tank = createWaterItem({ id: 'tank', kind: 'tank', existing: [], position: [0, 0, 0] })
const pot = createWaterItem({ id: 'pot', kind: 'pot', existing: [], position: [0.5, 0, 0] })
const tap = createWaterItem({ id: 'tap', kind: 'tap', existing: [], position: [-0.5, 0, 0] })
const items: WaterItem[] = [tank, pot, tap]
const pump = { partId: 'pump_mini', matrix: new Matrix4() }
const place = (id: string) => (id === 'pump' ? pump : null)
const toPot: WaterHose = {
  id: 'h1',
  from: { kind: 'part', id: 'pump' },
  to: { kind: 'item', id: 'pot' },
}

const water = (patch: Partial<ViewportWater> = {}): ViewportWater => ({
  items,
  hoses: [toPot],
  rain: 'off',
  state: null,
  paused: false,
  selectedItemId: null,
  selectedHoseId: null,
  drawing: null,
  ...patch,
})

describe('water in the 3D view', () => {
  it('water turns from clear blue to brown and hides more as it gets cloudier', () => {
    const clear = waterLook(0)
    const dirty = waterLook(3000)
    const blue = new Color(clear.color)
    const brown = new Color(dirty.color)
    expect(blue.b).toBeGreaterThan(blue.r)
    expect(brown.r).toBeGreaterThan(brown.b)
    expect(dirty.opacity).toBeGreaterThan(clear.opacity)
  })

  it('a hose goes over the rim of the tank and ends above the soil of the pot', () => {
    const path = hosePath(toPot, [toPot], items, place)!
    const highest = Math.max(...path.points.map((p) => p.y))
    expect(highest).toBeGreaterThan(Math.max(0.15, 0.12))
    expect(path.end.distanceTo(new Vector3(0.5, 0.12, 0))).toBeLessThan(0.08)
  })

  it('there is no hose once one of its ends is gone', () => {
    expect(hosePath(toPot, [toPot], [tank], place)).toBeNull()
    expect(hosePath(toPot, [toPot], items, () => null)).toBeNull()
  })

  it('shows every item and hose, and drops what is removed', () => {
    const view = new WaterView(place)
    view.update(water())
    expect(view.targets()).toHaveLength(4)
    view.update(water({ items: [tank], hoses: [] }))
    expect(view.targets()).toHaveLength(1)
    view.update(null)
    expect(view.targets()).toHaveLength(0)
    view.dispose()
  })

  it('dragging moves the tank on screen only', () => {
    const view = new WaterView(place)
    view.update(water())
    view.setDrag('tank', new Vector3(0.1, 0, 0))
    expect(view.items()[0]!.position[0]).toBeCloseTo(0.1)
    expect(tank.position[0]).toBe(0)
    view.setDrag(null)
    expect(view.items()[0]!.position[0]).toBe(0)
    view.dispose()
  })
})
