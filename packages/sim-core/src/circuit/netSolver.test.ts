import { describe, expect, it } from 'vitest'
import {
  BREADBOARD_HOLE_TOP_Y,
  computeBreadboardContacts,
  snapPartToBreadboards,
} from '@cirku/parts/breadboard'
import type { PartManifest } from '@cirku/parts/types'
import type { PartInstance, Wire } from '@cirku/project-format'
import unoJson from '../../../parts/src/boards/uno/part.json'
import led5mmJson from '../../../parts/src/basic/led_5mm/part.json'
import resistorJson from '../../../parts/src/basic/resistor/part.json'
import bb170Json from '../../../parts/src/prototyping/breadboard_170/part.json'
import bb400Json from '../../../parts/src/prototyping/breadboard_400/part.json'
import bb830Json from '../../../parts/src/prototyping/breadboard_830/part.json'
import battery9vJson from '../../../parts/src/power/battery_9v/part.json'
import button6x6Json from '../../../parts/src/input/button_6x6/part.json'
import switchToggleJson from '../../../parts/src/input/switch_toggle/part.json'
import switchSlideJson from '../../../parts/src/input/switch_slide/part.json'
import dipSwitch4Json from '../../../parts/src/input/dip_switch_4/part.json'
import keypad4x4Json from '../../../parts/src/input/keypad_4x4/part.json'
import touchTtp223Json from '../../../parts/src/input/touch_ttp223/part.json'
import { solveCircuit } from './netSolver'

const TEST_CATALOG: ReadonlyMap<string, PartManifest> = new Map<string, PartManifest>(
  [
    unoJson,
    led5mmJson,
    resistorJson,
    bb170Json,
    bb400Json,
    bb830Json,
    battery9vJson,
    button6x6Json,
  ].map((m) => [m.id, m as PartManifest]),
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

function makeWire(
  id: string,
  fromPart: string,
  fromPin: string,
  toPart: string,
  toPin: string,
): Wire {
  return {
    id,
    from: { partInstanceId: fromPart, pinId: fromPin },
    to: { partInstanceId: toPart, pinId: toPin },
    color: '#ef4444',
    bends: [],
  }
}

describe('solveCircuit — breadboard connectivity', () => {
  it('merges holes on the same row strip and continuous power rail while isolating across channel and rails', () => {
    const parts = [
      makePart('uno', 'uno'),
      makePart('bb', 'breadboard_400'),
      makePart('r1', 'resistor', { resistance: 220 }),
      makePart('led1', 'led_5mm'),
    ]
    const wires = [
      // Uno D13 -> strip a5..e5 -> r1:1
      makeWire('w1', 'uno', 'D13', 'bb', 'a5'),
      makeWire('w2', 'bb', 'e5', 'r1', '1'),
      // r1:2 -> strip f5..j5 (across center channel from a5..e5!) -> led1:anode
      makeWire('w3', 'r1', '2', 'bb', 'f5'),
      makeWire('w4', 'bb', 'j5', 'led1', 'anode'),
      // led1:cathode -> bottom_neg rail -> Uno GND_1
      makeWire('w5', 'led1', 'cathode', 'bb', 'bottom_neg_1'),
      makeWire('w6', 'bb', 'bottom_neg_25', 'uno', 'GND_1'),
      // Separate isolated wire on top_pos rail
      makeWire('w7', 'uno', '5V', 'bb', 'top_pos_1'),
      makeWire('w8', 'bb', 'top_pos_25', 'bb', 'a10'),
    ]

    const result = solveCircuit({
      parts,
      wires,
      catalog: TEST_CATALOG,
      pinDrivers: [{ partInstanceId: 'uno', pinId: 'D13', mode: 'output_high' }],
    })

    expect(result.diagnostics).toEqual([])

    // Same row strip a5 & e5 share one net with uno:D13 and r1:1
    const d13Net = result.getPinNet('uno', 'D13')
    expect(d13Net).toBeDefined()
    expect(result.getPinNet('r1', '1')?.id).toBe(d13Net!.id)
    expect(result.getPinNet('bb', 'a5')?.id).toBe(d13Net!.id)
    expect(result.getPinNet('bb', 'e5')?.id).toBe(d13Net!.id)

    // Across the center channel: f5/j5 is a distinct net from a5/e5
    const anodeNet = result.getPinNet('led1', 'anode')
    expect(anodeNet).toBeDefined()
    expect(anodeNet!.id).not.toBe(d13Net!.id)
    expect(result.getPinNet('r1', '2')?.id).toBe(anodeNet!.id)

    // Power rail bottom_neg_1..bottom_neg_25 ties cathode to GND_1
    const gndNet = result.getPinNet('uno', 'GND_1')
    expect(result.getPinNet('led1', 'cathode')?.id).toBe(gndNet!.id)
    expect(gndNet!.level).toBe('low')

    // top_pos rail is separate from bottom_neg rail and carries 5 V to a10
    const v5Net = result.getPinNet('uno', '5V')
    expect(result.getPinNet('bb', 'a10')?.id).toBe(v5Net!.id)
    expect(v5Net!.id).not.toBe(gndNet!.id)
    expect(v5Net!.level).toBe('high')
    expect(v5Net!.voltage).toBe(5)

    // LED lights up through the breadboard + 220 ohm resistor
    expect(result.leds).toHaveLength(1)
    expect(result.leds[0]!.lit).toBe(true)
    expect(result.leds[0]!.currentMa).toBeCloseTo(((5 - 2) / 220) * 1000, 3)
  })

  it('supports breadboard_830 50-hole rails and flags missing rails on breadboard_170', () => {
    const res830 = solveCircuit({
      parts: [makePart('uno', 'uno'), makePart('bb830', 'breadboard_830')],
      wires: [
        makeWire('w1', 'uno', 'GND_1', 'bb830', 'top_neg_1'),
        makeWire('w2', 'bb830', 'top_neg_50', 'uno', 'D2'),
      ],
      catalog: TEST_CATALOG,
    })
    expect(res830.diagnostics).toEqual([])
    expect(res830.getPinNet('uno', 'D2')?.id).toBe(res830.getPinNet('uno', 'GND_1')?.id)
    expect(res830.getPinNet('uno', 'D2')?.level).toBe('low')

    const res170 = solveCircuit({
      parts: [makePart('uno', 'uno'), makePart('bb170', 'breadboard_170')],
      wires: [makeWire('w1', 'uno', '5V', 'bb170', 'top_pos_1')],
      catalog: TEST_CATALOG,
    })
    expect(res170.diagnostics.some((d) => d.code === 'invalid_pin')).toBe(true)
  })
})

describe('solveCircuit — button seated across the breadboard centre channel', () => {
  function seatButton() {
    const bb = makePart('bb', 'breadboard_170')
    const match = snapPartToBreadboards({
      partId: 'button_6x6',
      worldPosition: [0, BREADBOARD_HOLE_TOP_Y, 0],
      yawRad: 0,
      breadboards: [
        { id: 'bb', partId: 'breadboard_170', position: [0, 0, 0], rotation: [0, 0, 0, 1] },
      ],
    })
    if (!match) throw new Error('button did not snap onto the breadboard')
    const btn = makePart('btn', 'button_6x6')
    btn.transform = { ...btn.transform, position: [...match.snappedPosition] }
    const hole = (pin: string) => match.contacts.find((c) => c.pinId === pin)!.holeId
    return { parts: [makePart('uno', 'uno'), bb, btn], hole }
  }

  it('puts pins 1+2 and 3+4 on opposite sides of the channel (not shorted)', () => {
    const { hole } = seatButton()
    const side = (pin: string) => (/^[a-e]/.test(hole(pin)) ? 'top' : 'bottom')
    expect(side('1')).toBe(side('2'))
    expect(side('3')).toBe(side('4'))
    expect(side('1')).not.toBe(side('3'))
  })

  it('is open when not pressed and closed when pressed', () => {
    const { parts, hole } = seatButton()
    const wires = [
      makeWire('w1', 'uno', 'D2', 'bb', hole('1')),
      makeWire('w2', 'uno', 'D3', 'bb', hole('3')),
    ]
    const drivers = [
      { partInstanceId: 'uno', pinId: 'D2', mode: 'output_low' as const },
      { partInstanceId: 'uno', pinId: 'D3', mode: 'input_pullup' as const },
    ]
    const contacts = computeBreadboardContacts(
      parts.map((p) => ({
        id: p.id,
        partId: p.partId,
        position: p.transform.position,
        rotation: p.transform.rotation,
      })),
    )
    const open = solveCircuit({
      parts,
      wires,
      contacts,
      catalog: TEST_CATALOG,
      pinDrivers: drivers,
    })
    expect(open.getPinNet('uno', 'D3')?.digitalValue).toBe(true)
    const closed = solveCircuit({
      parts,
      wires,
      contacts,
      catalog: TEST_CATALOG,
      pinDrivers: drivers,
      pressedButtons: new Set(['btn']),
    })
    expect(closed.getPinNet('uno', 'D3')?.digitalValue).toBe(false)
  })
})

describe('solveCircuit — digital levels (floating, pull-up, high, low)', () => {
  it('resolves floating, input_pullup, output_high, output_low, and pull-up pulled low cleanly', () => {
    const parts = [makePart('uno', 'uno'), makePart('btn', 'button_6x6')]
    const wires = [
      makeWire('w1', 'uno', 'D2', 'btn', '1'),
      makeWire('w2', 'uno', 'D3', 'btn', '3'),
      makeWire('w3', 'uno', 'D4', 'uno', 'D5'),
    ]

    // 1) Floating D2, INPUT_PULLUP D3, OUTPUT_HIGH D4 -> INPUT D5
    const r1 = solveCircuit({
      parts,
      wires,
      catalog: TEST_CATALOG,
      pinDrivers: [
        { partInstanceId: 'uno', pinId: 'D2', mode: 'input' },
        { partInstanceId: 'uno', pinId: 'D3', mode: 'input_pullup' },
        { partInstanceId: 'uno', pinId: 'D4', mode: 'output_high' },
        { partInstanceId: 'uno', pinId: 'D5', mode: 'input' },
      ],
    })
    expect(r1.diagnostics).toEqual([])
    expect(r1.getPinNet('uno', 'D2')).toMatchObject({
      level: 'floating',
      digitalValue: null,
      voltage: null,
    })
    expect(r1.getPinNet('uno', 'D3')).toMatchObject({
      level: 'pullup_high',
      digitalValue: true,
      voltage: 5,
    })
    expect(r1.getPinNet('uno', 'D5')).toMatchObject({
      level: 'high',
      digitalValue: true,
      voltage: 5,
    })

    // 2) Pull-up on D5 pulled down by OUTPUT_LOW on D4 -> LOW with NO conflict
    const r2 = solveCircuit({
      parts,
      wires,
      catalog: TEST_CATALOG,
      pinDrivers: [
        { partInstanceId: 'uno', pinId: 'D4', mode: 'output_low' },
        { partInstanceId: 'uno', pinId: 'D5', mode: 'input_pullup' },
      ],
    })
    expect(r2.diagnostics).toEqual([])
    expect(r2.getPinNet('uno', 'D5')).toMatchObject({
      level: 'low',
      digitalValue: false,
      voltage: 0,
    })
  })
})

describe('solveCircuit — LED Ohm-law current & state', () => {
  it('computes current for anode-side resistor, cathode-side resistor, OFF state, overcurrent, and missing resistor', () => {
    // Anode-side 220 ohm resistor with 5 V HIGH and 0 V LOW
    const parts = [
      makePart('uno', 'uno'),
      makePart('r1', 'resistor', { resistance: 220 }),
      makePart('led', 'led_5mm', { forward_voltage: 2.0, max_current_ma: 20 }),
    ]
    const wires = [
      makeWire('w1', 'uno', 'D13', 'r1', '1'),
      makeWire('w2', 'r1', '2', 'led', 'anode'),
      makeWire('w3', 'led', 'cathode', 'uno', 'GND_1'),
    ]

    const on = solveCircuit({
      parts,
      wires,
      catalog: TEST_CATALOG,
      pinDrivers: [{ partInstanceId: 'uno', pinId: 'D13', mode: 'output_high' }],
    })
    expect(on.diagnostics).toEqual([])
    expect(on.leds[0]).toMatchObject({
      partInstanceId: 'led',
      lit: true,
      overCurrent: false,
      seriesResistanceOhm: 220,
      forwardVoltage: 2.0,
    })
    expect(on.leds[0]!.currentA).toBeCloseTo(3 / 220, 6)
    expect(on.leds[0]!.currentMa).toBeCloseTo((3 / 220) * 1000, 4)
    expect(on.leds[0]!.brightness).toBeCloseTo(((3 / 220) * 1000) / 20, 4)

    const off = solveCircuit({
      parts,
      wires,
      catalog: TEST_CATALOG,
      pinDrivers: [{ partInstanceId: 'uno', pinId: 'D13', mode: 'output_low' }],
    })
    expect(off.diagnostics).toEqual([])
    expect(off.leds[0]).toMatchObject({
      lit: false,
      currentA: 0,
      currentMa: 0,
      brightness: 0,
      overCurrent: false,
    })

    // Cathode-side 1 kOhm resistor
    const cathodeRes = solveCircuit({
      parts: [
        makePart('uno', 'uno'),
        makePart('r1', 'resistor', { resistance: 1000 }),
        makePart('led', 'led_5mm'),
      ],
      wires: [
        makeWire('w1', 'uno', '5V', 'led', 'anode'),
        makeWire('w2', 'led', 'cathode', 'r1', '1'),
        makeWire('w3', 'r1', '2', 'uno', 'GND_1'),
      ],
      catalog: TEST_CATALOG,
    })
    expect(cathodeRes.diagnostics).toEqual([])
    expect(cathodeRes.leds[0]!.lit).toBe(true)
    expect(cathodeRes.leds[0]!.currentMa).toBeCloseTo(3.0, 5)

    // Over-current (50 ohm -> 60 mA > 20 mA)
    const over = solveCircuit({
      parts: [
        makePart('uno', 'uno'),
        makePart('r1', 'resistor', { resistance: 50 }),
        makePart('led', 'led_5mm'),
      ],
      wires,
      catalog: TEST_CATALOG,
      pinDrivers: [{ partInstanceId: 'uno', pinId: 'D13', mode: 'output_high' }],
    })
    expect(over.leds[0]!.overCurrent).toBe(true)
    expect(over.leds[0]!.currentMa).toBeCloseTo(60, 4)
    expect(over.diagnostics.some((d) => d.code === 'led_overcurrent')).toBe(true)

    // Direct LED without series resistor
    const noRes = solveCircuit({
      parts: [makePart('uno', 'uno'), makePart('led', 'led_5mm')],
      wires: [
        makeWire('w1', 'uno', '5V', 'led', 'anode'),
        makeWire('w2', 'led', 'cathode', 'uno', 'GND_1'),
      ],
      catalog: TEST_CATALOG,
    })
    expect(noRes.leds[0]!.overCurrent).toBe(true)
    expect(noRes.leds[0]!.seriesResistanceOhm).toBe(0)
    expect(noRes.diagnostics.some((d) => d.code === 'led_no_resistor')).toBe(true)
  })
})

describe('solveCircuit — conflict and short-circuit diagnostics', () => {
  it('detects two drivers fighting HIGH vs LOW', () => {
    const result = solveCircuit({
      parts: [makePart('uno', 'uno')],
      wires: [makeWire('w1', 'uno', 'D2', 'uno', 'D3')],
      catalog: TEST_CATALOG,
      pinDrivers: [
        { partInstanceId: 'uno', pinId: 'D2', mode: 'output_high' },
        { partInstanceId: 'uno', pinId: 'D3', mode: 'output_low' },
      ],
    })
    const net = result.getPinNet('uno', 'D2')
    expect(net?.level).toBe('conflict')
    expect(net?.digitalValue).toBeNull()
    expect(
      result.diagnostics.some((d) => d.code === 'driver_conflict' && d.severity === 'error'),
    ).toBe(true)
  })

  it('detects direct VCC to GND shorts (including through a breadboard rail)', () => {
    const direct = solveCircuit({
      parts: [makePart('bat', 'battery_9v'), makePart('bb', 'breadboard_400')],
      wires: [
        makeWire('w1', 'bat', 'positive', 'bb', 'top_pos_1'),
        makeWire('w2', 'bb', 'top_pos_25', 'bat', 'negative'),
      ],
      catalog: TEST_CATALOG,
    })
    const net = direct.getPinNet('bat', 'positive')
    expect(net?.level).toBe('conflict')
    expect(
      direct.diagnostics.some((d) => d.code === 'short_vcc_gnd' && d.severity === 'error'),
    ).toBe(true)
  })

  it('detects mismatched power rails shorted together (5V to 3V3)', () => {
    const result = solveCircuit({
      parts: [makePart('uno', 'uno')],
      wires: [makeWire('w1', 'uno', '5V', 'uno', '3V3')],
      catalog: TEST_CATALOG,
    })
    expect(result.diagnostics.some((d) => d.code === 'voltage_conflict')).toBe(true)
  })

  it('joins breadboard-plugged pins via implicit contacts and scales LED brightness by pwmDuty', () => {
    const parts = [
      makePart('uno', 'uno'),
      makePart('bb', 'breadboard_400'),
      makePart('r1', 'resistor', { resistance: 220 }),
      makePart('led', 'led_5mm', { forward_voltage: 2.0, max_current_ma: 20 }),
    ]
    const wires = [
      makeWire('w1', 'uno', 'D13', 'bb', 'a10'),
      makeWire('w2', 'bb', 'a15', 'uno', 'GND_1'),
    ]
    const contacts = [
      { from: { partInstanceId: 'r1', pinId: '1' }, to: { partInstanceId: 'bb', pinId: 'e10' } },
      { from: { partInstanceId: 'r1', pinId: '2' }, to: { partInstanceId: 'bb', pinId: 'e14' } },
      {
        from: { partInstanceId: 'led', pinId: 'anode' },
        to: { partInstanceId: 'bb', pinId: 'd14' },
      },
      {
        from: { partInstanceId: 'led', pinId: 'cathode' },
        to: { partInstanceId: 'bb', pinId: 'd15' },
      },
    ]

    const full = solveCircuit({
      parts,
      wires,
      contacts,
      catalog: TEST_CATALOG,
      pinDrivers: [{ partInstanceId: 'uno', pinId: 'D13', mode: 'output_high' }],
    })
    expect(full.diagnostics).toEqual([])
    expect(full.leds[0]!.lit).toBe(true)

    const halfPwm = solveCircuit({
      parts,
      wires,
      contacts,
      catalog: TEST_CATALOG,
      pinDrivers: [{ partInstanceId: 'uno', pinId: 'D13', mode: 'output_high', pwmDuty: 0.5 }],
    })
    expect(halfPwm.leds[0]!.lit).toBe(true)
    expect(halfPwm.leds[0]!.brightness).toBeCloseTo(full.leds[0]!.brightness * 0.5, 4)
  })

  it('lights an LED pushed straight into the Uno header sockets D13 and GND (7.12)', () => {
    const uno = makePart('uno', 'uno')
    const led: PartInstance = {
      ...makePart('led', 'led_5mm', { forward_voltage: 2.0, max_current_ma: 20 }),
      transform: { position: [-0.006604, 0.0101, -0.02413], rotation: [0, 0, 0, 1], scale: 1 },
    }
    const contacts = computeBreadboardContacts(
      [uno, led].map((p) => ({
        id: p.id,
        partId: p.partId,
        position: p.transform.position,
        rotation: p.transform.rotation,
      })),
    )
    const result = solveCircuit({
      parts: [uno, led],
      wires: [],
      contacts,
      catalog: TEST_CATALOG,
      pinDrivers: [{ partInstanceId: 'uno', pinId: 'D13', mode: 'output_high' }],
    })
    expect(result.leds[0]!.lit).toBe(true)
  })

  it('closes push button contacts when pressed, solves potentiometer wiper voltage, and detects 5V into 3.3V pin', () => {
    const extCatalog = new Map(TEST_CATALOG)
    extCatalog.set('button_6x6', {
      id: 'button_6x6',
      name: 'Push button 6x6',
      category: 'input',
      fidelity: 'logic-level',
      properties: {
        internal_pairs: [
          ['1', '2'],
          ['3', '4'],
        ],
      },
      pins: [
        { id: '1', label: '1', type: 'passive' },
        { id: '2', label: '2', type: 'passive' },
        { id: '3', label: '3', type: 'passive' },
        { id: '4', label: '4', type: 'passive' },
      ],
    })
    extCatalog.set('pot_rotary_10k', {
      id: 'pot_rotary_10k',
      name: 'Potentiometer 10 kΩ',
      category: 'input',
      fidelity: 'logic-level',
      properties: { resistance: 10000, angle_deg: 135 },
      pins: [
        { id: '1', label: '1', type: 'passive' },
        { id: 'wiper', label: 'W', type: 'passive' },
        { id: '3', label: '3', type: 'passive' },
      ],
    })
    extCatalog.set('esp32_devkit_v1', {
      id: 'esp32_devkit_v1',
      name: 'ESP32',
      category: 'boards',
      fidelity: 'cycle-accurate',
      pins: [{ id: 'GPIO4', label: '4', type: 'digital', voltage: 3.3 }],
    })

    // 1. Button connects D2 (INPUT_PULLUP) to GND when pressed
    const btnParts = [makePart('uno', 'uno'), makePart('btn', 'button_6x6')]
    const btnWires = [
      makeWire('w1', 'uno', 'D2', 'btn', '1'),
      makeWire('w2', 'btn', '3', 'uno', 'GND_1'),
    ]
    const released = solveCircuit({
      parts: btnParts,
      wires: btnWires,
      catalog: extCatalog,
      pinDrivers: [{ partInstanceId: 'uno', pinId: 'D2', mode: 'input_pullup' }],
    })
    expect(released.getPinNet('uno', 'D2')?.digitalValue).toBe(true)

    const pressed = solveCircuit({
      parts: btnParts,
      wires: btnWires,
      catalog: extCatalog,
      pinDrivers: [{ partInstanceId: 'uno', pinId: 'D2', mode: 'input_pullup' }],
      pressedButtons: new Set(['btn']),
    })
    expect(pressed.getPinNet('uno', 'D2')?.digitalValue).toBe(false)

    // 2. Potentiometer divides 0..5 V onto A0
    const potParts = [makePart('uno', 'uno'), makePart('pot', 'pot_rotary_10k')]
    const potWires = [
      makeWire('p1', 'uno', 'GND_1', 'pot', '1'),
      makeWire('p2', 'uno', '5V', 'pot', '3'),
      makeWire('p3', 'pot', 'wiper', 'uno', 'A0'),
    ]
    const potSolved = solveCircuit({
      parts: potParts,
      wires: potWires,
      catalog: extCatalog,
      potRatios: { pot: 0.75 },
    })
    const a0NetId = potSolved.pinToNetId.get('uno:A0')!
    expect(potSolved.analogNetVoltages.get(a0NetId)).toBeCloseTo(3.75, 4)

    // 3. 5 V wired into a 3.3 V ESP32 GPIO4 pin
    const ov = solveCircuit({
      parts: [makePart('uno', 'uno'), makePart('esp', 'esp32_devkit_v1')],
      wires: [makeWire('ov1', 'uno', '5V', 'esp', 'GPIO4')],
      catalog: extCatalog,
    })
    expect(ov.diagnostics.some((d) => d.code === 'overvoltage_pin' && d.severity === 'error')).toBe(
      true,
    )
  })
})

describe('solveCircuit — resistive drive through series resistors', () => {
  it('reports the driven voltage and total resistance seen from a floating pin', () => {
    const parts = [
      makePart('uno', 'uno'),
      makePart('r1', 'resistor', { resistance: 330 }),
      makePart('r2', 'resistor', { resistance: 470 }),
      makePart('led', 'led_5mm'),
    ]
    const wires = [
      makeWire('w1', 'uno', '5V', 'r1', '1'),
      makeWire('w2', 'r1', '2', 'r2', '1'),
      makeWire('w3', 'r2', '2', 'led', 'anode'),
    ]
    const result = solveCircuit({ parts, wires, catalog: TEST_CATALOG })
    const drive = result.getPinResistiveDrive('led', 'anode')
    expect(drive?.voltage).toBe(5)
    expect(drive?.resistanceOhm).toBe(800)
    expect(drive?.pwmDuty).toBe(1)
    // a driven pin sees itself at 0 ohm
    expect(result.getPinResistiveDrive('uno', '5V')).toMatchObject({ voltage: 5, resistanceOhm: 0 })
    // nothing driven reachable from a lone pin
    expect(result.getPinResistiveDrive('led', 'cathode')).toBeNull()
    expect(result.getPinResistiveDrive('nobody', 'x')).toBeNull()
  })
})

describe('solveCircuit — input parts (toggle/slide switches, DIP, keypad, touch)', () => {
  const inputCatalog = new Map<string, PartManifest>([
    ...TEST_CATALOG.entries(),
    ...(
      [
        switchToggleJson,
        switchSlideJson,
        dipSwitch4Json,
        keypad4x4Json,
        touchTtp223Json,
      ] as PartManifest[]
    ).map((m): [string, PartManifest] => [m.id, m]),
  ])

  it('routes SPDT toggle and slide switches between COM-A (pos 0) and COM-B (pos 1)', () => {
    for (const partId of ['switch_toggle', 'switch_slide'] as const) {
      const parts = [
        makePart('uno', 'uno'),
        makePart('sw', partId),
        makePart('r1', 'resistor', { resistance: 220 }),
        makePart('ledA', 'led_5mm'),
        makePart('r2', 'resistor', { resistance: 220 }),
        makePart('ledB', 'led_5mm'),
      ]
      const wires = [
        makeWire('w1', 'uno', '5V', 'sw', 'COM'),
        makeWire('w2', 'sw', 'A', 'r1', '1'),
        makeWire('w3', 'r1', '2', 'ledA', 'anode'),
        makeWire('w4', 'ledA', 'cathode', 'uno', 'GND_1'),
        makeWire('w5', 'sw', 'B', 'r2', '1'),
        makeWire('w6', 'r2', '2', 'ledB', 'anode'),
        makeWire('w7', 'ledB', 'cathode', 'uno', 'GND_1'),
      ]

      const pos0 = solveCircuit({ parts, wires, catalog: inputCatalog, switchPositions: { sw: 0 } })
      expect(pos0.leds.find((l) => l.partInstanceId === 'ledA')?.lit).toBe(true)
      expect(pos0.leds.find((l) => l.partInstanceId === 'ledB')?.lit).toBe(false)

      const pos1 = solveCircuit({ parts, wires, catalog: inputCatalog, switchPositions: { sw: 1 } })
      expect(pos1.leds.find((l) => l.partInstanceId === 'ledA')?.lit).toBe(false)
      expect(pos1.leds.find((l) => l.partInstanceId === 'ledB')?.lit).toBe(true)
    }
  })

  it('closes individual poles on a 4-way DIP switch independently', () => {
    const parts = [makePart('uno', 'uno'), makePart('dip', 'dip_switch_4')]
    const wires = [
      makeWire('w1', 'uno', 'GND_1', 'dip', '1'),
      makeWire('w2', 'uno', 'D2', 'dip', '8'),
      makeWire('w3', 'uno', 'GND_1', 'dip', '2'),
      makeWire('w4', 'uno', 'D3', 'dip', '7'),
    ]
    const pinDrivers = [
      { partInstanceId: 'uno', pinId: 'D2', mode: 'input_pullup' as const },
      { partInstanceId: 'uno', pinId: 'D3', mode: 'input_pullup' as const },
    ]

    const off = solveCircuit({ parts, wires, catalog: inputCatalog, pinDrivers })
    expect(off.getPinNet('uno', 'D2')?.digitalValue).toBe(true)
    expect(off.getPinNet('uno', 'D3')?.digitalValue).toBe(true)

    const sw1On = solveCircuit({
      parts,
      wires,
      catalog: inputCatalog,
      pinDrivers,
      dipStates: { dip: [true, false, false, false] },
    })
    expect(sw1On.getPinNet('uno', 'D2')?.digitalValue).toBe(false)
    expect(sw1On.getPinNet('uno', 'D3')?.digitalValue).toBe(true)
  })

  it('unions the row and column pins of a pressed 4x4 keypad key', () => {
    const parts = [makePart('uno', 'uno'), makePart('kp', 'keypad_4x4')]
    const wires = [
      makeWire('w1', 'uno', 'D2', 'kp', 'R2'),
      makeWire('w2', 'uno', 'D3', 'kp', 'C2'),
      makeWire('w3', 'uno', 'D4', 'kp', 'R4'),
      makeWire('w4', 'uno', 'D5', 'kp', 'C3'),
    ]
    const pinDrivers = [
      { partInstanceId: 'uno', pinId: 'D2', mode: 'output_low' as const },
      { partInstanceId: 'uno', pinId: 'D3', mode: 'input_pullup' as const },
      { partInstanceId: 'uno', pinId: 'D4', mode: 'output_low' as const },
      { partInstanceId: 'uno', pinId: 'D5', mode: 'input_pullup' as const },
    ]

    const idle = solveCircuit({ parts, wires, catalog: inputCatalog, pinDrivers })
    expect(idle.getPinNet('uno', 'D3')?.digitalValue).toBe(true)
    expect(idle.getPinNet('uno', 'D5')?.digitalValue).toBe(true)

    const key5 = solveCircuit({
      parts,
      wires,
      catalog: inputCatalog,
      pinDrivers,
      pressedKeypadKeys: { kp: ['5'] },
    })
    expect(key5.getPinNet('uno', 'D3')?.digitalValue).toBe(false)
    expect(key5.getPinNet('uno', 'D5')?.digitalValue).toBe(true)

    const keyHash = solveCircuit({
      parts,
      wires,
      catalog: inputCatalog,
      pinDrivers,
      pressedKeypadKeys: { kp: ['#'] },
    })
    expect(keyHash.getPinNet('uno', 'D3')?.digitalValue).toBe(true)
    expect(keyHash.getPinNet('uno', 'D5')?.digitalValue).toBe(false)
  })

  it('drives TTP223 IO according to power, touch state, and active level', () => {
    const parts = [
      makePart('uno', 'uno'),
      makePart('touch', 'touch_ttp223', { active: 'high' }),
      makePart('r', 'resistor', { resistance: 220 }),
      makePart('led', 'led_5mm'),
    ]
    const wires = [
      makeWire('w1', 'uno', '5V', 'touch', 'VCC'),
      makeWire('w2', 'uno', 'GND_1', 'touch', 'GND'),
      makeWire('w3', 'touch', 'IO', 'r', '1'),
      makeWire('w4', 'r', '2', 'led', 'anode'),
      makeWire('w5', 'led', 'cathode', 'uno', 'GND_1'),
    ]

    const untouched = solveCircuit({ parts, wires, catalog: inputCatalog })
    expect(untouched.getPinNet('touch', 'IO')?.digitalValue).toBe(false)
    expect(untouched.leds[0]?.lit).toBe(false)

    const touched = solveCircuit({
      parts,
      wires,
      catalog: inputCatalog,
      touchedParts: new Set(['touch']),
    })
    expect(touched.getPinNet('touch', 'IO')?.digitalValue).toBe(true)
    expect(touched.leds[0]?.lit).toBe(true)

    // Active-low mode inverts IO
    const activeLowParts = [
      makePart('uno', 'uno'),
      makePart('touch', 'touch_ttp223', { active: 'low' }),
      makePart('r', 'resistor', { resistance: 220 }),
      makePart('led', 'led_5mm'),
    ]
    const lowUntouched = solveCircuit({ parts: activeLowParts, wires, catalog: inputCatalog })
    expect(lowUntouched.getPinNet('touch', 'IO')?.digitalValue).toBe(true)
    const lowTouched = solveCircuit({
      parts: activeLowParts,
      wires,
      catalog: inputCatalog,
      touchedParts: new Set(['touch']),
    })
    expect(lowTouched.getPinNet('touch', 'IO')?.digitalValue).toBe(false)
  })
})
