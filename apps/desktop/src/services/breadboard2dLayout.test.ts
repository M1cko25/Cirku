import { describe, expect, it } from 'vitest'
import { IDENTITY_TRANSFORM, type PartInstance } from '@cirku/project-format'
import {
  buildPart2DLayout,
  buildPart2DLayouts,
  buildRoundedWireSvgPath,
  buildWireSvgPathsWithHops,
  computeAutoFitViewBox,
  resolve2DPinCoords,
  sampleWire2D,
  WIRE_HOP_RADIUS_MM,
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

describe('wire hops in the 2D view (Wire Hop-overs v1)', () => {
  const across = { start: { x: 0, y: 10 }, end: { x: 40, y: 10 }, bends: [[30, 10]] as const }
  const down = { start: { x: 20, y: 0 }, end: { x: 20, y: 30 }, bends: [[20, 25]] as const }

  it('keeps the plain path for wires that do not cross', () => {
    const lone = buildWireSvgPathsWithHops([across])
    expect(lone[0]).toBe(buildRoundedWireSvgPath(across.start, across.end, across.bends))
  })

  it('gives the newer wire a half-circle jump where it crosses an older one', () => {
    const [older, newer] = buildWireSvgPathsWithHops([down, across])
    expect(older).not.toContain(' A ')
    expect(newer).toContain(` A ${WIRE_HOP_RADIUS_MM} ${WIRE_HOP_RADIUS_MM} 0 0 1`)
    expect(newer).toContain(`L ${20 - WIRE_HOP_RADIUS_MM} 10`)
  })

  it('does not jump where two wires only meet at a pin', () => {
    const a = { start: { x: 0, y: 0 }, end: { x: 20, y: 0 }, bends: [[10, 0]] as const }
    const b = { start: { x: 20, y: 0 }, end: { x: 20, y: 20 }, bends: [[20, 10]] as const }
    expect(buildWireSvgPathsWithHops([a, b])[1]).not.toContain(' A ')
  })

  it('samples the gentle no-bend curve through the same end points', () => {
    const pts = sampleWire2D({ x: 0, y: 0 }, { x: 30, y: 0 }, [])
    expect(pts[0]).toEqual({ x: 0, y: 0 })
    expect(pts[pts.length - 1]).toEqual({ x: 30, y: 0 })
    expect(pts.length).toBeGreaterThan(10)
  })
})

describe('mounted boards in the 2D view', () => {
  const mounted = (
    id: string,
    partId: string,
    hostId: string,
    position: [number, number, number],
  ) =>
    ({
      ...makePart(id, partId, id, position),
      mount: { hostId, header: 'arduino_r3' },
    }) as PartInstance

  it('draws a shield as an outline over its host, with its header pins on the host pins', () => {
    const uno = makePart('u', 'uno', 'Uno 1', [0.1, 0, 0.05])
    const shield = mounted('s', 'shield_lcd_keypad', 'u', [0.1, 0.0101, 0.05])
    const [unoLayout, shieldLayout] = buildPart2DLayouts([uno, shield])
    expect(unoLayout!.mountedOn).toBeUndefined()
    expect(shieldLayout!.mountedOn).toBe('u')
    const hostD13 = resolve2DPinCoords([unoLayout!], { partInstanceId: 'u', pinId: 'D13' })!
    const shieldD13 = resolve2DPinCoords([shieldLayout!], { partInstanceId: 's', pinId: 'D13' })!
    expect(shieldD13.x).toBeCloseTo(hostD13.x, 1)
    expect(shieldD13.y).toBeCloseTo(hostD13.y, 1)
    expect(shieldLayout!.pins.find((p) => p.pinId === 'D13')?.onHost).toBe(true)
  })

  it('lays hosts out first so a stack of two shields works, and keeps the input order', () => {
    const uno = makePart('u', 'uno', 'Uno 1')
    const top = mounted('t', 'shield_relay_4ch', 'm', [0, 0.02, 0])
    const mid = mounted('m', 'shield_motor_l293d', 'u', [0, 0.01, 0])
    const layouts = buildPart2DLayouts([top, uno, mid])
    expect(layouts.map((l) => l.part.id)).toEqual(['t', 'u', 'm'])
    expect(layouts[0]!.mountedOn).toBe('m')
    const hostPin = layouts[1]!.pins.find((p) => p.pinId === 'D4')!
    expect(layouts[0]!.pins.find((p) => p.pinId === 'D4')).toMatchObject({
      wx: hostPin.wx,
      wy: hostPin.wy,
    })
  })

  it('draws a board whose host is hidden as a normal part', () => {
    const shield = mounted('s', 'shield_proto', 'gone', [0, 0, 0])
    expect(buildPart2DLayouts([shield])[0]!.mountedOn).toBeUndefined()
  })
})
