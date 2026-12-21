import { describe, expect, it } from 'vitest'
import { BREADBOARD_HOLE_TOP_Y, snapPartToBreadboards } from '@cirku/parts/breadboard'
import {
  createEmptyProject,
  IDENTITY_TRANSFORM,
  parseProject,
  serializeProject,
} from '@cirku/project-format'
import {
  CommandError,
  createProjectApi,
  findOccupancyViolations,
  getOccupiedPinKeys,
  isPinOccupied,
  WIRE_OCCUPIED_TOOLTIP,
} from './index'

const NOW = '2026-12-16T00:00:00.000Z'

function makeBreadboardProject() {
  const api = createProjectApi(createEmptyProject({ id: 'occ-1', name: 'Occupancy', now: NOW }))
  api.run('add_part', {
    id: 'uno-1',
    partId: 'uno',
    name: 'Uno 1',
    transform: { ...IDENTITY_TRANSFORM, position: [-0.1, 0, 0] },
  })
  api.run('add_part', {
    id: 'bb-1',
    partId: 'breadboard_400',
    name: 'Breadboard 1',
    transform: { ...IDENTITY_TRANSFORM, position: [0, 0, 0] },
  })
  return api
}

describe('step 3.0 pin and breadboard hole occupancy', () => {
  it('rejects a second wire end on an already-wired MCU pin in add_wire', () => {
    const api = makeBreadboardProject()
    api.run('add_wire', {
      id: 'w1',
      from: { partInstanceId: 'uno-1', pinId: 'D13' },
      to: { partInstanceId: 'bb-1', pinId: 'a5' },
    })

    expect(isPinOccupied(api.project, { partInstanceId: 'uno-1', pinId: 'D13' })).toBe(true)
    expect(isPinOccupied(api.project, { partInstanceId: 'uno-1', pinId: 'D12' })).toBe(false)

    expect(() =>
      api.run('add_wire', {
        id: 'w2',
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'bb-1', pinId: 'a6' },
      }),
    ).toThrow(CommandError)

    expect(() =>
      api.run('add_wire', {
        id: 'w3',
        from: { partInstanceId: 'bb-1', pinId: 'a6' },
        to: { partInstanceId: 'uno-1', pinId: 'D13' },
      }),
    ).toThrow(WIRE_OCCUPIED_TOOLTIP)
  })

  it('rejects a second wire end on the same breadboard hole, while allowing another hole in the same row', () => {
    const api = makeBreadboardProject()
    api.run('add_wire', {
      id: 'w1',
      from: { partInstanceId: 'uno-1', pinId: 'D13' },
      to: { partInstanceId: 'bb-1', pinId: 'a5' },
    })

    // Same hole a5 is refused
    expect(() =>
      api.run('add_wire', {
        id: 'w2',
        from: { partInstanceId: 'uno-1', pinId: 'D12' },
        to: { partInstanceId: 'bb-1', pinId: 'a5' },
      }),
    ).toThrow(WIRE_OCCUPIED_TOOLTIP)

    // Another hole in the same strip (b5) succeeds
    api.run('add_wire', {
      id: 'w2',
      from: { partInstanceId: 'uno-1', pinId: 'D12' },
      to: { partInstanceId: 'bb-1', pinId: 'b5' },
    })
    expect(api.project.wires).toHaveLength(2)
  })

  it('treats a breadboard hole with a plugged-in part leg as occupied', () => {
    const api = makeBreadboardProject()
    const ledSnap = snapPartToBreadboards({
      partId: 'led_5mm',
      worldPosition: [0.0002, BREADBOARD_HOLE_TOP_Y, 0.0039],
      yawRad: 0,
      breadboards: [
        {
          id: 'bb-1',
          partId: 'breadboard_400',
          position: [0, 0, 0],
          rotation: [0, 0, 0, 1],
        },
      ],
    })!

    api.run('add_part', {
      id: 'led-1',
      partId: 'led_5mm',
      name: 'LED 1',
      transform: { ...IDENTITY_TRANSFORM, position: ledSnap.snappedPosition },
    })

    const anodeHole = ledSnap.contacts.find((c) => c.pinId === 'anode')!.holeId
    const anodeCol = anodeHole.slice(1)
    const occupiedKeys = getOccupiedPinKeys(api.project)
    expect(occupiedKeys.has(`bb-1:${anodeHole}`)).toBe(true)
    expect(occupiedKeys.has('led-1:anode')).toBe(true)

    // Refuses wiring directly into the hole holding the LED leg
    expect(() =>
      api.run('add_wire', {
        id: 'w-bad-hole',
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'bb-1', pinId: anodeHole },
      }),
    ).toThrow(/occupied by a part leg/)

    // Refuses wiring directly onto the seated LED leg itself
    expect(() =>
      api.run('add_wire', {
        id: 'w-bad-leg',
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'led-1', pinId: 'anode' },
      }),
    ).toThrow(/occupied by a part leg/)

    // Succeeds on another free hole in the same breadboard row (e.g. a16)
    api.run('add_wire', {
      id: 'w-good',
      from: { partInstanceId: 'uno-1', pinId: 'D13' },
      to: { partInstanceId: 'bb-1', pinId: `a${anodeCol}` },
    })
    expect(api.project.wires).toHaveLength(1)
    expect(findOccupancyViolations(api.project)).toEqual([])
  })

  it('rejects self-loop wires connecting a pin to itself', () => {
    const api = makeBreadboardProject()
    expect(() =>
      api.run('add_wire', {
        id: 'w-self',
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'uno-1', pinId: 'D13' },
      }),
    ).toThrow(/to itself/)
  })

  it('occupies two holes per column for a DIP chip across the centre gap, one leg per hole', () => {
    const api = makeBreadboardProject()
    const snap = snapPartToBreadboards({
      partId: 'ic_74hc00',
      worldPosition: [0, BREADBOARD_HOLE_TOP_Y, 0],
      yawRad: 0,
      breadboards: [
        { id: 'bb-1', partId: 'breadboard_400', position: [0, 0, 0], rotation: [0, 0, 0, 1] },
      ],
    })!
    api.run('add_part', {
      id: 'ic-1',
      partId: 'ic_74hc00',
      name: 'U1',
      transform: { ...IDENTITY_TRANSFORM, position: snap.snappedPosition },
    })
    const keys = getOccupiedPinKeys(api.project)
    for (const c of snap.contacts) {
      expect(keys.has(`bb-1:${c.holeId}`)).toBe(true)
      expect(keys.has(`ic-1:${c.pinId}`)).toBe(true)
    }
    expect(snap.contacts).toHaveLength(14)
    expect(new Set(snap.contacts.map((c) => c.holeId)).size).toBe(14)
    const vcc = snap.contacts.find((c) => c.pinId === 'VCC')!.holeId
    const gnd = snap.contacts.find((c) => c.pinId === 'GND')!.holeId
    expect(vcc[0]).toBe('f')
    expect(gnd[0]).toBe('e')
    // Wiring into a hole with a chip leg is refused; the free holes of the strip still work.
    expect(() =>
      api.run('add_wire', {
        id: 'w-bad',
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'bb-1', pinId: vcc },
      }),
    ).toThrow(/occupied by a part leg/)
    const free = `j${vcc.slice(1)}`
    api.run('add_wire', {
      id: 'w-ok',
      from: { partInstanceId: 'uno-1', pinId: 'D13' },
      to: { partInstanceId: 'bb-1', pinId: free },
    })
    expect(api.project.wires).toHaveLength(1)
  })

  it('opens older projects with doubled holes cleanly and reports occupancy violations', () => {
    const legacy = createEmptyProject({ id: 'legacy-1', name: 'Old Phase 2 Project', now: NOW })
    const ledSnap = snapPartToBreadboards({
      partId: 'led_5mm',
      worldPosition: [0.0002, BREADBOARD_HOLE_TOP_Y, 0.0039],
      yawRad: 0,
      breadboards: [
        {
          id: 'bb-1',
          partId: 'breadboard_400',
          position: [0, 0, 0],
          rotation: [0, 0, 0, 1],
        },
      ],
    })!
    const anodeHole = ledSnap.contacts.find((c) => c.pinId === 'anode')!.holeId

    legacy.parts.push(
      {
        id: 'uno-1',
        partId: 'uno',
        name: 'Uno 1',
        transform: { ...IDENTITY_TRANSFORM, position: [-0.1, 0, 0] },
        properties: {},
        pinLabels: {},
      },
      {
        id: 'bb-1',
        partId: 'breadboard_400',
        name: 'Breadboard 1',
        transform: { ...IDENTITY_TRANSFORM, position: [0, 0, 0] },
        properties: {},
        pinLabels: {},
      },
      {
        id: 'led-1',
        partId: 'led_5mm',
        name: 'LED 1',
        transform: { ...IDENTITY_TRANSFORM, position: ledSnap.snappedPosition },
        properties: {},
        pinLabels: {},
      },
    )
    legacy.wires.push(
      {
        id: 'w1',
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'bb-1', pinId: 'a5' },
        color: '#eab308',
        bends: [],
      },
      {
        id: 'w2',
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'bb-1', pinId: 'a5' },
        color: '#2563eb',
        bends: [],
      },
      {
        id: 'w3',
        from: { partInstanceId: 'uno-1', pinId: 'D12' },
        to: { partInstanceId: 'bb-1', pinId: anodeHole },
        color: '#16a34a',
        bends: [],
      },
    )

    // Serializing and re-parsing an old project succeeds without dropping wires.
    const parsed = parseProject(serializeProject(legacy))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const api = createProjectApi(parsed.project)
    expect(api.project.wires).toHaveLength(3)

    const violations = findOccupancyViolations(api.project)
    expect(violations).toHaveLength(3)
    expect(violations.some((v) => v.pin.partInstanceId === 'uno-1' && v.pin.pinId === 'D13')).toBe(
      true,
    )
    expect(violations.some((v) => v.pin.partInstanceId === 'bb-1' && v.pin.pinId === 'a5')).toBe(
      true,
    )
    expect(
      violations.some((v) => v.pin.partInstanceId === 'bb-1' && v.pin.pinId === anodeHole),
    ).toBe(true)
  })
})

describe('7.12 board header sockets (ADR-080)', () => {
  function makeUnoLedProject() {
    const api = createProjectApi(createEmptyProject({ id: 'occ-s', name: 'Sockets', now: NOW }))
    api.run('add_part', {
      id: 'uno-1',
      partId: 'uno',
      name: 'Uno 1',
      transform: { ...IDENTITY_TRANSFORM, position: [0, 0, 0] },
    })
    // LED legs in D13 and GND_3.
    api.run('add_part', {
      id: 'led-1',
      partId: 'led_5mm',
      name: 'LED 1',
      transform: { ...IDENTITY_TRANSFORM, position: [-0.006604, 0.0101, -0.02413] },
    })
    return api
  }

  it('marks a socket with a leg in it as occupied and refuses a wire there', () => {
    const api = makeUnoLedProject()
    expect(isPinOccupied(api.project, { partInstanceId: 'uno-1', pinId: 'D13' })).toBe(true)
    expect(isPinOccupied(api.project, { partInstanceId: 'uno-1', pinId: 'D12' })).toBe(false)
    expect(() =>
      api.run('add_wire', {
        id: 'w1',
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'uno-1', pinId: 'D12' },
      }),
    ).toThrow(CommandError)
  })

  it('explains a wire and a leg in the same socket', () => {
    const api = createProjectApi(createEmptyProject({ id: 'occ-s2', name: 'Sockets', now: NOW }))
    api.run('add_part', {
      id: 'uno-1',
      partId: 'uno',
      name: 'Uno 1',
      transform: IDENTITY_TRANSFORM,
    })
    api.run('add_wire', {
      id: 'w1',
      from: { partInstanceId: 'uno-1', pinId: 'D13' },
      to: { partInstanceId: 'uno-1', pinId: 'D12' },
    })
    // Pushing an LED into D13 afterwards leaves a leg and a wire in one socket.
    api.run('add_part', {
      id: 'led-1',
      partId: 'led_5mm',
      name: 'LED 1',
      transform: { ...IDENTITY_TRANSFORM, position: [-0.006604, 0.0101, -0.02413] },
    })
    const messages = findOccupancyViolations(api.project).map((v) => v.message)
    expect(messages).toContain(
      'Uno 1 socket D13 has both a part leg and a wire — a header socket takes one.',
    )
  })
})

describe('capacitor legs occupy their breadboard holes', () => {
  it('refuses a wire end on the hole under a capacitor leg', () => {
    const api = createProjectApi(createEmptyProject({ id: 'occ-cap', name: 'Cap', now: NOW }))
    api.run('add_part', {
      id: 'bb',
      partId: 'breadboard_830',
      name: 'BB',
      transform: IDENTITY_TRANSFORM,
    })
    api.run('add_part', {
      id: 'c1',
      partId: 'cap_elec_10uf',
      name: 'C1',
      // Between columns 22 and 23, row c.
      transform: {
        ...IDENTITY_TRANSFORM,
        position: [-9.5 * 0.00254, BREADBOARD_HOLE_TOP_Y, 0.00889],
      },
    })
    expect(isPinOccupied(api.project, { partInstanceId: 'bb', pinId: 'c22' })).toBe(true)
    expect(() =>
      api.run('connect_pins', {
        from: { partInstanceId: 'bb', pinId: 'c22' },
        to: { partInstanceId: 'bb', pinId: 'bottom_neg_17' },
      }),
    ).toThrow(CommandError)
    // A free hole in the same strip still takes the jumper.
    api.run('connect_pins', {
      from: { partInstanceId: 'bb', pinId: 'b22' },
      to: { partInstanceId: 'bb', pinId: 'bottom_neg_17' },
    })
    expect(api.project.wires).toHaveLength(1)
  })
})
