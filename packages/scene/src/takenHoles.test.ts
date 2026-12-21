import { describe, expect, it } from 'vitest'
import {
  BREADBOARD_HOLE_TOP_Y,
  collectTakenHoles,
  explainBreadboardSnap,
  findTakenHoleContacts,
  snapPartToBreadboards,
  takenHoleKey,
  type PlacedBreadboardRef,
} from './breadboardSnap'

describe('one thing per breadboard hole', () => {
  const bb: PlacedBreadboardRef = {
    id: 'bb-1',
    partId: 'breadboard_400',
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
  }
  const ledAt = [0.0002, BREADBOARD_HOLE_TOP_Y, 0.0039] as [number, number, number]

  it('collects wire ends in holes and legs of other parts, but not the moving part', () => {
    const led = snapPartToBreadboards({
      partId: 'led_5mm',
      worldPosition: ledAt,
      yawRad: 0,
      breadboards: [bb],
    })!
    const parts = [
      bb,
      {
        id: 'led-1',
        partId: 'led_5mm',
        position: led.snappedPosition,
        rotation: [0, 0, 0, 1] as [number, number, number, number],
      },
    ]
    const wires = [
      { from: { partInstanceId: 'bb-1', pinId: 'a3' }, to: { partInstanceId: 'uno', pinId: 'D2' } },
    ]
    const taken = collectTakenHoles({ parts, wires })
    expect(taken.has(takenHoleKey('bb-1', 'a3'))).toBe(true)
    expect(taken.has(takenHoleKey('bb-1', 'e16'))).toBe(true)
    expect(taken.has(takenHoleKey('uno', 'D2'))).toBe(false)

    const withoutLed = collectTakenHoles({ parts, wires, excludePartIds: new Set(['led-1']) })
    expect(withoutLed.has(takenHoleKey('bb-1', 'e16'))).toBe(false)
  })

  it('snaps to the next free spot instead of a hole that has a wire', () => {
    const blockedHoles = new Set([takenHoleKey('bb-1', 'e16')])
    const match = snapPartToBreadboards({
      partId: 'led_5mm',
      worldPosition: ledAt,
      yawRad: 0,
      breadboards: [bb],
      blockedHoles,
    })
    expect(match).not.toBeNull()
    expect(match!.contacts.map((c) => c.holeId)).not.toContain('e16')
  })

  it('explains which hole is taken when no free spot is near', () => {
    const explained = explainBreadboardSnap({
      partId: 'led_5mm',
      worldPosition: ledAt,
      yawRad: 0,
      breadboards: [bb],
      magnetRadiusM: 0.0005,
      blockedHoles: new Set([takenHoleKey('bb-1', 'e16')]),
    })
    expect(explained?.state).toBe('warn')
    expect(explained?.match).toBeNull()
    expect(explained?.reason).toContain('e16')
  })

  it('finds legs dropped into a taken hole', () => {
    const led = snapPartToBreadboards({
      partId: 'led_5mm',
      worldPosition: ledAt,
      yawRad: 0,
      breadboards: [bb],
    })!
    const part = {
      id: 'led-1',
      partId: 'led_5mm',
      position: led.snappedPosition,
      rotation: [0, 0, 0, 1] as [number, number, number, number],
    }
    const hits = findTakenHoleContacts({
      part,
      breadboards: [bb],
      taken: new Set([takenHoleKey('bb-1', 'e15')]),
    })
    expect(hits.map((c) => c.to.pinId)).toEqual(['e15'])
    expect(findTakenHoleContacts({ part, breadboards: [bb], taken: new Set(['bb-1:a1']) })).toEqual(
      [],
    )
  })
})
