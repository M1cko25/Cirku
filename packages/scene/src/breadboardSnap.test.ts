import { describe, expect, it } from 'vitest'
import {
  BREADBOARD_HOLE_TOP_Y,
  BREADBOARD_PITCH_M,
  computeBreadboardContacts,
  explainBreadboardSnap,
  getBreadboardGrid,
  snapPartToBreadboards,
  type PlacedBreadboardRef,
} from './breadboardSnap'
import { yawToQuaternion } from './placementMath'

describe('breadboardSnap', () => {
  const bb400: PlacedBreadboardRef = {
    id: 'bb-1',
    partId: 'breadboard_400',
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
  }

  it('generates exact 400-point breadboard hole coordinates matching GLB grid', () => {
    const grid = getBreadboardGrid('breadboard_400')!
    expect(grid.holes.length).toBe(400)

    const a1 = grid.holes.find((h) => h.holeId === 'a1')!
    const j30 = grid.holes.find((h) => h.holeId === 'j30')!
    const bottomNeg1 = grid.holes.find((h) => h.holeId === 'bottom_neg_1')!
    const topNeg25 = grid.holes.find((h) => h.holeId === 'top_neg_25')!

    expect(a1.x).toBeCloseTo(-0.03683, 5)
    expect(a1.z).toBeCloseTo(0.01397, 5)
    expect(j30.x).toBeCloseTo(0.03683, 5)
    expect(j30.z).toBeCloseTo(-0.01397, 5)
    expect(bottomNeg1.x).toBeCloseTo(-0.03556, 5)
    expect(bottomNeg1.z).toBeCloseTo(0.02413, 5)
    expect(topNeg25.x).toBeCloseTo(0.03556, 5)
    expect(topNeg25.z).toBeCloseTo(-0.02413, 5)
  })

  it('snaps an LED onto two adjacent breadboard columns and emits exact hole contacts', () => {
    const match = snapPartToBreadboards({
      partId: 'led_5mm',
      worldPosition: [0.0002, BREADBOARD_HOLE_TOP_Y, 0.0039],
      yawRad: 0,
      breadboards: [bb400],
    })

    expect(match).not.toBeNull()
    expect(match!.breadboardId).toBe('bb-1')
    expect(match!.snappedPosition[1]).toBeCloseTo(BREADBOARD_HOLE_TOP_Y, 5)
    expect(match!.contacts).toHaveLength(2)

    const anode = match!.contacts.find((c) => c.pinId === 'anode')!
    const cathode = match!.contacts.find((c) => c.pinId === 'cathode')!
    // Anode and cathode sit in adjacent columns on row e (not shorted in same column!)
    expect(anode.holeId).toBe('e16')
    expect(cathode.holeId).toBe('e15')
  })

  it('snaps a 4-pitch resistor onto breadboard holes and connects cleanly with computeBreadboardContacts', () => {
    const resMatch = snapPartToBreadboards({
      partId: 'resistor',
      worldPosition: [-0.005, BREADBOARD_HOLE_TOP_Y, 0.00635],
      yawRad: 0,
      breadboards: [bb400],
    })
    expect(resMatch).not.toBeNull()
    expect(resMatch!.contacts).toHaveLength(2)

    const contacts = computeBreadboardContacts([
      bb400,
      {
        id: 'res-1',
        partId: 'resistor',
        position: resMatch!.snappedPosition,
        rotation: [0, 0, 0, 1],
      },
    ])

    expect(contacts).toHaveLength(2)
    expect(contacts[0]!.from.partInstanceId).toBe('res-1')
    expect(contacts[0]!.to.partInstanceId).toBe('bb-1')
    // Resistor pins span 4 columns
    const cols = contacts.map((c) => Number(c.to.pinId.slice(1))).sort((a, b) => a - b)
    expect(cols[1]! - cols[0]!).toBe(4)
  })

  it('snaps rotated parts (90 deg) onto vertical columns on a rotated breadboard', () => {
    const rotatedBb: PlacedBreadboardRef = {
      id: 'bb-rot',
      partId: 'breadboard_170',
      position: [0.1, 0, -0.05],
      rotation: yawToQuaternion(Math.PI / 2),
    }

    const match = snapPartToBreadboards({
      partId: 'led_5mm',
      worldPosition: [0.1 + 0.00635, BREADBOARD_HOLE_TOP_Y, -0.05 + BREADBOARD_PITCH_M * 0.5],
      yawRad: Math.PI / 2,
      breadboards: [rotatedBb],
    })

    expect(match).not.toBeNull()
    expect(match!.contacts).toHaveLength(2)
    const contacts = computeBreadboardContacts([
      rotatedBb,
      {
        id: 'led-rot',
        partId: 'led_5mm',
        position: match!.snappedPosition,
        rotation: yawToQuaternion(Math.PI / 2),
      },
    ])
    expect(contacts).toHaveLength(2)
  })

  it('returns null when a part is placed far away from any breadboard', () => {
    const match = snapPartToBreadboards({
      partId: 'led_5mm',
      worldPosition: [0.3, 0, 0.3],
      yawRad: 0,
      breadboards: [bb400],
    })
    expect(match).toBeNull()
  })
})

describe('capacitors, diodes and transistors seat in breadboard holes', () => {
  const bb830: PlacedBreadboardRef = {
    id: 'bb',
    partId: 'breadboard_830',
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
  }
  const x = (col: number) => (col - 32) * BREADBOARD_PITCH_M
  const contactsOf = (partId: string, position: [number, number, number]) =>
    computeBreadboardContacts([bb830, { id: 'p', partId, position, rotation: [0, 0, 0, 1] }])
      .map((c) => `${c.from.pinId}:${c.to.pinId}`)
      .sort()

  it('a 10 µF capacitor between columns 22 and 23 touches c22 and c23', () => {
    expect(contactsOf('cap_elec_10uf', [x(22.5), BREADBOARD_HOLE_TOP_Y, 0.00889])).toEqual([
      'negative:c22',
      'positive:c23',
    ])
  })

  it('a 1N4007 spans 4 columns like a resistor', () => {
    expect(contactsOf('diode_1n4007', [x(10), BREADBOARD_HOLE_TOP_Y, 0.00381])).toEqual([
      'anode:e8',
      'cathode:e12',
    ])
  })

  it('a 2N2222 puts E, B, C in three neighbouring columns', () => {
    expect(contactsOf('npn_2n2222', [x(30), BREADBOARD_HOLE_TOP_Y, -0.00381])).toEqual([
      'B:f30',
      'C:f31',
      'E:f29',
    ])
  })

  it('a DIP-14 chip straddles the centre gap: pins 1-7 in row e, 8-14 in row f, one column each', () => {
    const contacts = contactsOf('ic_74hc00', [x(20), BREADBOARD_HOLE_TOP_Y, 0])
    expect(contacts).toHaveLength(14)
    expect(contacts).toContain('1A:e17') // pin 1 at the notch end
    expect(contacts).toContain('GND:e23') // pin 7
    expect(contacts).toContain('3Y:f23') // pin 8, across the gap from pin 7
    expect(contacts).toContain('VCC:f17') // pin 14, across the gap from pin 1
    const cols = contacts.map((c) => c.split(':')[1]!.slice(1))
    for (const col of new Set(cols)) expect(cols.filter((c) => c === col)).toHaveLength(2)
  })

  it('a DIP-16 74HC595 spans 8 columns and has QA (pin 15) next to VCC (pin 16)', () => {
    const contacts = contactsOf('ic_74hc595', [x(20.5), BREADBOARD_HOLE_TOP_Y, 0])
    expect(contacts).toHaveLength(16)
    expect(contacts).toContain('QB:e17')
    expect(contacts).toContain('GND:e24')
    expect(contacts).toContain('QHS:f24')
    expect(contacts).toContain('VCC:f17')
    expect(contacts).toContain('QA:f18')
  })

  it('snaps a DIP-14 from a slightly off position and reports no shorted strips', () => {
    const match = snapPartToBreadboards({
      partId: 'ic_74hc86',
      worldPosition: [x(20) + 0.0004, BREADBOARD_HOLE_TOP_Y, 0.0003],
      yawRad: 0,
      breadboards: [bb830],
    })
    expect(match).not.toBeNull()
    expect(match!.contacts).toHaveLength(14)
    const strips = match!.contacts.map(
      (c) => (c.holeId[0]! <= 'e' ? 'top' : 'bottom') + c.holeId.slice(1),
    )
    expect(new Set(strips).size).toBe(14)
    const explained = explainBreadboardSnap({
      partId: 'ic_74hc86',
      worldPosition: [x(20), BREADBOARD_HOLE_TOP_Y, 0],
      yawRad: 0,
      breadboards: [bb830],
    })
    expect(explained?.state).toBe('ok')
  })

  it('a DIP-14 placed on one side of the gap does not snap (it would short its rows)', () => {
    const match = snapPartToBreadboards({
      partId: 'ic_74hc00',
      worldPosition: [x(20), BREADBOARD_HOLE_TOP_Y, 0.02],
      yawRad: 0,
      breadboards: [bb830],
    })
    expect(match).toBeNull()
  })
})
