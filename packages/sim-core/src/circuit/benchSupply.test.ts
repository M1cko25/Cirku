import { describe, expect, it } from 'vitest'
import type { PartManifest } from '@cirku/parts/types'
import type { PartInstance, Wire } from '@cirku/project-format'
import unoJson from '../../../parts/src/boards/uno/part.json'
import led5mmJson from '../../../parts/src/basic/led_5mm/part.json'
import resistorJson from '../../../parts/src/basic/resistor/part.json'
import benchPsuJson from '../../../parts/src/power/bench_psu/part.json'
import { isBenchSupplyManifest, resolveBenchSupplySettings, solveCircuit } from './netSolver'

const CATALOG: ReadonlyMap<string, PartManifest> = new Map<string, PartManifest>(
  [unoJson, led5mmJson, resistorJson, benchPsuJson].map((m) => [m.id, m as PartManifest]),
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

/** PSU + -> resistor -> LED anode, LED cathode -> PSU -. */
function ledCircuit(psuProps: Record<string, unknown> = {}, resistance = 220) {
  return {
    parts: [
      makePart('psu', 'bench_psu', psuProps),
      makePart('r1', 'resistor', { resistance }),
      makePart('led', 'led_5mm'),
    ],
    wires: [
      wire('w1', 'psu', 'positive', 'r1', '1'),
      wire('w2', 'r1', '2', 'led', 'anode'),
      wire('w3', 'led', 'cathode', 'psu', 'negative'),
    ],
    catalog: CATALOG,
  }
}

describe('bench power supply (CV / CC)', () => {
  it('is recognised from its manifest and resolves defaults, overrides and live settings', () => {
    const manifest = CATALOG.get('bench_psu')
    expect(isBenchSupplyManifest(manifest)).toBe(true)
    expect(isBenchSupplyManifest(CATALOG.get('resistor'))).toBe(false)

    const part = makePart('psu', 'bench_psu', { v_set: 12 })
    expect(resolveBenchSupplySettings(part, manifest)).toEqual({
      vSet: 12,
      iLimit: 1,
      outputOn: true,
    })
    expect(resolveBenchSupplySettings(part, manifest, { iLimit: 9, outputOn: false })).toEqual({
      vSet: 12,
      iLimit: 5,
      outputOn: false,
    })
    expect(resolveBenchSupplySettings(part, manifest, { vSet: -3 }).vSet).toBe(0)
  })

  it('open circuit: holds the set voltage at 0 A in CV', () => {
    const result = solveCircuit({
      parts: [makePart('psu', 'bench_psu')],
      wires: [],
      catalog: CATALOG,
    })
    expect(result.supplies).toEqual([
      {
        partInstanceId: 'psu',
        settings: { vSet: 5, iLimit: 1, outputOn: true },
        mode: 'cv',
        voltage: 5,
        current: 0,
      },
    ])
  })

  it('resistive load in CV: 5 V across 100 ohm draws 50 mA at the set voltage', () => {
    const result = solveCircuit({
      parts: [makePart('psu', 'bench_psu'), makePart('r1', 'resistor', { resistance: 100 })],
      wires: [wire('w1', 'psu', 'positive', 'r1', '1'), wire('w2', 'r1', '2', 'psu', 'negative')],
      catalog: CATALOG,
    })
    const psu = result.supplies[0]!
    expect(psu.mode).toBe('cv')
    expect(psu.voltage).toBe(5)
    expect(psu.current).toBeCloseTo(0.05, 6)
    expect(result.getPinNet('psu', 'positive')?.voltage).toBe(5)
  })

  it('resistors in series and parallel are solved as a network', () => {
    // 100 ohm in series with (200 || 200) = 200 ohm total -> 25 mA at 5 V
    const result = solveCircuit({
      parts: [
        makePart('psu', 'bench_psu'),
        makePart('r1', 'resistor', { resistance: 100 }),
        makePart('r2', 'resistor', { resistance: 200 }),
        makePart('r3', 'resistor', { resistance: 200 }),
      ],
      wires: [
        wire('w1', 'psu', 'positive', 'r1', '1'),
        wire('w2', 'r1', '2', 'r2', '1'),
        wire('w3', 'r1', '2', 'r3', '1'),
        wire('w4', 'r2', '2', 'psu', 'negative'),
        wire('w5', 'r3', '2', 'psu', 'negative'),
      ],
      catalog: CATALOG,
    })
    expect(result.supplies[0]!.current).toBeCloseTo(0.025, 6)
  })

  it('LED + 220 ohm at 5 V: about 13.6 mA in CV, LED lit', () => {
    const result = solveCircuit(ledCircuit())
    const psu = result.supplies[0]!
    expect(psu.mode).toBe('cv')
    expect(psu.voltage).toBe(5)
    expect(psu.current * 1000).toBeCloseTo(13.64, 1)
    const led = result.leds.find((l) => l.partInstanceId === 'led')!
    expect(led.lit).toBe(true)
    expect(led.currentMa).toBeCloseTo(13.64, 1)
  })

  it('load forcing CC: a 5 mA limit holds 5 mA, the voltage drops and the LED dims', () => {
    const result = solveCircuit(ledCircuit({ i_limit: 0.005 }))
    const psu = result.supplies[0]!
    expect(psu.mode).toBe('cc')
    expect(psu.current).toBe(0.005)
    // 2 V forward + 5 mA * 220 ohm = 3.1 V
    expect(psu.voltage).toBeCloseTo(3.1, 4)
    const led = result.leds.find((l) => l.partInstanceId === 'led')!
    expect(led.currentMa).toBeCloseTo(5, 3)
    expect(led.brightness).toBeCloseTo(0.25, 3)
    expect(result.getPinNet('psu', 'positive')?.voltage).toBeCloseTo(3.1, 4)
  })

  it('live settings override the part properties (knob turned while running)', () => {
    const result = solveCircuit({
      ...ledCircuit(),
      benchSupplies: { psu: { iLimit: 0.005 } },
    })
    expect(result.supplies[0]!.mode).toBe('cc')
  })

  it('short circuit: the limit flows at 0 V and there is no short error', () => {
    const result = solveCircuit({
      parts: [makePart('psu', 'bench_psu', { i_limit: 2 })],
      wires: [wire('w1', 'psu', 'positive', 'psu', 'negative')],
      catalog: CATALOG,
    })
    const psu = result.supplies[0]!
    expect(psu.mode).toBe('cc')
    expect(psu.current).toBe(2)
    expect(psu.voltage).toBe(0)
    expect(result.diagnostics.filter((d) => d.code === 'short_vcc_gnd')).toEqual([])
    const net = result.getPinNet('psu', 'positive')
    expect(net?.level).toBe('low')
    expect(net?.voltage).toBe(0)
  })

  it('output off: terminals are disconnected, the LED is dark', () => {
    const result = solveCircuit(ledCircuit({ output_on: false }))
    const psu = result.supplies[0]!
    expect(psu.mode).toBe('off')
    expect(psu.voltage).toBe(0)
    expect(psu.current).toBe(0)
    expect(result.getPinNet('psu', 'positive')?.level).toBe('floating')
    expect(result.getPinNet('psu', 'negative')?.level).toBe('floating')
    expect(result.leds.find((l) => l.partInstanceId === 'led')!.lit).toBe(false)
  })

  it('earth stays at 0 V when the output is off', () => {
    const result = solveCircuit({
      parts: [makePart('psu', 'bench_psu', { output_on: false })],
      wires: [wire('w1', 'psu', 'earth', 'psu', 'negative')],
      catalog: CATALOG,
    })
    expect(result.getPinNet('psu', 'earth')?.level).toBe('low')
  })

  it('an LED with no resistor on a CC supply still reports the missing resistor', () => {
    const result = solveCircuit({
      parts: [makePart('psu', 'bench_psu'), makePart('led', 'led_5mm')],
      wires: [
        wire('w1', 'psu', 'positive', 'led', 'anode'),
        wire('w2', 'led', 'cathode', 'psu', 'negative'),
      ],
      catalog: CATALOG,
    })
    expect(result.supplies[0]!.mode).toBe('cc')
    expect(result.supplies[0]!.voltage).toBeCloseTo(2, 4)
    expect(result.diagnostics.some((d) => d.code === 'led_no_resistor')).toBe(true)
  })

  it('12 V into an Uno 5V pin is still a voltage conflict; 12 V into a GPIO is an over-voltage', () => {
    const into5v = solveCircuit({
      parts: [makePart('psu', 'bench_psu', { v_set: 12 }), makePart('uno', 'uno')],
      wires: [wire('w1', 'psu', 'positive', 'uno', '5V')],
      catalog: CATALOG,
    })
    expect(into5v.diagnostics.some((d) => d.code === 'voltage_conflict')).toBe(true)

    const intoGpio = solveCircuit({
      parts: [makePart('psu', 'bench_psu', { v_set: 12 }), makePart('uno', 'uno')],
      wires: [wire('w1', 'psu', 'positive', 'uno', 'D2')],
      catalog: CATALOG,
    })
    const over = intoGpio.diagnostics.find((d) => d.code === 'overvoltage_pin')
    expect(over?.message).toContain('12 V wired into a 5 V pin')
  })

  it('is deterministic', () => {
    const a = solveCircuit(ledCircuit({ i_limit: 0.004 }))
    const b = solveCircuit(ledCircuit({ i_limit: 0.004 }))
    expect(a.supplies).toEqual(b.supplies)
  })
})
