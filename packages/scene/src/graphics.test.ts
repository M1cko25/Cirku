import { describe, expect, it } from 'vitest'
import {
  FPS_LIMIT_HEADROOM,
  GRAPHICS_PROFILES,
  resolveFrameLimit,
  resolvePixelRatio,
  type GraphicsLevel,
} from './graphics'

/** Same rule as vueuse `useRafFn` with `fpsLimit`: skip a frame while less than 1000/limit ms passed. */
function renderedFps(screenHz: number, limit: number | undefined): number {
  const frameMs = 1000 / screenHz
  let last = 0
  let rendered = 0
  for (let i = 1; i <= screenHz * 10; i++) {
    const t = i * frameMs
    if (limit && t - last < 1000 / limit) continue
    last = t
    rendered++
  }
  return rendered / 10
}

describe('graphics profiles', () => {
  it.each([60, 120, 144])('caps never drop below the target on a %i Hz screen', (hz) => {
    const levels: GraphicsLevel[] = ['low', 'medium']
    for (const level of levels) {
      const profile = GRAPHICS_PROFILES[level]
      const fps = renderedFps(hz, resolveFrameLimit(profile))
      expect(fps).toBeGreaterThanOrEqual(profile.fpsCap!)
      expect(fps).toBeLessThanOrEqual(profile.fpsCap! * FPS_LIMIT_HEADROOM)
    }
    expect(renderedFps(hz, resolveFrameLimit(GRAPHICS_PROFILES.high))).toBe(hz)
  })

  it('Low renders at pixel ratio 1, others cap at 2', () => {
    expect(resolvePixelRatio(GRAPHICS_PROFILES.low, 2)).toBe(1)
    expect(resolvePixelRatio(GRAPHICS_PROFILES.medium, 3)).toBe(2)
    expect(resolvePixelRatio(GRAPHICS_PROFILES.high, 1.25)).toBe(1.25)
  })
})
