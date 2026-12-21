import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  BREADBOARD_HOLE_TOP_Y,
  computeBreadboardContacts,
  snapPartToBreadboards,
} from '@cirku/parts/breadboard'
import type { PartManifest } from '@cirku/parts/types'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import { LogicIcEngine, SimScheduler, solveCircuit } from '@cirku/sim-core'
import unoJson from '../../parts/src/boards/uno/part.json'
import ledJson from '../../parts/src/basic/led_5mm/part.json'
import resistorJson from '../../parts/src/basic/resistor/part.json'
import buttonJson from '../../parts/src/input/button_6x6/part.json'
import bbJson from '../../parts/src/prototyping/breadboard_400/part.json'
import ic08 from '../../parts/src/ics/ic_74hc08/part.json'
import ic86 from '../../parts/src/ics/ic_74hc86/part.json'
import ic595 from '../../parts/src/ics/ic_74hc595/part.json'
import { AvrEmulator, AvrPartRuntimeBridge, createAvrSimDevice } from './index'

const __dirname = dirname(fileURLToPath(import.meta.url))

const CATALOG: ReadonlyMap<string, PartManifest> = new Map<string, PartManifest>(
  [unoJson, ledJson, resistorJson, buttonJson, bbJson, ic08, ic86, ic595].map((m) => [
    m.id,
    m as PartManifest,
  ]),
)

function part(
  id: string,
  partId: string,
  name = id,
  properties: Record<string, unknown> = {},
  position: [number, number, number] = [0, 0, 0],
): PartInstance {
  return {
    id,
    partId,
    name,
    transform: { ...IDENTITY_TRANSFORM, position },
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

describe('74HC595 driven by an Uno running shiftOut', () => {
  // Prebuilt with arduino-cli from fixtures/shiftout-595-uno/shiftout-595-uno.ino (same flow as the
  // other prebuilt fixtures); the test runs the hex in the AVR emulator through the real bridge.
  const hex = readFileSync(join(__dirname, 'fixtures', 'shiftout-595-uno.hex'), 'utf8')

  function run(): { lit: boolean[]; latch: number | undefined; visual: unknown } {
    const parts: PartInstance[] = [part('uno', 'uno', 'Uno'), part('u1', 'ic_74hc595', 'U1')]
    const wires: Wire[] = [
      wire('vcc', 'uno', '5V', 'u1', 'VCC'),
      wire('gnd', 'uno', 'GND_1', 'u1', 'GND'),
      wire('oe', 'uno', 'GND_2', 'u1', 'OE'),
      wire('clr', 'uno', '5V', 'u1', 'SRCLR'),
      wire('ser', 'uno', 'D2', 'u1', 'SER'),
      wire('clk', 'uno', 'D3', 'u1', 'SRCLK'),
      wire('lat', 'uno', 'D4', 'u1', 'RCLK'),
    ]
    'ABCDEFGH'.split('').forEach((l, i) => {
      parts.push(part(`r${i}`, 'resistor', `R${i}`, { resistance: 330 }))
      parts.push(part(`led${i}`, 'led_5mm', `LED ${l}`))
      wires.push(wire(`wq${i}`, 'u1', `Q${l}`, `r${i}`, '1'))
      wires.push(wire(`wr${i}`, `r${i}`, '2', `led${i}`, 'anode'))
      wires.push(wire(`wl${i}`, `led${i}`, 'cathode', 'uno', 'GND_3'))
    })

    const scheduler = new SimScheduler({ seed: 7, sliceNs: 1_000_000n })
    const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno' })
    emu.loadHex(hex)
    const bridge = new AvrPartRuntimeBridge({
      emulator: emu,
      boardPartInstanceId: 'uno',
      parts,
      wires,
      catalog: CATALOG,
      seed: 7,
    })
    scheduler.registerDevice(createAvrSimDevice(emu))
    scheduler.registerAfterSliceHook({
      id: 'bridge',
      onAfterSlice(ctx) {
        bridge.afterSlice(ctx.endNs, ctx.durationNs)
      },
    })
    scheduler.runForSync(20_000_000n)
    const result = bridge.getLastCircuitResult()
    const lit = Array.from(
      { length: 8 },
      (_, i) => result.leds.find((l) => l.partInstanceId === `led${i}`)?.lit ?? false,
    )
    const latch = bridge.getLogicIcStates()[0]?.latch
    const visual = bridge.getAllVisualStates().u1
    bridge.dispose()
    return { lit, latch, visual }
  }

  it('lights the 8 LEDs in the pattern of the byte sent (QA = bit 0)', () => {
    const { lit, latch, visual } = run()
    expect(latch).toBe(0b10110010)
    // The inspector gets the same state as a visual: levels per pin and both registers.
    expect(visual).toMatchObject({
      kind: 'logic',
      powered: true,
      shift: 0b10110010,
      latch: 0b10110010,
    })
    expect(
      (visual as { pins: Record<string, { level: string; volts: number }> }).pins.QB,
    ).toMatchObject({
      level: 'high',
    })
    // 0b10110010: QA(bit0)=0, QB=1, QC=0, QD=0, QE=1, QF=1, QG=0, QH=1
    expect(lit).toEqual([false, true, false, false, true, true, false, true])
  })

  it('gives the same result on every run', () => {
    expect(run()).toEqual(run())
  })
})

describe('half adder on a breadboard (74HC86 + 74HC08, two buttons, two LEDs)', () => {
  function build() {
    const parts: PartInstance[] = [
      part('uno', 'uno', 'Uno'),
      part('bb', 'breadboard_400', 'Breadboard'),
      part('u1', 'ic_74hc86', 'U1'),
      part('u2', 'ic_74hc08', 'U2'),
      part('btnA', 'button_6x6', 'Button A', {}, [0, 0.05, 0.1]),
      part('btnB', 'button_6x6', 'Button B', {}, [0.05, 0.05, 0.1]),
      part('ra', 'resistor', 'R A', { resistance: 10000 }, [0, 0.05, 0.2]),
      part('rb', 'resistor', 'R B', { resistance: 10000 }, [0.05, 0.05, 0.2]),
      part('rs', 'resistor', 'R sum', { resistance: 330 }, [0, 0.05, 0.3]),
      part('rc', 'resistor', 'R carry', { resistance: 330 }, [0.05, 0.05, 0.3]),
      part('ledS', 'led_5mm', 'Sum LED', {}, [0, 0.05, 0.4]),
      part('ledC', 'led_5mm', 'Carry LED', {}, [0.05, 0.05, 0.4]),
    ]
    const bb = {
      id: 'bb',
      partId: 'breadboard_400',
      position: [0, 0, 0] as [number, number, number],
      rotation: [0, 0, 0, 1] as [number, number, number, number],
    }
    // Seat the chips across the centre gap: U1 on columns 3..9, U2 on columns 14..20.
    const colX = (c: number) => (c - 1 - 14.5) * 0.00254
    for (const [id, partId, centreCol] of [
      ['u1', 'ic_74hc86', 6],
      ['u2', 'ic_74hc08', 17],
    ] as const) {
      const match = snapPartToBreadboards({
        partId,
        worldPosition: [colX(centreCol), BREADBOARD_HOLE_TOP_Y, 0],
        yawRad: 0,
        breadboards: [bb],
      })
      if (!match) throw new Error(`${id} did not snap onto the breadboard`)
      parts.find((p) => p.id === id)!.transform = {
        ...IDENTITY_TRANSFORM,
        position: [...match.snappedPosition] as [number, number, number],
      }
    }
    const contacts = computeBreadboardContacts(
      parts.map((p) => ({
        id: p.id,
        partId: p.partId,
        position: p.transform.position,
        rotation: p.transform.rotation,
      })),
    )
    const holeOf = (partId: string, pinId: string): string => {
      const c = contacts.find((x) => x.from.partInstanceId === partId && x.from.pinId === pinId)
      if (!c) throw new Error(`${partId} ${pinId} is not in a hole`)
      return c.to.pinId
    }
    // A free hole in the same strip as the chip pin (rows a-e or f-j of its column).
    const mate = (hole: string, k: number): string => {
      const col = hole.slice(1)
      return hole[0]! <= 'e' ? `${'abcd'[k]}${col}` : `${'jihg'[k]}${col}`
    }

    const wires: Wire[] = []
    let n = 0
    const w = (a: string, ap: string, b: string, bp: string) =>
      wires.push(wire(`w${n++}`, a, ap, b, bp))
    w('uno', '5V', 'bb', 'bottom_pos_1')
    w('uno', 'GND_1', 'bb', 'bottom_neg_1')
    let rail = 2
    for (const u of ['u1', 'u2']) {
      w('bb', `bottom_pos_${rail}`, 'bb', mate(holeOf(u, 'VCC'), 0))
      w('bb', `bottom_neg_${rail}`, 'bb', mate(holeOf(u, 'GND'), 0))
      rail++
    }
    // Inputs: button to 5 V, pull-down to ground, both gates see the same strip.
    for (const [btn, res, pin] of [
      ['btnA', 'ra', '1A'],
      ['btnB', 'rb', '1B'],
    ] as const) {
      const s1 = holeOf('u1', pin)
      const s2 = holeOf('u2', pin)
      w('bb', mate(s1, 0), 'bb', mate(s2, 0)) // XOR input -> AND input
      w(btn, '1', 'bb', `bottom_pos_${rail}`)
      w(btn, '3', 'bb', mate(s1, 1))
      w(res, '1', 'bb', mate(s1, 2))
      w(res, '2', 'bb', `bottom_neg_${rail}`)
      rail++
    }
    // Outputs: sum from the XOR, carry from the AND, each through a resistor to an LED.
    for (const [u, res, led] of [
      ['u1', 'rs', 'ledS'],
      ['u2', 'rc', 'ledC'],
    ] as const) {
      w('bb', mate(holeOf(u, '1Y'), 0), res, '1')
      w(res, '2', led, 'anode')
      w(led, 'cathode', 'bb', `bottom_neg_${rail}`)
      rail++
    }
    return { parts, wires, contacts }
  }

  it('lights sum = A xor B and carry = A and B for all four input combinations', () => {
    const c = build()
    const engine = new LogicIcEngine({ parts: c.parts, catalog: CATALOG })
    let t = 0n
    const results: string[] = []
    const combos: [boolean, boolean][] = [
      [false, false],
      [true, false],
      [false, true],
      [true, true],
    ]
    for (const [a, b] of combos) {
      const pressed = new Set<string>()
      if (a) pressed.add('btnA')
      if (b) pressed.add('btnB')
      t += 1_000_000n
      const result = engine.settle(t, (extra) =>
        solveCircuit({
          parts: c.parts,
          wires: c.wires,
          contacts: c.contacts,
          catalog: CATALOG,
          pressedButtons: pressed,
          pinDrivers: extra,
        }),
      )
      const sum = result.leds.find((l) => l.partInstanceId === 'ledS')!.lit
      const carry = result.leds.find((l) => l.partInstanceId === 'ledC')!.lit
      results.push(`${+a}${+b}->${+sum}${+carry}`)
      expect(sum, `sum for A=${a} B=${b}`).toBe(a !== b)
      expect(carry, `carry for A=${a} B=${b}`).toBe(a && b)
    }
    expect(results).toEqual(['00->00', '10->10', '01->10', '11->01'])
  })

  it('has no Problems apart from the unused gate inputs it leaves open', () => {
    const c = build()
    const result = solveCircuit({
      parts: c.parts,
      wires: c.wires,
      contacts: c.contacts,
      catalog: CATALOG,
      pressedButtons: new Set(),
    })
    const bad = result.diagnostics.filter((d) => d.code !== 'ic_floating_input')
    expect(bad).toEqual([])
    // Only gates 2-4 (unused) have floating inputs.
    for (const d of result.diagnostics) {
      expect(d.message).toMatch(/^input pin \d+ of U[12] is floating$/)
    }
  })
})
