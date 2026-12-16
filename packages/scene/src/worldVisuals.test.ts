import { describe, expect, it } from 'vitest'
import { SCENE_DEFAULTS } from './defaults'
import { applyZoneHandleDrag, computeDayNightLighting } from './worldVisuals'

describe('worldVisuals (3.5, 3.6)', () => {
  it('returns default studio lighting when day/night override is inactive', () => {
    const lighting = computeDayNightLighting(2, false)
    expect(lighting.backgroundColor).toBe(SCENE_DEFAULTS.background)
    expect(lighting.sunIntensity).toBeCloseTo(1.25, 3)
  })

  it('produces dark blue night lighting at midnight and bright warm daylight at noon', () => {
    const night = computeDayNightLighting(0, true)
    const noon = computeDayNightLighting(12, true)
    const sunset = computeDayNightLighting(18, true)

    expect(noon.sunIntensity).toBeGreaterThan(night.sunIntensity * 3)
    expect(noon.ambientIntensity).toBeGreaterThan(night.ambientIntensity * 2)
    expect(night.backgroundColor).toBe('#141c2e')
    expect(noon.backgroundColor).toBe('#f4f5f7')
    // Sunset light is warmer than midday sun (more red than blue)
    const sunsetR = Number.parseInt(sunset.sunColor.slice(1, 3), 16)
    const sunsetB = Number.parseInt(sunset.sunColor.slice(5, 7), 16)
    expect(sunsetR).toBeGreaterThan(sunsetB)
  })

  it('clamps zone handle drags to minimum size and floor elevation', () => {
    const widened = applyZoneHandleDrag([-1, 0, -1], [1, 2, 1], 0, 1, 2.345)
    expect(widened.max[0]).toBe(2.35)
    expect(widened.min[0]).toBe(-1)

    const clampedFloor = applyZoneHandleDrag([-1, 0.2, -1], [1, 2, 1], 1, -1, -0.5)
    expect(clampedFloor.min[1]).toBe(0)

    const clampedMinThickness = applyZoneHandleDrag([-1, 0, -1], [1, 2, 1], 0, -1, 1.5, 0.2)
    expect(clampedMinThickness.min[0]).toBe(0.8)
  })
})
