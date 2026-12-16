import { describe, expect, it } from 'vitest'
import type { PartInstance, Wire } from '@cirku/project-format'
import {
  buildBenchSupplyViewState,
  clampBenchCurrent,
  clampBenchVoltage,
  parseBenchQuantity,
  turnBenchSupplyKnob,
} from '@/services/benchSupply'
import { evaluateCircuitErc } from '@/services/ercService'

const SETTINGS = { vSet: 5, iLimit: 1, outputOn: true }

function part(id: string, partId: string, properties: Record<string, unknown> = {}): PartInstance {
  return {
    id,
    partId,
    name: id,
    transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
    properties,
    pinLabels: {},
  }
}

function wire(id: string, a: string, ap: string, b: string, bp: string): Wire {
  return {
    id,
    from: { partInstanceId: a, pinId: ap },
    to: { partInstanceId: b, pinId: bp },
    color: '#ef4444',
    bends: [],
  }
}

describe('benchSupply service', () => {
  it('clamps and rounds to the panel ranges and steps', () => {
    expect(clampBenchVoltage(31)).toBe(30)
    expect(clampBenchVoltage(-1)).toBe(0)
    expect(clampBenchVoltage(3.3333)).toBe(3.33)
    expect(clampBenchCurrent(0.12345)).toBe(0.123)
    expect(clampBenchCurrent(9)).toBe(5)
  })

  it('turns knobs in coarse steps, fine with Shift', () => {
    expect(turnBenchSupplyKnob(SETTINGS, 'voltage', 1, false)).toEqual({ vSet: 5.1 })
    expect(turnBenchSupplyKnob(SETTINGS, 'voltage', -1, true)).toEqual({ vSet: 4.99 })
    expect(turnBenchSupplyKnob(SETTINGS, 'current', 1, false)).toEqual({ iLimit: 1.01 })
    expect(turnBenchSupplyKnob(SETTINGS, 'current', -1, true)).toEqual({ iLimit: 0.999 })
    expect(turnBenchSupplyKnob({ ...SETTINGS, iLimit: 0 }, 'current', -3, false)).toEqual({
      iLimit: 0,
    })
  })

  it('parses typed values with optional units', () => {
    expect(parseBenchQuantity('12', 'V')).toBe(12)
    expect(parseBenchQuantity('3.3 V', 'V')).toBe(3.3)
    expect(parseBenchQuantity('0,5 A', 'A')).toBe(0.5)
    expect(parseBenchQuantity('500 mA', 'A')).toBe(0.5)
    expect(parseBenchQuantity('5 A', 'V')).toBeNull()
    expect(parseBenchQuantity('abc', 'V')).toBeNull()
  })

  it('shows set values when stopped and live values with the mode when running', () => {
    expect(buildBenchSupplyViewState(SETTINGS, undefined)).toEqual({
      voltageText: '05.00',
      currentText: '1.000',
      mode: null,
      outputOn: true,
      voltageKnob: 5 / 30,
      currentKnob: 1 / 5,
    })
    const live = buildBenchSupplyViewState(
      { ...SETTINGS, iLimit: 0.005 },
      { partInstanceId: 'psu', settings: SETTINGS, mode: 'cc', voltage: 3.1, current: 0.005 },
    )
    expect(live.voltageText).toBe('03.10')
    expect(live.currentText).toBe('0.005')
    expect(live.mode).toBe('cc')
  })

  it('ERC uses the set voltage: 12 V into an Uno GPIO blocks Run, 5 V does not', () => {
    const wires = [wire('w1', 'psu', 'positive', 'uno', 'D2')]
    const at12 = evaluateCircuitErc(
      [part('psu', 'bench_psu', { v_set: 12 }), part('uno', 'uno')],
      wires,
    )
    expect(at12.blockingErrors.some((p) => p.message.includes('12 V wired into a 5 V pin'))).toBe(
      true,
    )
    const at5 = evaluateCircuitErc([part('psu', 'bench_psu'), part('uno', 'uno')], wires)
    expect(at5.blockingErrors).toEqual([])
  })

  it('ERC: 12 V into the Uno 5V pin is a blocking power conflict', () => {
    const erc = evaluateCircuitErc(
      [part('psu', 'bench_psu', { v_set: 12 }), part('uno', 'uno')],
      [wire('w1', 'psu', 'positive', 'uno', '5V')],
    )
    expect(erc.blockingErrors.length).toBeGreaterThan(0)
  })

  it('ERC: live settings while running are checked too', () => {
    const erc = evaluateCircuitErc(
      [part('psu', 'bench_psu'), part('uno', 'uno')],
      [wire('w1', 'psu', 'positive', 'uno', 'D2')],
      { benchSupplies: { psu: { vSet: 9 } } },
    )
    expect(erc.blockingErrors.some((p) => p.message.includes('9 V wired into'))).toBe(true)
  })
})
