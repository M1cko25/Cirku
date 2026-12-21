import { describe, expect, it } from 'vitest'
import type { Scene } from 'three'
import { lensWorldPose, verticalFovDeg, viewConeSegments, type LensPose } from './cameraPose'
import { CameraFramePump, type CameraPumpEntry } from './cameraRenderer'

const spec = {
  sensor: 'ov2640',
  lens: { position: [0, 0.01, 0.02], direction: [0, 0, 1], up: [0, 1, 0] },
} as const

describe('lensWorldPose', () => {
  it('identity placement offsets the lens', () => {
    const p = lensWorldPose(spec, { position: [1, 0, 2], rotation: [0, 0, 0, 1], scale: 1 })
    expect(p.position).toEqual([1, 0.01, 2.02])
    expect(p.forward).toEqual([0, 0, 1])
  })
  it('a 90 degree turn about Y points the lens along +X', () => {
    const s = Math.SQRT1_2
    const p = lensWorldPose(spec, { position: [0, 0, 0], rotation: [0, s, 0, s], scale: 1 })
    expect(p.forward[0]).toBeCloseTo(1)
    expect(p.forward[2]).toBeCloseTo(0)
    expect(p.position[0]).toBeCloseTo(0.02)
  })
  it('vertical fov follows the aspect ratio', () => {
    expect(verticalFovDeg(90, 100, 100)).toBeCloseTo(90)
    expect(verticalFovDeg(90, 400, 300)).toBeLessThan(90)
  })
})

describe('CameraFramePump', () => {
  const entry: CameraPumpEntry = {
    cameraId: 'cam1',
    spec,
    placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
    fovDeg: 66,
    mode: { width: 640, height: 480, fps: 30 },
  }
  it('renders at the plan size and rate for the graphics level', () => {
    const sizes: number[] = []
    const pump = new CameraFramePump(
      {
        render: (_s, _p, _f, w, h) => (
          sizes.push(w),
          { width: w, height: h, data: new Uint8Array(w * h * 4) }
        ),
      },
      () => {},
    )
    pump.level = 'low'
    let n = 0
    for (let t = 0; t < 1000; t += 10) n += pump.tick({} as Scene, [entry], t)
    expect(n).toBe(5)
    expect(sizes[0]).toBe(320)
    pump.level = 'high'
    pump.reset()
    n = 0
    for (let t = 0; t < 1000; t += 1) n += pump.tick({} as Scene, [entry], t)
    expect(n).toBeGreaterThanOrEqual(30)
  })
})

describe('viewConeSegments', () => {
  const pose: LensPose = { position: [0, 1, 0], forward: [0, 0, 1], up: [0, 1, 0] }

  it('draws 4 edges from the lens and the picture rectangle at the range', () => {
    const seg = viewConeSegments({ ...pose }, 90, 2, 1)
    expect(seg.length).toBe(8 * 2 * 3)
    // first edge starts at the lens
    expect([...seg.slice(0, 3)]).toEqual([0, 1, 0])
    // 90 degree horizontal field at 1 m: half width 1 m, half height 0.5 m (aspect 2)
    const corner = [...seg.slice(3, 6)]
    expect(Math.abs(corner[0]!)).toBeCloseTo(1, 5)
    expect(corner[1]).toBeCloseTo(1.5, 5)
    expect(corner[2]).toBeCloseTo(1, 5)
  })

  it('every cone point lies in front of the lens', () => {
    const seg = viewConeSegments({ ...pose }, 60, 4 / 3, 0.5)
    for (let i = 2; i < seg.length; i += 3) expect(seg[i]!).toBeGreaterThanOrEqual(0)
  })
})
