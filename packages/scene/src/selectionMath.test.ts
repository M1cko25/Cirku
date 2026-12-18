import { describe, expect, it } from 'vitest'
import {
  boundsOfPoints,
  boxSelectHits,
  combineSelection,
  rectFromCorners,
  rectsIntersect,
  selectModeFromModifiers,
} from './selectionMath'

describe('box hit-testing', () => {
  const items = [
    { id: 'a', bounds: { x: 10, y: 10, width: 20, height: 20 } },
    { id: 'b', bounds: { x: 100, y: 100, width: 20, height: 20 } },
    { id: 'hidden', bounds: null },
    { id: 'c', bounds: { x: 28, y: 28, width: 40, height: 40 } },
  ]

  it('selects parts whose projected bounds intersect the box, not only the ones fully inside', () => {
    const box = rectFromCorners(0, 0, 29, 29)
    expect(boxSelectHits(box, items)).toEqual(['a', 'c'])
  })

  it('skips parts with no bounds and returns nothing for an empty area', () => {
    expect(boxSelectHits(rectFromCorners(200, 200, 250, 250), items)).toEqual([])
    expect(boxSelectHits(rectFromCorners(0, 0, 500, 500), items)).toEqual(['a', 'b', 'c'])
  })

  it('works when the box is dragged right-to-left and bottom-to-top', () => {
    const box = rectFromCorners(130, 130, 90, 90)
    expect(box).toEqual({ x: 90, y: 90, width: 40, height: 40 })
    expect(boxSelectHits(box, items)).toEqual(['b'])
  })

  it('counts touching edges as intersecting and separate rectangles as not', () => {
    const a = { x: 0, y: 0, width: 10, height: 10 }
    expect(rectsIntersect(a, { x: 10, y: 0, width: 5, height: 5 })).toBe(true)
    expect(rectsIntersect(a, { x: 10.1, y: 0, width: 5, height: 5 })).toBe(false)
  })

  it('builds bounds from projected corners and ignores non-finite points', () => {
    expect(boundsOfPoints([])).toBeNull()
    expect(
      boundsOfPoints([
        { x: 4, y: 9 },
        { x: Number.NaN, y: 1 },
        { x: 12, y: 3 },
      ]),
    ).toEqual({ x: 4, y: 3, width: 8, height: 6 })
  })
})

describe('selection modes', () => {
  it('maps modifier keys: Shift adds, Ctrl or Cmd removes, none replaces', () => {
    expect(selectModeFromModifiers({})).toBe('replace')
    expect(selectModeFromModifiers({ shiftKey: true })).toBe('add')
    expect(selectModeFromModifiers({ ctrlKey: true })).toBe('remove')
    expect(selectModeFromModifiers({ metaKey: true })).toBe('remove')
  })

  it('combines without duplicates and keeps pick order', () => {
    expect(combineSelection(['a', 'b'], ['c', 'a'], 'add')).toEqual(['a', 'b', 'c'])
    expect(combineSelection(['a', 'b', 'c'], ['b'], 'remove')).toEqual(['a', 'c'])
    expect(combineSelection(['a', 'b'], ['x', 'x'], 'replace')).toEqual(['x'])
    expect(combineSelection(['a', 'b'], ['b', 'c'], 'toggle')).toEqual(['a', 'c'])
  })
})
