import { describe, expect, it } from 'vitest'
import type { PartManifest } from '@cirku/parts/types'
import type { PartInstance, Wire } from '@cirku/project-format'
import unoJson from '../../../parts/src/boards/uno/part.json'
import ic00 from '../../../parts/src/ics/ic_74hc00/part.json'
import ic02 from '../../../parts/src/ics/ic_74hc02/part.json'
import ic04 from '../../../parts/src/ics/ic_74hc04/part.json'
import ic08 from '../../../parts/src/ics/ic_74hc08/part.json'
import ic14 from '../../../parts/src/ics/ic_74hc14/part.json'
import ic32 from '../../../parts/src/ics/ic_74hc32/part.json'
import ic86 from '../../../parts/src/ics/ic_74hc86/part.json'
import ic595 from '../../../parts/src/ics/ic_74hc595/part.json'
import { LogicIcEngine, logicIcSpec } from './logicIc'
import { solveCircuit, type NetSolverResult, type PinDriveInput } from './netSolver'

const CATALOG: ReadonlyMap<string, PartManifest> = new Map<string, PartManifest>(
  [unoJson, ic00, ic02, ic04, ic08, ic14, ic32, ic86, ic595].map((m) => [m.id, m as PartManifest]),
)

function part(id: string, partId: string, name = id): PartInstance {
  return {
    id,
    partId,
    name,
    transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
    properties: {},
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

const GATE_FN: Record<string, (a: boolean, b: boolean) => boolean> = {
  ic_74hc00: (a, b) => !(a && b),
  ic_74hc02: (a, b) => !(a || b),
  ic_74hc04: (a) => !a,
  ic_74hc08: (a, b) => a && b,
  ic_74hc14: (a) => !a,
  ic_74hc32: (a, b) => a || b,
  ic_74hc86: (a, b) => a !== b,
}

/** Uno 5V / GND power the chip `u1`; Uno D2.. drive the pins listed in `inputs`. */
function powered(
  partId: string,
  inputs: readonly string[],
): { parts: PartInstance[]; wires: Wire[]; unoPins: string[] } {
  const unoPins = inputs.map((_, i) => `D${2 + i}`)
  return {
    parts: [part('uno', 'uno'), part('u1', partId, 'U1')],
    wires: [
      wire('p', 'uno', '5V', 'u1', 'VCC'),
      wire('g', 'uno', 'GND_1', 'u1', 'GND'),
      ...inputs.map((pin, i) => wire(`i${i}`, 'uno', unoPins[i]!, 'u1', pin)),
    ],
    unoPins,
  }
}

function uno(pin: string, high: boolean, voltage?: number): PinDriveInput {
  return {
    partInstanceId: 'uno',
    pinId: pin,
    mode: high ? 'output_high' : 'output_low',
    ...(voltage === undefined ? {} : { voltage }),
  }
}

/** Solve through the engine at simulated time `tNs` with the given Uno pin drives. */
function settleAt(
  engine: LogicIcEngine,
  circuit: { parts: PartInstance[]; wires: Wire[] },
  drivers: PinDriveInput[],
  tNs: bigint,
): NetSolverResult {
  return engine.settle(tNs, (extra) =>
    solveCircuit({
      parts: circuit.parts,
      wires: circuit.wires,
      catalog: CATALOG,
      pinDrivers: [...drivers, ...extra],
    }),
  )
}

function level(result: NetSolverResult, pin: string): boolean | null {
  return result.getPinNet('u1', pin)?.digitalValue ?? null
}

describe('logic gate ICs: truth tables', () => {
  for (const [partId, fn] of Object.entries(GATE_FN)) {
    it(`${partId} follows its truth table on every gate`, () => {
      const spec = logicIcSpec(partId)!
      for (const gate of spec.gates) {
        const circuit = powered(partId, gate.inputs)
        for (let combo = 0; combo < 1 << gate.inputs.length; combo++) {
          const a = (combo & 1) === 1
          const b = (combo & 2) === 2
          const engine = new LogicIcEngine({ parts: circuit.parts, catalog: CATALOG })
          const drivers = [uno('D2', a), ...(gate.inputs.length > 1 ? [uno('D3', b)] : [])]
          const result = settleAt(engine, circuit, drivers, 1_000_000n)
          expect(level(result, gate.output), `${partId} ${gate.output} a=${a} b=${b}`).toBe(
            fn(a, b),
          )
        }
      }
    })
  }

  it('the 74HC02 has its outputs on pins 1, 4, 10 and 13', () => {
    const outputs = ic02.pins
      .map((p, i) => ({ id: p.id, n: i + 1 }))
      .filter((p) => p.id.endsWith('Y'))
      .map((p) => p.n)
    expect(outputs).toEqual([1, 4, 10, 13])
    const others = ic00.pins
      .map((p, i) => ({ id: p.id, n: i + 1 }))
      .filter((p) => p.id.endsWith('Y'))
      .map((p) => p.n)
    expect(others).toEqual([3, 6, 8, 11])
  })

  it('VCC is pin 14 and GND pin 7 on the 14-pin chips, 16 and 8 on the 74HC595', () => {
    for (const m of [ic00, ic02, ic04, ic08, ic14, ic32, ic86]) {
      expect(m.pins[13]!.id).toBe('VCC')
      expect(m.pins[6]!.id).toBe('GND')
    }
    expect(ic595.pins[15]!.id).toBe('VCC')
    expect(ic595.pins[7]!.id).toBe('GND')
  })
})

describe('logic gate ICs: power and thresholds', () => {
  it('has no outputs without a supply, and none with GND missing', () => {
    const circuit = powered('ic_74hc08', ['1A', '1B'])
    const noVcc = { ...circuit, wires: circuit.wires.filter((w) => w.id !== 'p') }
    const noGnd = { ...circuit, wires: circuit.wires.filter((w) => w.id !== 'g') }
    for (const c of [noVcc, noGnd]) {
      const engine = new LogicIcEngine({ parts: c.parts, catalog: CATALOG })
      const result = settleAt(engine, c, [uno('D2', true), uno('D3', true)], 1_000_000n)
      expect(level(result, '1Y')).toBeNull()
      expect(engine.snapshot('u1')!.powered).toBe(false)
      expect(engine.snapshot('u1')!.outputs['1Y']).toBe('off')
    }
  })

  it('reads inputs at 0.3/0.7 VCC and keeps the last level in between', () => {
    const circuit = powered('ic_74hc04', ['1A'])
    const engine = new LogicIcEngine({ parts: circuit.parts, catalog: CATALOG })
    let t = 0n
    const y = (v: number) =>
      level(settleAt(engine, circuit, [uno('D2', true, v)], (t += 1_000n)), '1Y')
    expect(y(0)).toBe(true) // low in -> high out
    expect(y(3.0)).toBe(true) // between 1.5 V and 3.5 V: still low
    expect(y(4.0)).toBe(false) // above 0.7 VCC
    expect(y(3.0)).toBe(false) // between: stays high
    expect(y(1.0)).toBe(true) // below 0.3 VCC
  })

  it('74HC14 has hysteresis: up at 0.6 VCC, down at 0.4 VCC', () => {
    const circuit = powered('ic_74hc14', ['1A'])
    const engine = new LogicIcEngine({ parts: circuit.parts, catalog: CATALOG })
    let t = 0n
    const y = (v: number) =>
      level(settleAt(engine, circuit, [uno('D2', true, v)], (t += 1_000n)), '1Y')
    expect(y(0)).toBe(true)
    expect(y(2.9)).toBe(true) // below 3.0 V: not yet
    expect(y(3.1)).toBe(false) // past 0.6 VCC: output low
    expect(y(2.5)).toBe(false) // inside the window
    expect(y(2.1)).toBe(false) // still above 0.4 VCC
    expect(y(1.9)).toBe(true) // below 2.0 V: output high again
  })

  it('works from a 3.3 V supply (2 V to 6 V range)', () => {
    const base = powered('ic_74hc00', ['1A', '1B'])
    const circuit = {
      ...base,
      wires: base.wires.map((w) => (w.id === 'p' ? wire('p', 'uno', '3V3', 'u1', 'VCC') : w)),
    }
    const engine = new LogicIcEngine({ parts: circuit.parts, catalog: CATALOG })
    const result = settleAt(engine, circuit, [uno('D2', true, 3.3), uno('D3', true, 3.3)], 1_000n)
    expect(level(result, '1Y')).toBe(false)
    expect(engine.snapshot('u1')!.vcc).toBeCloseTo(3.3, 5)
  })

  it('an output drives about VCC when high and the LED current is limited to 25 mA', () => {
    const circuit = powered('ic_74hc04', ['1A'])
    const engine = new LogicIcEngine({ parts: circuit.parts, catalog: CATALOG })
    const result = settleAt(engine, circuit, [uno('D2', false)], 1_000_000n)
    expect(result.getPinNet('u1', '1Y')!.voltage).toBeCloseTo(5, 5)
    const drive = engine.drives().find((d) => d.pinId === '1Y')!
    expect(drive.currentLimitA).toBe(0.025)
  })
})

describe('logic gate ICs: Problems', () => {
  it('reports a floating input, missing power and shorted outputs', () => {
    const parts = [part('uno', 'uno'), part('u1', 'ic_74hc00', 'U1'), part('u2', 'ic_74hc00', 'U2')]
    const wires = [
      wire('p', 'uno', '5V', 'u1', 'VCC'),
      wire('g', 'uno', 'GND_1', 'u1', 'GND'),
      wire('a', 'uno', 'D2', 'u1', '1A'),
      // 1B is left floating
      wire('s', 'u1', '1Y', 'u2', '1Y'),
    ]
    const result = solveCircuit({ parts, wires, catalog: CATALOG })
    const messages = result.diagnostics.map((d) => d.message)
    expect(messages).toContain('input pin 2 of U1 is floating')
    expect(messages).toContain('U2 has no power: pin 14 VCC is not connected')
    expect(messages).toContain('U2 has no power: pin 7 GND is not connected')
    expect(messages.some((m) => m.startsWith('outputs shorted together'))).toBe(true)
    const short = result.diagnostics.find((d) => d.code === 'ic_output_short')!
    expect(short.severity).toBe('error')
    // A powered chip whose inputs are all wired has no problems.
    const fine = powered('ic_74hc04', ['1A'])
    const tied = {
      ...fine,
      wires: [
        ...fine.wires,
        ...['2A', '3A', '4A', '5A', '6A'].map((p) => wire(`t${p}`, 'uno', 'GND_2', 'u1', p)),
      ],
    }
    const ok = solveCircuit({ parts: tied.parts, wires: tied.wires, catalog: CATALOG })
    expect(ok.diagnostics).toEqual([])
  })
})

describe('3 inverters in a ring', () => {
  function ring(): { parts: PartInstance[]; wires: Wire[] } {
    return {
      parts: [part('uno', 'uno'), part('u1', 'ic_74hc04', 'U1')],
      wires: [
        wire('p', 'uno', '5V', 'u1', 'VCC'),
        wire('g', 'uno', 'GND_1', 'u1', 'GND'),
        wire('r1', 'u1', '1Y', 'u1', '2A'),
        wire('r2', 'u1', '2Y', 'u1', '3A'),
        wire('r3', 'u1', '3Y', 'u1', '1A'),
      ],
    }
  }

  function run(): string[] {
    const circuit = ring()
    const engine = new LogicIcEngine({ parts: circuit.parts, catalog: CATALOG })
    const edges: string[] = []
    let prev: boolean | null = null
    for (let t = 0n; t <= 2_000n; t += 5n) {
      const result = settleAt(engine, circuit, [], t)
      const v = result.getPinNet('u1', '1Y')?.digitalValue ?? null
      if (v !== prev) edges.push(`${t}:${v}`)
      prev = v
    }
    return edges
  }

  it('oscillates, with the same edge times on every run', () => {
    const a = run()
    const b = run()
    expect(a).toEqual(b)
    const highs = a.filter((e) => e.endsWith(':true'))
    expect(highs.length).toBeGreaterThan(10)
    // Period of an odd ring of 3 stages = 6 propagation delays = 60 ns.
    const times = a.map((e) => Number(e.split(':')[0]))
    const rising = a.flatMap((e, i) => (e.endsWith(':true') ? [times[i]!] : []))
    expect(rising[rising.length - 1]! - rising[rising.length - 2]!).toBe(60)
  })
})

describe('74HC595', () => {
  const NAMES = { ser: 'D2', srclk: 'D3', rclk: 'D4' }
  function circuit(): { parts: PartInstance[]; wires: Wire[] } {
    return {
      parts: [part('uno', 'uno'), part('u1', 'ic_74hc595', 'U1')],
      wires: [
        wire('p', 'uno', '5V', 'u1', 'VCC'),
        wire('g', 'uno', 'GND_1', 'u1', 'GND'),
        wire('oe', 'uno', 'GND_2', 'u1', 'OE'),
        wire('clr', 'uno', '5V', 'u1', 'SRCLR'),
        wire('s', 'uno', NAMES.ser, 'u1', 'SER'),
        wire('c', 'uno', NAMES.srclk, 'u1', 'SRCLK'),
        wire('l', 'uno', NAMES.rclk, 'u1', 'RCLK'),
      ],
    }
  }

  function driver(c: ReturnType<typeof circuit>) {
    const engine = new LogicIcEngine({ parts: c.parts, catalog: CATALOG })
    let t = 0n
    const state = { ser: false, srclk: false, rclk: false }
    const apply = (): NetSolverResult => {
      t += 1_000n
      return settleAt(
        engine,
        c,
        [uno(NAMES.ser, state.ser), uno(NAMES.srclk, state.srclk), uno(NAMES.rclk, state.rclk)],
        t,
      )
    }
    return {
      engine,
      shiftOut(value: number): void {
        for (let bit = 7; bit >= 0; bit--) {
          state.ser = ((value >> bit) & 1) === 1
          apply()
          state.srclk = true
          apply()
          state.srclk = false
          apply()
        }
      },
      latch(): NetSolverResult {
        state.rclk = true
        apply()
        state.rclk = false
        return apply()
      },
    }
  }

  const outputs = (r: NetSolverResult): number => {
    let v = 0
    'ABCDEFGH'.split('').forEach((l, i) => {
      if (r.getPinNet('u1', `Q${l}`)?.digitalValue) v |= 1 << i
    })
    return v
  }

  it('shifts MSB first, then latches on RCLK (QA is the least significant bit)', () => {
    const d = driver(circuit())
    d.shiftOut(0b10110010)
    // Shifted but not latched yet: outputs are still the old latch (0).
    expect(d.engine.snapshot('u1')!.latch).toBe(0)
    expect(outputs(d.latch())).toBe(0b10110010)
    expect(d.engine.snapshot('u1')!.shift).toBe(0b10110010)
  })

  it('QH′ is the last shift stage and passes bits on for daisy-chaining', () => {
    const d = driver(circuit())
    d.shiftOut(0x80)
    const r = d.latch()
    expect(r.getPinNet('u1', 'QHS')!.digitalValue).toBe(true)
    d.shiftOut(0x00)
    expect(d.engine.snapshot('u1')!.outputs.QHS).toBe('low')
  })

  it('OE high releases the outputs and SRCLR low clears the shift register', () => {
    const c = circuit()
    const d = driver(c)
    d.shiftOut(0xff)
    d.latch()
    expect(d.engine.snapshot('u1')!.outputs.QA).toBe('high')
    // OE to 5 V: outputs go high-impedance
    const off = {
      ...c,
      wires: c.wires.map((w) => (w.id === 'oe' ? wire('oe', 'uno', '5V', 'u1', 'OE') : w)),
    }
    const engineOff = new LogicIcEngine({ parts: off.parts, catalog: CATALOG })
    const r = settleAt(engineOff, off, [uno(NAMES.ser, true)], 1_000n)
    expect(r.getPinNet('u1', 'QA')).toBeUndefined()
    expect(engineOff.snapshot('u1')!.outputs.QA).toBe('off')
    // SRCLR to GND: the shift register clears, the next latch shows zeros
    const clr = {
      ...c,
      wires: c.wires.map((w) => (w.id === 'clr' ? wire('clr', 'uno', 'GND_2', 'u1', 'SRCLR') : w)),
    }
    const dc = driver(clr)
    dc.shiftOut(0xff)
    expect(dc.engine.snapshot('u1')!.shift).toBe(0)
  })
})
