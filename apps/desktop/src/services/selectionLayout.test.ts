import { describe, expect, it } from 'vitest'
import {
  alignParts,
  distributeEvenly,
  moveGroupCentreTo,
  selectionCentre,
  widestAxis,
  type LayoutPart,
} from './selectionLayout'

function part(id: string, x: number, y: number, z: number): LayoutPart {
  return { id, transform: { position: [x, y, z], rotation: [0, 0, 0, 1], scale: 1 } }
}

const parts = [part('a', 0.1, 0, 0.3), part('b', 0.4, 0.01, 0.1), part('c', 0.25, 0, 0.2)]
const byId = (changes: ReturnType<typeof alignParts>) =>
  Object.fromEntries(changes.map((c) => [c.id, c.transform.position]))

describe('align', () => {
  it('left / right / centre use the X extent of the group', () => {
    expect(byId(alignParts(parts, 'left'))).toEqual({ b: [0.1, 0.01, 0.1], c: [0.1, 0, 0.2] })
    expect(byId(alignParts(parts, 'right'))).toEqual({ a: [0.4, 0, 0.3], c: [0.4, 0, 0.2] })
    // centre is 0.25, so c already sits there and is not changed
    expect(byId(alignParts(parts, 'centre'))).toEqual({ a: [0.25, 0, 0.3], b: [0.25, 0.01, 0.1] })
  })

  it('front is the largest Z (toward the viewer), back the smallest', () => {
    expect(byId(alignParts(parts, 'front'))).toEqual({ b: [0.4, 0.01, 0.3], c: [0.25, 0, 0.3] })
    expect(byId(alignParts(parts, 'back'))).toEqual({ a: [0.1, 0, 0.1], c: [0.25, 0, 0.1] })
  })

  it('keeps rotation and scale, and does nothing for a single part', () => {
    const turned: LayoutPart = {
      id: 't',
      transform: { position: [0, 0, 0], rotation: [0, 0.7071, 0, 0.7071], scale: 2 },
    }
    const out = alignParts([turned, part('u', 0.2, 0, 0)], 'right')
    expect(out[0]?.transform.rotation).toEqual([0, 0.7071, 0, 0.7071])
    expect(out[0]?.transform.scale).toBe(2)
    expect(alignParts([turned], 'left')).toEqual([])
  })
})

describe('distribute evenly', () => {
  it('spaces the middle parts evenly between the outer two along the widest axis', () => {
    const row = [
      part('a', 0, 0, 0),
      part('b', 0.1, 0, 0),
      part('c', 0.4, 0, 0),
      part('d', 0.6, 0, 0),
    ]
    expect(widestAxis(row)).toBe('x')
    const out = Object.fromEntries(
      distributeEvenly(row).map((c) => [c.id, c.transform.position[0]]),
    )
    expect(out).toEqual({ b: 0.2 })
  })

  it('sorts by position, not by selection order, and leaves the outer parts alone', () => {
    const out = distributeEvenly([part('c', 0.9, 0, 0), part('a', 0, 0, 0), part('b', 0.1, 0, 0)])
    expect(out).toHaveLength(1)
    expect(out[0]?.id).toBe('b')
    expect(out[0]?.transform.position[0]).toBe(0.45)
  })

  it('uses Z when the parts are spread more in depth, and needs three parts', () => {
    const column = [part('a', 0, 0, 0), part('b', 0, 0, 0.1), part('c', 0.01, 0, 0.6)]
    expect(widestAxis(column)).toBe('z')
    expect(distributeEvenly(column)[0]?.transform.position[2]).toBe(0.3)
    expect(distributeEvenly(column.slice(0, 2))).toEqual([])
  })
})

describe('group position', () => {
  it('centre is the middle of the box around the part origins', () => {
    expect(selectionCentre(parts)).toEqual([0.25, 0.005, 0.2])
    expect(selectionCentre([])).toBeNull()
  })

  it('moving the centre shifts every part by the same amount and keeps Y above the floor', () => {
    const out = moveGroupCentreTo(parts, { x: 0.35, y: -1 })
    expect(out.map((c) => c.transform.position)).toEqual([
      [0.2, 0, 0.3],
      [0.5, 0, 0.1],
      [0.35, 0, 0.2],
    ])
  })
})
