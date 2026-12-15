import { describe, expect, it } from 'vitest'
import {
  clampAboveFloor,
  estimateStandInSize,
  GHOST_ROTATE_STEP_RAD,
  ghostPoseToTransform,
  pickSurfaceHit,
  quaternionToYawDeg,
  ROTATE_SNAP_RAD,
  rotateYawStep,
  snapAngle,
  snapPlacementPosition,
  snapPosition3D,
  snapValue,
  transformsEqual,
  yawDegToQuaternion,
  yawToQuaternion,
} from './placementMath'

describe('placementMath', () => {
  it('snaps scalar coordinates cleanly to grid step', () => {
    expect(snapValue(0.0123, 0.005)).toBe(0.01)
    expect(snapValue(0.0126, 0.005)).toBe(0.015)
    expect(snapValue(-0.0074, 0.005)).toBe(-0.005)
    expect(snapValue(-0.0001, 0.005)).toBe(0)
    expect(snapValue(0.0123, 0)).toBe(0.0123)
  })

  it('clamps Y coordinates above the floor plane', () => {
    expect(clampAboveFloor(-0.05)).toBe(0)
    expect(clampAboveFloor(-0)).toBe(0)
    expect(clampAboveFloor(0.0085)).toBe(0.0085)
    expect(clampAboveFloor(Number.NaN)).toBe(0)
  })

  it('snaps XZ to grid while preserving resting surface height', () => {
    // Resting on top of an 8.5 mm breadboard: X and Z snap to 5 mm, Y stays 8.5 mm.
    expect(snapPlacementPosition([0.013, 0.0085, -0.022], 0.005, false)).toEqual([
      0.015, 0.0085, -0.02,
    ])
    // Holding Shift disables XZ grid snap but still clamps below-floor Y.
    expect(snapPlacementPosition([0.013, -0.01, -0.022], 0.005, true)).toEqual([0.013, 0, -0.022])
  })

  it('snaps 3D coordinates and prevents negative Y', () => {
    expect(snapPosition3D([0.012, 0.013, -0.008], 0.005, false)).toEqual([0.01, 0.015, -0.01])
    expect(snapPosition3D([0.012, -0.02, 0.008], 0.005, false)).toEqual([0.01, 0, 0.01])
  })

  it('rotates ghost yaw in 90-degree increments and snaps angles to 15 degrees', () => {
    let yaw = 0
    yaw = rotateYawStep(yaw)
    expect(yaw).toBeCloseTo(GHOST_ROTATE_STEP_RAD, 5)
    yaw = rotateYawStep(yaw)
    expect(yaw).toBeCloseTo(Math.PI, 5)
    yaw = rotateYawStep(yaw)
    expect(yaw).toBeCloseTo((3 * Math.PI) / 2, 5)
    yaw = rotateYawStep(yaw)
    expect(yaw).toBe(0)

    const twentyDeg = (20 * Math.PI) / 180
    expect(snapAngle(twentyDeg, ROTATE_SNAP_RAD, false)).toBeCloseTo(ROTATE_SNAP_RAD, 5)
    expect(snapAngle(twentyDeg, ROTATE_SNAP_RAD, true)).toBeCloseTo(twentyDeg, 5)
  })

  it('converts ghost pose (position + yaw) into a valid floor-clamped Transform', () => {
    const q0 = yawToQuaternion(0)
    expect(q0).toEqual([0, 0, 0, 1])

    const t90 = ghostPoseToTransform([0.05, -0.004, 0.02], Math.PI / 2)
    expect(t90.position).toEqual([0.05, 0, 0.02])
    expect(t90.scale).toBe(1)
    expect(t90.rotation[0]).toBe(0)
    expect(t90.rotation[1]).toBeCloseTo(Math.SQRT1_2, 5)
    expect(t90.rotation[2]).toBe(0)
    expect(t90.rotation[3]).toBeCloseTo(Math.SQRT1_2, 5)
  })

  it('picks the nearest upward-facing surface hit and ignores vertical side walls', () => {
    const hit = pickSurfaceHit([
      { point: [0.01, 0.004, 0.02], normalY: 0.0 },
      { point: [0.01, 0.0085, 0.02], normalY: 0.99 },
    ])
    expect(hit).toEqual([0.01, 0.0085, 0.02])

    expect(pickSurfaceHit([{ point: [0, 0.01, 0], normalY: -0.5 }])).toBeNull()
  })

  it('compares transforms including opposite-sign equivalent quaternions', () => {
    const a = ghostPoseToTransform([0.05, 0, 0.02], Math.PI / 2)
    const b = {
      ...a,
      rotation: [-a.rotation[0], -a.rotation[1], -a.rotation[2], -a.rotation[3]] as [
        number,
        number,
        number,
        number,
      ],
    }
    expect(transformsEqual(a, b)).toBe(true)
    expect(
      transformsEqual(a, {
        ...a,
        position: [0.06, 0, 0.02],
      }),
    ).toBe(false)
  })

  it('returns sensible stand-in dimensions for parts and categories', () => {
    expect(estimateStandInSize('breadboard_830', 'prototyping')[0]).toBeCloseTo(0.165, 3)
    expect(estimateStandInSize('unknown_board', 'boards')[0]).toBeGreaterThan(0.04)
  })

  it('round-trips yaw degrees and quaternions cleanly into [0, 360)', () => {
    expect(quaternionToYawDeg([0, 0, 0, 1])).toBe(0)
    expect(quaternionToYawDeg(yawDegToQuaternion(0))).toBe(0)
    expect(quaternionToYawDeg(yawDegToQuaternion(90))).toBe(90)
    expect(quaternionToYawDeg(yawDegToQuaternion(180))).toBe(180)
    expect(quaternionToYawDeg(yawDegToQuaternion(270))).toBe(270)
    expect(quaternionToYawDeg(yawDegToQuaternion(-90))).toBe(270)
    expect(quaternionToYawDeg(yawDegToQuaternion(360))).toBe(0)
    expect(quaternionToYawDeg(yawDegToQuaternion(45.5))).toBeCloseTo(45.5, 2)
  })
})
