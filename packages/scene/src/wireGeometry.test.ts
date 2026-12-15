import { describe, expect, it } from 'vitest'
import { buildWireControlPoints, computePolylineLengthM } from './wireGeometry'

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
