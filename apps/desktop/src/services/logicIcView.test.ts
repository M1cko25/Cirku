import { describe, expect, it } from 'vitest'
import type { LogicVisualState } from '@cirku/parts'
import ic08 from '../../../../packages/parts/src/ics/ic_74hc08/part.json'
import ic595 from '../../../../packages/parts/src/ics/ic_74hc595/part.json'
import {
  buildBitBoxes,
  buildGateRows,
  buildLogicPinout,
  describeLogicPin,
  describeLogicPinById,
  dotState,
  powerNote,
} from './logicIcView'

const visual = (pins: LogicVisualState['pins'], powered = true): LogicVisualState => ({
  kind: 'logic',
  powered,
  vcc: 5,
  pins,
})

describe('logic IC pinout drawing', () => {
  it('puts pins 1-7 on the bottom row left to right and 8-14 on top right to left', () => {
    const p = buildLogicPinout(ic08)
    expect(p.perRow).toBe(7)
    const by = (id: string) => p.pins.find((x) => x.pinId === id)!
    expect(by('1A')).toMatchObject({ number: 1, side: 'bottom' })
    expect(by('GND')).toMatchObject({ number: 7, side: 'bottom' })
    expect(by('3Y')).toMatchObject({ number: 8, side: 'top' })
    expect(by('VCC')).toMatchObject({ number: 14, side: 'top' })
    // VCC is above pin 1, 3Y above pin 7 (the other end)
    expect(by('VCC').x).toBe(by('1A').x)
    expect(by('3Y').x).toBe(by('GND').x)
    expect(by('1Y').role).toBe('output')
    expect(by('1A').role).toBe('input')
    expect(by('VCC').role).toBe('vcc')
  })

  it('draws 16 pins for the 74HC595', () => {
    const p = buildLogicPinout(ic595)
    expect(p.pins).toHaveLength(16)
    expect(p.perRow).toBe(8)
    expect(p.pins.find((x) => x.pinId === 'QA')).toMatchObject({ number: 15, side: 'top' })
    expect(p.pins.find((x) => x.pinId === 'QHS')!.role).toBe('output')
  })
})

describe('level dots and hover text', () => {
  it('maps readings to dot states', () => {
    expect(dotState(undefined)).toBe('idle')
    expect(dotState({ level: 'high', volts: 5 })).toBe('high')
    expect(dotState({ level: 'low', volts: 0 })).toBe('low')
    expect(dotState({ level: 'floating', volts: null })).toBe('floating')
    expect(dotState({ level: 'high', volts: 5, problem: true })).toBe('problem')
  })

  it('describes a pin with its voltage', () => {
    expect(describeLogicPin('1Y', { level: 'high', volts: 4.98 }, 'output')).toBe(
      '1Y: 4.98 V, HIGH',
    )
    expect(describeLogicPin('1A', { level: 'low', volts: 0 }, 'input')).toBe('1A: 0.00 V, LOW')
    expect(describeLogicPin('1B', { level: 'floating', volts: null }, 'input')).toBe('1B: floating')
    expect(describeLogicPin('Q1', { level: 'floating', volts: null }, 'output')).toBe(
      'Q1: off (high-impedance)',
    )
    expect(describeLogicPin('1Y', { level: 'high', volts: 5, problem: true }, 'output')).toContain(
      'shorted',
    )
  })

  it('gives the 3D view the same text by pin id, and nothing for other parts', () => {
    const v = visual({ '1Y': { level: 'high', volts: 4.98 } })
    expect(describeLogicPinById(ic08, '1Y', v)).toBe('1Y: 4.98 V, HIGH')
    expect(describeLogicPinById({ id: 'led_5mm', pins: [] }, 'anode', v)).toBeNull()
  })
})

describe('gate table and power note', () => {
  it('writes one row per gate from the live levels', () => {
    const v = visual({
      '1A': { level: 'high', volts: 5 },
      '1B': { level: 'low', volts: 0 },
      '1Y': { level: 'low', volts: 0 },
      '2A': { level: 'floating', volts: null },
      '2B': { level: 'high', volts: 5 },
      '2Y': { level: 'floating', volts: null },
    })
    const rows = buildGateRows('ic_74hc08', v)
    expect(rows).toHaveLength(4)
    expect(rows[0]!.text).toBe('Gate 1: A=1 B=0 → Y=0')
    expect(rows[1]!.text).toBe('Gate 2: A=? B=1 → Y=–')
    expect(buildGateRows('ic_74hc04', undefined)).toHaveLength(6)
    expect(buildGateRows('ic_74hc595', v)).toEqual([])
  })

  it('shows the No power note only for an unpowered chip', () => {
    expect(powerNote(ic08, visual({}, false))).toBe(
      'No power: connect pin 14 to VCC and pin 7 to GND',
    )
    expect(powerNote(ic08, visual({}, true))).toBeNull()
    expect(powerNote(ic08, undefined)).toBeNull()
    expect(powerNote(ic595, visual({}, false))).toBe(
      'No power: connect pin 16 to VCC and pin 8 to GND',
    )
  })

  it('splits a register byte into QA..QH boxes (bit 0 = QA)', () => {
    const boxes = buildBitBoxes(0b10110010)
    expect(boxes.map((b) => (b.on ? 1 : 0))).toEqual([0, 1, 0, 0, 1, 1, 0, 1])
    expect(boxes[0]!.label).toBe('QA')
    expect(buildBitBoxes(undefined).every((b) => !b.on)).toBe(true)
  })
})
