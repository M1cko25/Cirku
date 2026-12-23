import type { InstancedMesh } from 'three'
import { describe, expect, it } from 'vitest'
import {
  buildJumperPath,
  buildSolderlessPath,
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

describe('solderless jumpers (straight / bent)', () => {
  it('runs flat 1.5 mm above the higher end and drops legs into both holes', () => {
    const j = buildSolderlessPath([0, 0.01, 0], [0.05, 0.02, 0], [], 'straight')
    expect(j.points).toHaveLength(2)
    for (const p of j.points) expect(p[1]).toBeCloseTo(0.0215, 6)
    expect(j.legs[0]!.bottom).toEqual([0, 0.01, 0])
    expect(j.legs[1]!.top[1] - j.legs[1]!.bottom[1]).toBeCloseTo(0.0015, 6)
    expect(j.legs[0]!.top[1] - j.legs[0]!.bottom[1]).toBeCloseTo(0.0115, 6) // longer at the lower end
  })

  it('bent wires turn at right angles with rounded corners and stay flat', () => {
    const j = buildSolderlessPath([0, 0.01, 0], [0.03, 0.01, 0.02], [], 'bent')
    expect(j.points.length).toBeGreaterThan(3)
    for (const p of j.points) expect(p[1]).toBeCloseTo(0.0115, 6)
    // No diagonal run: the rounded corner is within 2 mm of the sharp corner (0.03, 0).
    const near = j.points.filter((p) => Math.hypot(p[0] - 0.03, p[2]) < 0.0025)
    expect(near.length).toBeGreaterThanOrEqual(5)
    expect(j.points[0]![0]).toBe(0)
    expect(j.points[j.points.length - 1]).toEqual([0.03, 0.0115, 0.02])
  })

  it('batches legs as an instanced mesh, no housings, and maps hits to the wire', () => {
    const group = createWireBatch({
      wires: [
        {
          id: 's1',
          start: [0, 0.01, 0],
          end: [0.02, 0.01, 0],
          bends3d: [],
          color: '#e5484d',
          style: 'straight',
          endA: 'male',
          endB: 'male',
        },
      ],
      outlinedIds: new Set(['s1']),
    })
    const legs = group.children.find(
      (c) => c.userData.instanceWireIds && (c as InstancedMesh).count === 2,
    )
    expect(legs).toBeDefined()
    expect(resolveWireHit({ object: legs!, instanceId: 1 } as never)).toBe('s1')
    expect(group.children.some((c) => c.name === 'cirku-wire-outlines')).toBe(true)
  })
})

describe('loose leads and screw terminals (Wire Joints v1)', () => {
  const lead = { kind: 'lead' as const, dir: [-1, 0, 0] as [number, number, number] }
  const screw = { kind: 'screw' as const, dir: [0, 0, 1] as [number, number, number] }
  const wire = {
    id: 'w1',
    start: [0, 0.012, 0] as [number, number, number],
    end: [0.05, 0.01, 0.04] as [number, number, number],
    bends3d: [],
    color: '#eab308',
    style: 'curved' as const,
    endA: 'female' as const,
    endB: 'male' as const,
  }
  const partsOf = (group: ReturnType<typeof createWireBatch>) =>
    group.children
      .filter((c): c is InstancedMesh => 'isInstancedMesh' in c)
      .map((m) => [m.geometry.type, m.count])

  it('lines the cable up with a loose lead: it starts at the tip and goes straight on', () => {
    const { points, endA } = buildJumperPath(
      ...([wire.start, wire.end, [], 'curved', 'female', 'male'] as const),
      { a: lead },
    )
    expect(endA.type).toBe('lead')
    expect(points[0]).toEqual(wire.start)
    expect(points[1]![0]).toBeLessThan(-0.0065)
    expect(points[1]![1]).toBeCloseTo(wire.start[1], 9)
    expect(points[1]![2]).toBeCloseTo(wire.start[2], 9)
  })

  it('keeps user bends between two joints', () => {
    const bend: [number, number, number] = [0.02, 0.04, 0.03]
    const { interior } = buildJumperPath(
      ...([wire.start, wire.end, [bend], 'curved', 'female', 'male'] as const),
      { a: lead, b: screw },
    )
    expect(interior).toEqual([bend])
  })

  it('draws a sleeve at a lead and a bare tip at a screw, with a housing only at the hole', () => {
    const sleeved = partsOf(
      createWireBatch({ wires: [{ ...wire, jointA: lead }], outlinedIds: new Set() }),
    )
    expect(sleeved).toContainEqual(['LatheGeometry', 1])
    expect(sleeved).toContainEqual(['BoxGeometry', 1])
    const both = partsOf(
      createWireBatch({
        wires: [{ ...wire, jointA: lead, jointB: screw }],
        outlinedIds: new Set(['w1']),
      }),
    )
    expect(both).toEqual([
      ['LatheGeometry', 1],
      ['CylinderGeometry', 1],
    ])
  })

  it.each(['straight', 'bent'] as const)('joins %s wires too, clear of the part', (style) => {
    const group = createWireBatch({
      wires: [{ ...wire, style, jointA: lead, jointB: screw }],
      outlinedIds: new Set(),
    })
    const laid = group.userData.wireLayout.get('w1')
    expect(laid.joints.map((j: { type: string }) => j.type)).toEqual(['lead', 'screw'])
    expect(laid.legs[0].bottom[0]).toBeLessThan(wire.start[0])
    expect(laid.legs[1].bottom[2]).toBeGreaterThan(wire.end[2])
  })

  it('selects the wire when its sleeve is clicked', () => {
    const group = createWireBatch({ wires: [{ ...wire, jointA: lead }], outlinedIds: new Set() })
    const sleeve = group.children.find(
      (c) => (c as InstancedMesh).geometry?.type === 'LatheGeometry',
    )!
    expect(resolveWireHit({ object: sleeve, instanceId: 0 })).toBe('w1')
  })
})
