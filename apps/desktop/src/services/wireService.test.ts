import { describe, expect, it } from 'vitest'
import {
  IDENTITY_TRANSFORM,
  createEmptyProject,
  type PartInstance,
  type Wire,
} from '@cirku/project-format'
import { BREADBOARD_HOLE_TOP_Y, snapPartToBreadboards } from '@cirku/scene'
import {
  buildOccupancyProblems,
  buildProjectNetsSummary,
  formatPinHoverTooltip,
  getWirePinInteractionState,
  pickAutoWireColor,
  SIGNAL_CYCLE_HEX,
  solveProjectNets,
  WIRE_OCCUPIED_TOOLTIP,
} from './wireService'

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

describe('wireService', () => {
  const uno = makePart('uno-1', 'uno', 'Uno 1', [-0.1, 0, 0])
  const bb = makePart('bb-1', 'breadboard_400', 'Breadboard 1', [0, 0, 0])

  it('picks red for 5V/3V3, black for GND, and cycles the eight common jumper colours for signals', () => {
    const parts = [uno, bb]
    expect(
      pickAutoWireColor({
        from: { partInstanceId: 'uno-1', pinId: '5V' },
        to: { partInstanceId: 'bb-1', pinId: 'top_pos_1' },
        parts,
        existingSignalWireCount: 0,
      }),
    ).toBe('#e5484d')

    expect(
      pickAutoWireColor({
        from: { partInstanceId: 'uno-1', pinId: 'GND_1' },
        to: { partInstanceId: 'bb-1', pinId: 'bottom_neg_1' },
        parts,
        existingSignalWireCount: 0,
      }),
    ).toBe('#18181b')

    const signalColors = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
      pickAutoWireColor({
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'bb-1', pinId: 'a10' },
        parts,
        existingSignalWireCount: n,
      }),
    )
    expect(signalColors).toEqual([...SIGNAL_CYCLE_HEX, SIGNAL_CYCLE_HEX[0]])
  })

  it('formats dark hover tooltips for MCU pins and breadboard holes', () => {
    expect(formatPinHoverTooltip(uno, 'D7')).toEqual({
      title: 'Uno 1 D7',
      detail: 'Digital I/O · 5 V',
    })
    expect(formatPinHoverTooltip(bb, 'e14')).toEqual({
      title: 'Breadboard 1 E14',
      detail: 'Breadboard strip a–e14',
    })
  })

  it('builds Nets summary including breadboard-snapped components and marks 1-pin nets open', () => {
    const ledSnap = snapPartToBreadboards({
      partId: 'led_5mm',
      worldPosition: [0.0002, BREADBOARD_HOLE_TOP_Y, 0.0039],
      yawRad: 0,
      breadboards: [
        {
          id: bb.id,
          partId: bb.partId,
          position: bb.transform.position,
          rotation: bb.transform.rotation,
        },
      ],
    })!
    const led = makePart('led-1', 'led_5mm', 'LED 1', ledSnap.snappedPosition)
    const anodeHole = ledSnap.contacts.find((c) => c.pinId === 'anode')!.holeId

    const wires: Wire[] = [
      {
        id: 'w1',
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'bb-1', pinId: `a${anodeHole.slice(1)}` },
        color: '#eab308',
        bends: [],
      },
      {
        id: 'w2',
        from: { partInstanceId: 'uno-1', pinId: 'D7' },
        to: { partInstanceId: 'bb-1', pinId: 'j25' },
        color: '#16a34a',
        bends: [],
        netName: 'D7_DATA',
      },
    ]

    const nets = buildProjectNetsSummary({ parts: [uno, bb, led], wires })
    const d13Net = nets.find((n) => n.name === 'D13')
    expect(d13Net).toBeDefined()
    expect(d13Net!.pinCount).toBe(2) // Uno D13 + LED anode via breadboard strip
    expect(d13Net!.isOpen).toBe(false)

    const openNet = nets.find((n) => n.name === 'D7_DATA')
    expect(openNet).toBeDefined()
    expect(openNet!.pinCount).toBe(1) // Only Uno D7 (j25 strip is empty)
    expect(openNet!.isOpen).toBe(true)
  })

  it('refuses occupied pins, occupied breadboard holes, and part-leg holes with red highlight and exact tooltip', () => {
    const ledSnap = snapPartToBreadboards({
      partId: 'led_5mm',
      worldPosition: [0.0002, BREADBOARD_HOLE_TOP_Y, 0.0039],
      yawRad: 0,
      breadboards: [
        {
          id: bb.id,
          partId: bb.partId,
          position: bb.transform.position,
          rotation: bb.transform.rotation,
        },
      ],
    })!
    const led = makePart('led-1', 'led_5mm', 'LED 1', ledSnap.snappedPosition)
    const anodeHole = ledSnap.contacts.find((c) => c.pinId === 'anode')!.holeId
    const freeRowHole = `a${anodeHole.slice(1)}`

    const wires: Wire[] = [
      {
        id: 'w1',
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'bb-1', pinId: 'a5' },
        color: '#eab308',
        bends: [],
      },
    ]
    const project = { parts: [uno, bb, led], wires }

    // Wire-occupied MCU pin
    const d13State = getWirePinInteractionState(project, {
      partInstanceId: 'uno-1',
      pinId: 'D13',
    })
    expect(d13State.occupied).toBe(true)
    expect(d13State.highlight).toBe('occupied')
    expect(d13State.tooltip.detail).toBe(WIRE_OCCUPIED_TOOLTIP)
    expect(d13State.tooltip.detail).toBe('Already connected — use another hole in this row')

    // Wire-occupied breadboard hole
    const a5State = getWirePinInteractionState(project, {
      partInstanceId: 'bb-1',
      pinId: 'a5',
    })
    expect(a5State.occupied).toBe(true)
    expect(a5State.highlight).toBe('occupied')
    expect(a5State.tooltip.detail).toBe('Already connected — use another hole in this row')

    // Part-leg-occupied breadboard hole
    const legHoleState = getWirePinInteractionState(project, {
      partInstanceId: 'bb-1',
      pinId: anodeHole,
    })
    expect(legHoleState.occupied).toBe(true)
    expect(legHoleState.highlight).toBe('occupied')
    expect(legHoleState.tooltip.detail).toBe('Already connected — use another hole in this row')

    // Free hole in the same breadboard row
    const freeState = getWirePinInteractionState(project, {
      partInstanceId: 'bb-1',
      pinId: freeRowHole,
    })
    expect(freeState.occupied).toBe(false)
    expect(freeState.highlight).toBe('normal')
  })

  it('builds Problems warnings for legacy projects with doubled wires or leg+wire collisions', () => {
    const project = {
      parts: [uno, bb],
      wires: [
        {
          id: 'w1',
          from: { partInstanceId: 'uno-1', pinId: 'D13' },
          to: { partInstanceId: 'bb-1', pinId: 'a5' },
          color: '#eab308',
          bends: [],
        },
        {
          id: 'w2',
          from: { partInstanceId: 'uno-1', pinId: 'D12' },
          to: { partInstanceId: 'bb-1', pinId: 'a5' },
          color: '#2563eb',
          bends: [],
        },
      ] as Wire[],
    }
    const problems = buildOccupancyProblems(project)
    expect(problems).toHaveLength(1)
    expect(problems[0]!.severity).toBe('warning')
    expect(problems[0]!.partInstanceId).toBe('bb-1')
    expect(problems[0]!.wireId).toBe('w1')
    expect(problems[0]!.message).toContain('a5')
  })
})

describe('solveProjectNets cache (7.12)', () => {
  it('solves once per edit and again when parts or wires are replaced', () => {
    const project = createEmptyProject({ id: 'p', name: 'p', now: '2026-12-19T00:00:00.000Z' })
    const a = solveProjectNets(project)
    expect(solveProjectNets(project)).toBe(a)
    expect(solveProjectNets({ parts: project.parts, wires: project.wires })).toBe(a)
    expect(solveProjectNets({ parts: [...project.parts], wires: project.wires })).not.toBe(a)
  })
})
