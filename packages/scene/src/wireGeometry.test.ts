import { describe, expect, it } from 'vitest'
import {
  buildJumperPath,
  buildWireControlPoints,
  computeJumperEnd,
  computePolylineLengthM,
  createWireBatch,
  defaultWireEndType,
  resolveWireHit,
  WIRE_RADIUS_M,
} from './wireGeometry'

describe('wireGeometry', () => {
  it('generates arched control points for curved wires without bends', () => {
    const pts = buildWireControlPoints([0, 0.01, 0], [0.05, 0.01, 0], [], 'curved')
    expect(pts.length).toBe(5)
    // Midpoint arches above both endpoints
    expect(pts[2]![1]).toBeGreaterThan(0.02)
    expect(computePolylineLengthM(pts)).toBeGreaterThan(0.05)
  })

  it('preserves user bends in curved, straight, and bent styles', () => {
    const bend: [number, number, number] = [0.02, 0.025, 0.03]
    const curved = buildWireControlPoints([0, 0.01, 0], [0.05, 0.01, 0.04], [bend], 'curved')
    expect(curved).toContainEqual(bend)

    const straight = buildWireControlPoints([0, 0.01, 0], [0.05, 0.01, 0.04], [bend], 'straight')
    expect(straight).toContainEqual(bend)

    const bent = buildWireControlPoints([0, 0.01, 0], [0.05, 0.01, 0.04], [bend], 'bent')
    // Orthogonal corners exist between bends
    expect(bent.length).toBeGreaterThanOrEqual(5)
  })
})

describe('jumper ends (Jumper Wires v1)', () => {
  it('picks male for breadboard holes and Uno headers, female for male pins', () => {
    expect(defaultWireEndType('breadboard_400', 'a10')).toBe('male')
    expect(defaultWireEndType('uno', 'D13')).toBe('male')
    expect(defaultWireEndType('mega2560', 'D2')).toBe('male')
    expect(defaultWireEndType('uno', 'ICSP_MISO')).toBe('female')
    expect(defaultWireEndType('led_5mm', 'anode')).toBe('female')
    expect(defaultWireEndType('pico', 'GP1')).toBe('female')
  })

  it('seats a male housing on the hole and a female one down over the pin', () => {
    const male = computeJumperEnd([0, 0.01, 0], [0, 0.02, 0], 'male')
    expect(male.base).toEqual([0, 0.01, 0])
    expect(male.back[1]).toBeCloseTo(0.024, 6)
    const female = computeJumperEnd([0, 0.01, 0], [0, 0.02, 0], 'female')
    expect(female.base[1]).toBeCloseTo(0.004, 6)
    expect(female.back[1]).toBeCloseTo(0.018, 6)
  })

  it('leaves each housing straight before the cable bends', () => {
    const { points, endA, endB } = buildJumperPath(
      [0, 0.01, 0],
      [0.05, 0.01, 0],
      [],
      'curved',
      'male',
      'female',
    )
    expect(points[0]).toEqual(endA.back)
    expect(points[points.length - 1]).toEqual(endB.back)
    // The first and last cable segments run along the housing axis.
    expect(points[1]![0]).toBeCloseTo(points[0]![0], 9)
    expect(points[1]![1]).toBeGreaterThan(points[0]![1])
    const n = points.length
    expect(points[n - 2]![0]).toBeCloseTo(points[n - 1]![0], 9)
    // The arch clears both stubs.
    expect(points[2]![1]).toBeGreaterThan(points[1]![1])
  })

  it('keeps user bends and uses a thin cable', () => {
    const bend: [number, number, number] = [0.02, 0.04, 0.03]
    const { points } = buildJumperPath(
      [0, 0.01, 0],
      [0.05, 0.01, 0.04],
      [bend],
      'curved',
      'male',
      'male',
    )
    expect(points).toContainEqual(bend)
    expect(WIRE_RADIUS_M * 2).toBeCloseTo(0.0013, 6)
  })

  it('batches wires into few meshes and maps hits back to the wire', () => {
    const item = (id: string, x: number) => ({
      id,
      start: [x, 0.01, 0] as [number, number, number],
      end: [x, 0.01, 0.05] as [number, number, number],
      bends3d: [],
      color: '#e5484d',
      style: 'curved' as const,
      endA: 'male' as const,
      endB: 'female' as const,
    })
    const group = createWireBatch({
      wires: [item('a', 0), item('b', 0.02)],
      outlinedIds: new Set(['b']),
    })
    const cable = group.children.find((c) => c.userData.wireRanges)!
    const ranges = cable.userData.wireRanges as { wireId: string; endIndex: number }[]
    expect(ranges.map((r) => r.wireId)).toEqual(['a', 'b'])
    expect(resolveWireHit({ object: cable, faceIndex: 0 } as never)).toBe('a')
    expect(resolveWireHit({ object: cable, faceIndex: ranges[0]!.endIndex / 3 } as never)).toBe('b')
    const housings = group.children.find((c) => c.userData.instanceWireIds)!
    expect(housings.userData.instanceWireIds).toEqual(['a', 'a', 'b', 'b'])
    // 1 merged cable + housings + pins + holes + edges + outline lines + outline halo = a handful.
    expect(group.children.length).toBeLessThanOrEqual(8)
  })

  it('draws simpler ends on Low graphics', () => {
    const w = {
      id: 'a',
      start: [0, 0.01, 0] as [number, number, number],
      end: [0, 0.01, 0.05] as [number, number, number],
      bends3d: [],
      color: '#2563eb',
      style: 'curved' as const,
      endA: 'female' as const,
      endB: 'female' as const,
    }
    const high = createWireBatch({ wires: [w], outlinedIds: new Set() })
    const low = createWireBatch({ wires: [w], outlinedIds: new Set(), low: true })
    expect(low.children.length).toBeLessThan(high.children.length)
  })
})
