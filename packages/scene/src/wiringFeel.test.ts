import { describe, expect, it } from 'vitest'
import {
  BREADBOARD_HOLE_TOP_Y,
  PIN_SEAT_DEPTH_M,
  explainBreadboardSnap,
  getBreadboardGrid,
  pinSeatDropM,
  snapPartToBreadboards,
  type PlacedBreadboardRef,
} from './breadboardSnap'
import {
  SNAP_MAGNET_PX,
  magnetRadiusM,
  metresPerPixel,
  pinPickRadiusPx,
  snapPreviewOf,
} from './wiringFeel'

const bb: PlacedBreadboardRef = {
  id: 'bb-1',
  partId: 'breadboard_400',
  position: [0, 0, 0],
  rotation: [0, 0, 0, 1],
}

describe('magnet range on screen (7.12)', () => {
  it('is about 12 px at any zoom: the world radius grows with the distance', () => {
    const near = magnetRadiusM(0.1, 50, 800)
    const far = magnetRadiusM(0.3, 50, 800)
    expect(far).toBeGreaterThan(near)
    // far is not clamped: 12 px at 0.3 m with a 50° lens on an 800 px tall view
    expect(far).toBeCloseTo(SNAP_MAGNET_PX * metresPerPixel(0.3, 50, 800), 6)
  })

  it('stays inside sane limits and survives a zero-size viewport', () => {
    expect(magnetRadiusM(100, 50, 800)).toBeLessThanOrEqual(0.0076)
    expect(magnetRadiusM(0.001, 50, 800)).toBeGreaterThanOrEqual(0.0015)
    expect(Number.isFinite(magnetRadiusM(1, 50, 0))).toBe(true)
  })

  it('Alt shrinks the pin pick radius so snapping is off', () => {
    expect(pinPickRadiusPx(false)).toBe(12)
    expect(pinPickRadiusPx(true)).toBeLessThan(5)
  })

  it('a smaller magnet radius stops a far-off cursor from snapping a part onto a hole', () => {
    // in the centre channel: 3.8 mm from the nearest row of holes
    const input = {
      partId: 'led_5mm',
      worldPosition: [0.0002, BREADBOARD_HOLE_TOP_Y, 0] as [number, number, number],
      yawRad: 0,
      breadboards: [bb],
    }
    expect(snapPartToBreadboards({ ...input, magnetRadiusM: 0.0076 })).not.toBeNull()
    expect(snapPartToBreadboards({ ...input, magnetRadiusM: 0.0015 })).toBeNull()
  })
})

describe('snap preview (7.12)', () => {
  it('is green when every pin lines up with a hole', () => {
    const e = explainBreadboardSnap({
      partId: 'led_5mm',
      worldPosition: [0.0002, BREADBOARD_HOLE_TOP_Y, 0.0039],
      yawRad: 0,
      breadboards: [bb],
    })
    expect(e?.state).toBe('ok')
    expect(snapPreviewOf(e)).toMatchObject({ tone: 'ok' })
  })

  it('is amber with the reason when two pins would share one strip', () => {
    // Turn the LED a quarter turn: its two legs land in the same column, a–e strip.
    const e = explainBreadboardSnap({
      partId: 'led_5mm',
      worldPosition: [0.0002, BREADBOARD_HOLE_TOP_Y, 0.0039],
      yawRad: Math.PI / 2,
      breadboards: [bb],
    })
    expect(e?.state).toBe('warn')
    expect(e?.reason).toMatch(/anode and cathode would share strip/)
    expect(snapPreviewOf(e)?.tone).toBe('warn')
  })

  it('is amber and names the pins that are off the holes when only some line up', () => {
    // A part whose second pin is 1.3 mm off the pitch: pin 1 fits a hole, pin 2 does not.
    const e = explainBreadboardSnap({
      partId: 'skew',
      localPins: [
        { pinId: '1', x: 0, y: -0.006, z: 0 },
        { pinId: '2', x: 0.0038, y: -0.006, z: 0 },
      ],
      worldPosition: [0, BREADBOARD_HOLE_TOP_Y, 0.0039],
      yawRad: 0,
      breadboards: [bb],
    })
    expect(e).toMatchObject({ state: 'warn', match: null })
    expect(e?.reason).toMatch(/Pin 2 not over a hole/)
  })

  it('says nothing away from breadboards and for parts that are not through-hole', () => {
    expect(
      explainBreadboardSnap({
        partId: 'led_5mm',
        worldPosition: [1, 0, 1],
        yawRad: 0,
        breadboards: [bb],
      }),
    ).toBeNull()
    expect(
      explainBreadboardSnap({
        partId: 'uno',
        worldPosition: [0, 0, 0],
        yawRad: 0,
        breadboards: [bb],
      }),
    ).toBeNull()
    expect(snapPreviewOf(null)).toBeNull()
  })
})

describe('pin seating depth (7.12)', () => {
  it('leaves long-legged parts alone and sinks flush pins by the seat depth', () => {
    expect(pinSeatDropM([{ pinId: 'a', x: 0, y: -0.006, z: 0 }])).toBe(0)
    expect(pinSeatDropM([{ pinId: 'a', x: 0, y: 0, z: 0 }])).toBeCloseTo(PIN_SEAT_DEPTH_M, 6)
    expect(pinSeatDropM([{ pinId: 'a', x: 0, y: -0.0005, z: 0 }])).toBeCloseTo(0.0015, 6)
  })

  it('snaps a flush-pinned part below the hole top, within the contact tolerance', () => {
    const grid = getBreadboardGrid('breadboard_400')!
    const e15 = grid.holes.find((h) => h.holeId === 'e15')!
    const match = snapPartToBreadboards({
      partId: 'flush',
      localPins: [
        { pinId: '1', x: 0, y: 0, z: 0 },
        { pinId: '2', x: 0.00254, y: 0, z: 0 },
      ],
      worldPosition: [e15.x, BREADBOARD_HOLE_TOP_Y, e15.z],
      yawRad: 0,
      breadboards: [bb],
    })
    expect(match?.snappedPosition[1]).toBeCloseTo(BREADBOARD_HOLE_TOP_Y - PIN_SEAT_DEPTH_M, 5)
  })
})
