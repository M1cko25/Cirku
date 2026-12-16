import { describe, expect, it } from 'vitest'
import { IDENTITY_TRANSFORM, type PartInstance } from '@cirku/project-format'
import {
  buildPart2DLayout,
  buildRoundedWireSvgPath,
  computeAutoFitViewBox,
  resolve2DPinCoords,
} from './breadboard2dLayout'

function makePart(
  id: string,
  partId: string,
  name: string,
  position: [number, number, number] = [0, 0, 0],
): PartInstance {
  return {
    id,
    partId,
    name,
    transform: { ...IDENTITY_TRANSFORM, position },
    properties: {},
    pinLabels: {},
  }
}

describe('breadboard2dLayout', () => {
  it('projects Uno and Breadboard 400 pins at exact 2.54 mm coordinates', () => {
    const uno = makePart('uno-1', 'uno', 'Uno 1', [-0.09, 0, 0])
    const bb = makePart('bb-1', 'breadboard_400', 'Breadboard 1', [0, 0, 0])

    const unoLayout = buildPart2DLayout(uno)
    const bbLayout = buildPart2DLayout(bb)

    expect(unoLayout.isBreadboard).toBe(false)
    expect(bbLayout.isBreadboard).toBe(true)
    expect(bbLayout.pins.length).toBe(400)

    const d13 = resolve2DPinCoords([unoLayout, bbLayout], {
      partInstanceId: 'uno-1',
      pinId: 'D13',
    })
    expect(d13).not.toBeNull()
    expect(d13!.x).toBeCloseTo(-95.33, 1)
    expect(d13!.y).toBeCloseTo(-24.13, 1)

    const a1 = resolve2DPinCoords([unoLayout, bbLayout], {
      partInstanceId: 'bb-1',
      pinId: 'a1',
    })
    expect(a1!.x).toBeCloseTo(-36.83, 1)
    expect(a1!.y).toBeCloseTo(13.97, 1)
  })

  it('builds rounded SVG paths with quadratic corners for bent wires', () => {
    const straightCurve = buildRoundedWireSvgPath({ x: 0, y: 0 }, { x: 40, y: 0 }, [])
    expect(straightCurve).toMatch(/^M 0 0 Q /)

    const bent = buildRoundedWireSvgPath({ x: 0, y: 0 }, { x: 40, y: 20 }, [[20, 0]])
    expect(bent).toContain('Q 20 0')
    expect(bent).toMatch(/L 40 20$/)
  })

  it('computes a framing viewBox around placed parts', () => {
    const emptyBox = computeAutoFitViewBox([])
    expect(emptyBox.width).toBeGreaterThan(100)

    const uno = buildPart2DLayout(makePart('uno-1', 'uno', 'Uno 1', [-0.1, 0, 0]))
    const bb = buildPart2DLayout(makePart('bb-1', 'breadboard_400', 'Breadboard 1', [0.05, 0, 0]))
    const fit = computeAutoFitViewBox([uno, bb])
    expect(fit.x).toBeLessThan(-100)
    expect(fit.x + fit.width).toBeGreaterThan(80)
  })
})
