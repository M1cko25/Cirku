import { describe, expect, it } from 'vitest'
import type { PartManifest } from '@cirku/parts/types'
import type { PartInstance, Wire } from '@cirku/project-format'
import ledJson from '../../../parts/src/basic/led_5mm/part.json'
import resistorJson from '../../../parts/src/basic/resistor/part.json'
import battery9vJson from '../../../parts/src/power/battery_9v/part.json'
import benchPsuJson from '../../../parts/src/power/bench_psu/part.json'
import buckJson from '../../../parts/src/power/buck_lm2596/part.json'
import mb102Json from '../../../parts/src/power/psu_mb102/part.json'
import reg7805Json from '../../../parts/src/power/regulator_7805/part.json'
import {
  evaluateRegulatorOutput,
  isRegulatorManifest,
  solveCircuit,
  type NetSolverInput,
} from './netSolver'

const CATALOG: ReadonlyMap<string, PartManifest> = new Map<string, PartManifest>(
  [ledJson, resistorJson, battery9vJson, benchPsuJson, buckJson, mb102Json, reg7805Json].map(
    (m) => [m.id, m as PartManifest],
  ),
)

function makePart(
  id: string,
  partId: string,
  properties: Record<string, unknown> = {},
): PartInstance {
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

/** LED + 220 Ω on the buck output: OUT+ -> R -> LED -> OUT-. */
const LED_ON_BUCK: Wire[] = [
  wire('l1', 'buck', 'OUT_P', 'r', '1'),
  wire('l2', 'r', '2', 'led', 'anode'),
  wire('l3', 'led', 'cathode', 'buck', 'OUT_N'),
]

function solve(parts: PartInstance[], wires: Wire[], extra: Partial<NetSolverInput> = {}) {
  return solveCircuit({ parts, wires, catalog: CATALOG, ...extra })
}

const ledParts = () => [makePart('r', 'resistor', { resistance: 220 }), makePart('led', 'led_5mm')]

describe('regulators follow their input (step 4.0b, ADR-032)', () => {
  it('detects buck and 7805 as regulators, not batteries, the MB102 or the bench supply', () => {
    expect(isRegulatorManifest(CATALOG.get('buck_lm2596'))).toBe(true)
    expect(isRegulatorManifest(CATALOG.get('regulator_7805'))).toBe(true)
    expect(isRegulatorManifest(CATALOG.get('battery_9v'))).toBe(false)
    expect(isRegulatorManifest(CATALOG.get('psu_mb102'))).toBe(false)
    expect(isRegulatorManifest(CATALOG.get('bench_psu'))).toBe(false)
  })

  it('evaluates regulating / dropout / off', () => {
    expect(evaluateRegulatorOutput(12, 5, 2)).toEqual({ mode: 'regulating', outputVoltage: 5 })
    expect(evaluateRegulatorOutput(7, 5, 2)).toEqual({ mode: 'regulating', outputVoltage: 5 })
    expect(evaluateRegulatorOutput(6, 5, 2)).toEqual({ mode: 'dropout', outputVoltage: 4 })
    expect(evaluateRegulatorOutput(2, 5, 2)).toEqual({ mode: 'off', outputVoltage: null })
    expect(evaluateRegulatorOutput(null, 5, 2)).toEqual({ mode: 'off', outputVoltage: null })
  })

  it('an unpowered buck leaves the LED on its output off', () => {
    const result = solve([makePart('buck', 'buck_lm2596'), ...ledParts()], LED_ON_BUCK)
    expect(result.leds.find((l) => l.partInstanceId === 'led')!.lit).toBe(false)
    expect(result.getPinNet('buck', 'OUT_P')!.level).toBe('floating')
    expect(result.regulators).toEqual([
      { partInstanceId: 'buck', mode: 'off', inputVoltage: null, outputVoltage: null },
    ])
  })

  it('bench supply 12 V -> buck -> 220 Ω + LED lights the LED at the 5 V output', () => {
    const parts = [
      makePart('psu', 'bench_psu', { v_set: 12, i_limit: 1 }),
      makePart('buck', 'buck_lm2596'),
      ...ledParts(),
    ]
    const wires = [
      wire('w1', 'psu', 'positive', 'buck', 'IN_P'),
      wire('w2', 'psu', 'negative', 'buck', 'IN_N'),
      ...LED_ON_BUCK,
    ]
    const result = solve(parts, wires)
    expect(result.leds.find((l) => l.partInstanceId === 'led')!.lit).toBe(true)
    expect(result.getPinNet('buck', 'OUT_P')!.voltage).toBe(5)
    expect(result.regulators[0]).toMatchObject({ mode: 'regulating', inputVoltage: 12 })
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([])

    // Output switch off -> buck input unpowered -> LED off.
    const off = solve(parts, wires, { benchSupplies: { psu: { outputOn: false } } })
    expect(off.leds.find((l) => l.partInstanceId === 'led')!.lit).toBe(false)
    expect(off.regulators[0]!.mode).toBe('off')
  })

  it('below IN − OUT ≥ dropout the buck output follows IN − dropout', () => {
    const parts = [
      makePart('psu', 'bench_psu', { v_set: 5.5, i_limit: 1 }),
      makePart('buck', 'buck_lm2596'),
      ...ledParts(),
    ]
    const wires = [
      wire('w1', 'psu', 'positive', 'buck', 'IN_P'),
      wire('w2', 'psu', 'negative', 'buck', 'IN_N'),
      ...LED_ON_BUCK,
    ]
    const result = solve(parts, wires)
    // dropout_v 1.5 (buck manifest): 5.5 − 1.5 = 4.0 V
    expect(result.regulators[0]!.mode).toBe('dropout')
    expect(result.getPinNet('buck', 'OUT_P')!.voltage).toBeCloseTo(4.0, 6)
    expect(result.leds.find((l) => l.partInstanceId === 'led')!.lit).toBe(true)
  })

  it('a chain 9 V battery -> 7805 -> buck settles stage by stage; 7805 dropout is 2 V', () => {
    const parts = [
      makePart('bat', 'battery_9v'),
      makePart('reg', 'regulator_7805'),
      makePart('buck', 'buck_lm2596'),
      ...ledParts(),
    ]
    const wires = [
      wire('w1', 'bat', 'positive', 'reg', 'IN'),
      wire('w2', 'bat', 'negative', 'reg', 'GND'),
      wire('w3', 'reg', 'OUT', 'buck', 'IN_P'),
      wire('w4', 'reg', 'GND', 'buck', 'IN_N'),
      ...LED_ON_BUCK,
    ]
    const result = solve(parts, wires)
    const reg = result.regulators.find((r) => r.partInstanceId === 'reg')!
    const buck = result.regulators.find((r) => r.partInstanceId === 'buck')!
    expect(reg).toMatchObject({ mode: 'regulating', inputVoltage: 9, outputVoltage: 5 })
    // 5 V in, 1.5 V dropout -> 3.5 V out (dropout)
    expect(buck.mode).toBe('dropout')
    expect(buck.outputVoltage).toBeCloseTo(3.5, 6)
    expect(result.leds.find((l) => l.partInstanceId === 'led')!.lit).toBe(true)

    // Placed-part property overrides the manifest dropout.
    const lowDrop = solve(
      parts.map((p) => (p.id === 'buck' ? makePart('buck', 'buck_lm2596', { dropout_v: 0 }) : p)),
      wires,
    )
    expect(lowDrop.regulators.find((r) => r.partInstanceId === 'buck')!.mode).toBe('regulating')
  })

  it('a regulator fed from its own output stays off (no self-start)', () => {
    const result = solve(
      [makePart('reg', 'regulator_7805')],
      [wire('w1', 'reg', 'OUT', 'reg', 'IN')],
    )
    expect(result.regulators[0]!.mode).toBe('off')
  })

  it('is deterministic', () => {
    const parts = [
      makePart('psu', 'bench_psu', { v_set: 12 }),
      makePart('buck', 'buck_lm2596'),
      ...ledParts(),
    ]
    const wires = [
      wire('w1', 'psu', 'positive', 'buck', 'IN_P'),
      wire('w2', 'psu', 'negative', 'buck', 'IN_N'),
      ...LED_ON_BUCK,
    ]
    const a = solve(parts, wires)
    const b = solve(parts, wires)
    expect(a.leds).toEqual(b.leds)
    expect(a.regulators).toEqual(b.regulators)
    expect(a.nets).toEqual(b.nets)
  })
})
