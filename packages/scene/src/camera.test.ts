import { describe, expect, it } from 'vitest'
import { easeOutCubic, getFocusPose, getHomePose, getPresetPose, lerpVec3 } from './camera'

describe('scene camera helpers', () => {
  it('computes perspective (orbit), top, and front preset poses around a target', () => {
    const orbit = getPresetPose('orbit')
    expect(orbit.preset).toBe('orbit')
    expect(orbit.position[1]).toBeGreaterThan(0.2)

    const top = getPresetPose('top', [0.1, 0, 0.05])
    expect(top.preset).toBe('top')
    expect(top.target).toEqual([0.1, 0, 0.05])
    expect(top.position[0]).toBeCloseTo(0.1, 5)
    expect(top.position[1]).toBeGreaterThan(0.4)

    const front = getPresetPose('front')
    expect(front.preset).toBe('front')
    expect(front.position[2]).toBeGreaterThan(0.3)
  })

  it('frames a focus target at the requested distance while staying above the floor', () => {
    const pose = getFocusPose([0.1, 0.02, -0.05], [0.35, 0.3, 0.35], [0, 0, 0], 0.25)
    const dist = Math.hypot(
      pose.position[0] - pose.target[0],
      pose.position[1] - pose.target[1],
      pose.position[2] - pose.target[2],
    )
    expect(pose.target).toEqual([0.1, 0.02, -0.05])
    expect(dist).toBeCloseTo(0.25, 4)
    expect(pose.position[1]).toBeGreaterThan(pose.target[1])
  })

  it('home pose returns to orbit looking at the origin', () => {
    const home = getHomePose()
    expect(home.preset).toBe('orbit')
    expect(home.target).toEqual([0, 0, 0])
  })

  it('eases and interpolates vectors cleanly', () => {
    expect(easeOutCubic(0)).toBe(0)
    expect(easeOutCubic(1)).toBe(1)
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5)
    expect(lerpVec3([0, 0, 0], [1, 2, 4], 0.5)).toEqual([0.5, 1, 2])
  })
})
