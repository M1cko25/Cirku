import { describe, expect, it } from 'vitest'
import type { Vec3 } from './camera'
import {
  bendInsertIndex,
  crossSegments2D,
  layoutWires,
  parallelOverlap2D,
  SOLID_LIFT_M,
  WIRE_HOP_CLEARANCE_M,
  WIRE_LAYER_STEP_M,
  type LaidOutJumper,
  type LaidOutSolderless,
  type WireLayoutInput,
} from './wireLayout'

const BOARD_Y = 0.01

function wire(
  id: string,
  start: [number, number],
  end: [number, number],
  style: WireLayoutInput['style'] = 'straight',
  extra: Partial<WireLayoutInput> = {},
): WireLayoutInput {
  return {
    id,
    start: [start[0], BOARD_Y, start[1]],
    end: [end[0], BOARD_Y, end[1]],
    bends3d: [],
    style,
    endA: 'male',
    endB: 'male',
    ...extra,
  }
}

const maxY = (pts: readonly Vec3[]) => Math.max(...pts.map((p) => p[1]))
const seg = (a: Vec3, b: Vec3) => ({ ax: a[0], ay: a[1], az: a[2], bx: b[0], by: b[1], bz: b[2] })

describe('segment helpers', () => {
  it('finds a proper crossing and ignores parallel segments', () => {
    const hit = crossSegments2D(seg([0, 0, 0], [1, 0, 0]), seg([0.5, 0, -1], [0.5, 0, 1]))
    expect(hit?.t).toBeCloseTo(0.5)
    expect(hit?.u).toBeCloseTo(0.5)
    expect(crossSegments2D(seg([0, 0, 0], [1, 0, 0]), seg([0, 0, 0.0005], [1, 0, 0.0005]))).toBe(
      null,
    )
  })

  it('measures a shared run of two collinear segments', () => {
    const ov = parallelOverlap2D(seg([0, 0, 0], [0.04, 0, 0]), seg([0.01, 0, 0], [0.06, 0, 0]))
    expect(ov.length).toBeCloseTo(0.03)
    // A neighbouring row (2.54 mm away) is not a shared run.
    expect(
      parallelOverlap2D(seg([0, 0, 0], [0.04, 0, 0]), seg([0, 0, 0.00254], [0.04, 0, 0.00254]))
        .length,
    ).toBe(0)
  })
})

describe('layoutWires (Wire Hop-overs v1)', () => {
  it('leaves a lone straight wire flat at the usual height', () => {
    const laid = layoutWires([wire('a', [0, 0], [0.04, 0])]).get('a') as LaidOutSolderless
    expect(laid.flatY).toBeCloseTo(BOARD_Y + SOLID_LIFT_M)
    expect(maxY(laid.points)).toBeCloseTo(BOARD_Y + SOLID_LIFT_M)
  })

  it('stacks a newer wire one layer up where it shares a path with an older one', () => {
    const map = layoutWires([
      wire('old', [0, 0], [0.05, 0]),
      wire('new', [0.01, 0], [0.04, 0]),
      wire('third', [0.02, 0], [0.06, 0]),
    ])
    const old = map.get('old') as LaidOutSolderless
    const neu = map.get('new') as LaidOutSolderless
    const third = map.get('third') as LaidOutSolderless
    expect(neu.flatY).toBeCloseTo(old.flatY + WIRE_LAYER_STEP_M)
    expect(third.flatY).toBeCloseTo(old.flatY + 2 * WIRE_LAYER_STEP_M)
    // Longer legs reach the higher layer.
    expect(neu.legs[0]!.top[1]).toBeCloseTo(neu.flatY)
  })

  it('hops a newer wire over an older one it crosses, and keeps the older one flat', () => {
    const map = layoutWires([
      wire('old', [0.02, -0.02], [0.02, 0.02]),
      wire('new', [0, 0], [0.04, 0]),
    ])
    const old = map.get('old') as LaidOutSolderless
    const neu = map.get('new') as LaidOutSolderless
    expect(maxY(old.points)).toBeCloseTo(old.flatY)
    // Highest point of the hop sits right over the crossing, clear of the older cable.
    const top = neu.points.reduce((a, b) => (Math.abs(b[0] - 0.02) < Math.abs(a[0] - 0.02) ? b : a))
    expect(top[1]).toBeCloseTo(maxY(neu.points))
    expect(top[1]).toBeGreaterThanOrEqual(old.flatY + WIRE_HOP_CLEARANCE_M - 1e-6)
    // Both ends stay at the flat height so the legs are straight.
    expect(neu.points[0]![1]).toBeCloseTo(neu.flatY)
    expect(neu.points[neu.points.length - 1]![1]).toBeCloseTo(neu.flatY)
  })

  it('does not hop under a wire that is already far above', () => {
    const map = layoutWires([
      wire('arch', [0.02, -0.03], [0.02, 0.03], 'curved'),
      wire('flat', [0, 0], [0.04, 0]),
    ])
    const flat = map.get('flat') as LaidOutSolderless
    expect(maxY(flat.points)).toBeCloseTo(flat.flatY)
  })

  it('lifts a newer curved wire that would dip into an older one', () => {
    const lone = layoutWires([wire('c', [0, 0], [0.006, 0.006], 'curved')]).get(
      'c',
    ) as LaidOutJumper
    const map = layoutWires([
      wire('big', [-0.03, 0.003], [0.04, 0.003], 'curved'),
      wire('c', [0, 0], [0.006, 0.006], 'curved'),
    ])
    const lifted = map.get('c') as LaidOutJumper
    expect(maxY(lifted.points)).toBeGreaterThan(maxY(lone.points))
  })

  it('picks the Bent corner that avoids an older wire on auto, and honours a fixed choice', () => {
    // Older wire runs along z = 0 from x 0 to 0.04: going X first would share its path.
    const old = wire('old', [0, 0.0], [0.04, 0.0])
    const bent = (corner?: 'x' | 'z') =>
      wire('b', [0.005, 0.0], [0.035, 0.02], 'bent', corner ? { bendCorner: corner } : {})
    const auto = layoutWires([old, bent()]).get('b') as LaidOutSolderless
    // Z first: the cable leaves the start along z, so it stays at the base height.
    expect(auto.flatY).toBeCloseTo(BOARD_Y + SOLID_LIFT_M)
    expect(auto.points[1]![0]).toBeCloseTo(0.005, 4)
    const forcedX = layoutWires([old, bent('x')]).get('b') as LaidOutSolderless
    expect(forcedX.flatY).toBeCloseTo(BOARD_Y + SOLID_LIFT_M + WIRE_LAYER_STEP_M)
  })

  it('reports bend handle positions for bent and curved wires', () => {
    const b: Vec3 = [0.02, 0.02, 0.01]
    const map = layoutWires([
      wire('bent', [0, 0], [0.04, 0.02], 'bent', { bends3d: [b] }),
      wire('curve', [0, 0.05], [0.04, 0.05], 'curved', { bends3d: [[0.02, 0.03, 0.06]] }),
    ])
    const bent = map.get('bent') as LaidOutSolderless
    expect(bent.handles).toHaveLength(1)
    expect(bent.handles[0]![0]).toBeCloseTo(0.02)
    expect(bent.handles[0]![1]).toBeCloseTo(bent.flatY)
    expect((map.get('curve') as LaidOutJumper).handles).toHaveLength(1)
  })
})

describe('bendInsertIndex', () => {
  it('inserts a bend into the stretch nearest the point', () => {
    const start: Vec3 = [0, 0, 0]
    const end: Vec3 = [0.04, 0, 0.04]
    const bends: Vec3[] = [[0.04, 0, 0]]
    expect(bendInsertIndex(start, end, bends, [0.02, 0, 0.001])).toBe(0)
    expect(bendInsertIndex(start, end, bends, [0.039, 0, 0.02])).toBe(1)
    expect(bendInsertIndex(start, end, [], [0.02, 0, 0.02])).toBe(0)
  })
})
