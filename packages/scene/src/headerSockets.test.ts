import { describe, expect, it } from 'vitest'
import {
  computeBreadboardContacts,
  explainBreadboardSnap,
  getSnapHostGrid,
  isSnapHostPartId,
  isSocketPin,
  snapPartToBreadboards,
  type PlacedBreadboardRef,
} from './breadboardSnap'
import { yawToQuaternion } from './placementMath'
import { snapHoleWorldPositions } from './wiringFeel'
import { defaultWireEndType } from './wireGeometry'

/** Female header sockets on the Uno and Mega (7.12, ADR-079). */
describe('board female header sockets', () => {
  const uno: PlacedBreadboardRef = {
    id: 'uno-1',
    partId: 'uno',
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
  }

  it('lists every header pin as a socket, without the male ICSP pins', () => {
    const grid = getSnapHostGrid('uno')!
    expect(grid.holes).toHaveLength(32)
    expect(grid.holes.some((h) => h.holeId.startsWith('ICSP_'))).toBe(false)
    expect(getSnapHostGrid('mega2560')!.holes).toHaveLength(86)
    expect(isSnapHostPartId('uno')).toBe(true)
    expect(isSnapHostPartId('esp32_devkit_v1')).toBe(false)
    expect(isSocketPin('uno', 'D13')).toBe(true)
    expect(isSocketPin('uno', 'ICSP_MOSI')).toBe(false)
  })

  it('snaps an LED into D13 and the GND next to it, seated at the top of the header', () => {
    // D13 is at x = -5.334 mm, GND_3 at -7.874 mm; the LED's legs are 2.54 mm apart.
    const match = snapPartToBreadboards({
      partId: 'led_5mm',
      worldPosition: [-0.0062, 0.02, -0.0238],
      yawRad: 0,
      breadboards: [uno],
    })
    expect(match).not.toBeNull()
    expect(match!.breadboardId).toBe('uno-1')
    expect(match!.contacts).toEqual([
      { pinId: 'anode', holeId: 'D13' },
      { pinId: 'cathode', holeId: 'GND_3' },
    ])
    expect(match!.snappedPosition[0]).toBeCloseTo(-0.006604, 6)
    expect(match!.snappedPosition[1]).toBeCloseTo(0.0101, 6)
    expect(match!.snappedPosition[2]).toBeCloseTo(-0.02413, 6)
  })

  it('makes the seated legs touch the board pins directly', () => {
    const contacts = computeBreadboardContacts([
      uno,
      {
        id: 'led-1',
        partId: 'led_5mm',
        position: [-0.006604, 0.0101, -0.02413],
        rotation: [0, 0, 0, 1],
      },
    ])
    expect(contacts).toEqual([
      {
        from: { partInstanceId: 'led-1', pinId: 'anode' },
        to: { partInstanceId: 'uno-1', pinId: 'D13' },
      },
      {
        from: { partInstanceId: 'led-1', pinId: 'cathode' },
        to: { partInstanceId: 'uno-1', pinId: 'GND_3' },
      },
    ])
  })

  it('does not connect a leg resting on the board but not in a socket', () => {
    const contacts = computeBreadboardContacts([
      uno,
      {
        id: 'led-1',
        partId: 'led_5mm',
        position: [-0.006604, 0, -0.02413],
        rotation: [0, 0, 0, 1],
      },
    ])
    expect(contacts).toEqual([])
  })

  it('follows a rotated board', () => {
    const rotated: PlacedBreadboardRef = {
      ...uno,
      position: [0.1, 0, 0.05],
      rotation: yawToQuaternion(Math.PI / 2),
    }
    // Board-local (x, z) -> world for a 90° yaw: (z, -x).
    const local = [-0.006604, -0.02413] as const
    const world: [number, number, number] = [0.1 + local[1], 0.02, 0.05 - local[0]]
    const match = snapPartToBreadboards({
      partId: 'led_5mm',
      worldPosition: world,
      yawRad: Math.PI / 2,
      breadboards: [rotated],
    })
    expect(match?.contacts.map((c) => c.holeId)).toEqual(['D13', 'GND_3'])
  })

  it('snaps into the Mega the same way', () => {
    const mega: PlacedBreadboardRef = { ...uno, id: 'mega-1', partId: 'mega2560' }
    // Mega D13 is at x = -21.844 mm, GND_3 at -24.384 mm.
    const match = snapPartToBreadboards({
      partId: 'led_5mm',
      worldPosition: [-0.0231, 0.02, -0.0241],
      yawRad: 0,
      breadboards: [mega],
    })
    expect(match?.contacts).toEqual([
      { pinId: 'anode', holeId: 'D13' },
      { pinId: 'cathode', holeId: 'GND_3' },
    ])
  })

  it('names the sockets in the snap chip and glows on them', () => {
    const explained = explainBreadboardSnap({
      partId: 'led_5mm',
      worldPosition: [-0.0062, 0.02, -0.0238],
      yawRad: 0,
      breadboards: [uno],
    })
    expect(explained?.state).toBe('ok')
    expect(explained?.reason).toBe('Plugs into header sockets D13, GND_3')
    const glow = snapHoleWorldPositions(explained!.match, [uno])
    expect(glow).toHaveLength(2)
    expect(glow[0]![0]).toBeCloseTo(-0.005334, 6)
    expect(glow[0]![1]).toBeCloseTo(0.0101, 6)
  })

  it('keeps male jumper ends for sockets and female ends for ICSP pins', () => {
    expect(defaultWireEndType('uno', 'D13')).toBe('male')
    expect(defaultWireEndType('mega2560', 'D53')).toBe('male')
    expect(defaultWireEndType('uno', 'ICSP_MOSI')).toBe('female')
    expect(defaultWireEndType('esp32_devkit_v1', 'D2')).toBe('female')
  })
})
