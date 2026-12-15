import { describe, expect, it } from 'vitest'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import { BREADBOARD_HOLE_TOP_Y, snapPartToBreadboards } from '@cirku/scene'
import {
  buildProjectNetsSummary,
  formatPinHoverTooltip,
  pickAutoWireColor,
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

  it('picks red for 5V/3V3, black for GND, and cycles yellow/blue/green/orange for signals', () => {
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

    const signalColors = [0, 1, 2, 3, 4].map((n) =>
      pickAutoWireColor({
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'bb-1', pinId: 'a10' },
        parts,
        existingSignalWireCount: n,
      }),
    )
    expect(signalColors).toEqual(['#eab308', '#2563eb', '#16a34a', '#f97316', '#eab308'])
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
})
