import { describe, expect, it } from 'vitest'
import type { PartInstance, Wire } from '@cirku/project-format'
import { evaluateCircuitErc, formatBlockingRunMessage } from '@/services/ercService'

function makePart(
  id: string,
  partId: string,
  name: string,
  properties: Record<string, unknown> = {},
): PartInstance {
  return {
    id,
    partId,
    name,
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

describe('ercService', () => {
  it('lets a 5 V-rated sensor run from 3.3 V feed a 3.3 V pin, but not one run from 5 V', () => {
    const parts = [
      makePart('esp-1', 'esp32_devkit_v1', 'ESP32'),
      makePart('soil-1', 'soil_module', 'Soil'),
    ]
    const at3v3 = [
      makeWire('w1', 'soil-1', 'VCC', 'esp-1', '3V3'),
      makeWire('w2', 'soil-1', 'GND', 'esp-1', 'GND_1'),
      makeWire('w3', 'soil-1', 'AO', 'esp-1', 'D34'),
    ]
    expect(evaluateCircuitErc(parts, at3v3).blockingErrors).toEqual([])

    const unoParts = [...parts, makePart('uno-1', 'uno', 'Uno')]
    const at5v = [
      makeWire('w1', 'soil-1', 'VCC', 'uno-1', '5V'),
      makeWire('w2', 'soil-1', 'GND', 'uno-1', 'GND_1'),
      makeWire('w3', 'soil-1', 'AO', 'esp-1', 'D34'),
    ]
    expect(evaluateCircuitErc(unoParts, at5v).blockingErrors.map((p) => p.message)).toEqual([
      '5 V wired into a 3.3 V pin (ESP32 D34)',
    ])
  })

  it('flags direct 5V-to-GND short as a blocking error', () => {
    const parts = [makePart('uno-1', 'uno', 'Uno 1')]
    const wires = [makeWire('w1', 'uno-1', '5V', 'uno-1', 'GND_3')]

    const erc = evaluateCircuitErc(parts, wires)
    expect(erc.blockingErrors).toHaveLength(1)
    expect(erc.blockingErrors[0]!.severity).toBe('error')
    expect(erc.blockingErrors[0]!.message).toBe('Short between 5V and GND')
    expect(erc.blockingErrors[0]!.wireId).toBe('w1')
    expect(formatBlockingRunMessage(erc.blockingErrors)).toContain('Cannot run:')
  })

  it('flags LED wired directly from D13 to GND without a resistor as a non-blocking warning', () => {
    const parts = [
      makePart('uno-1', 'uno', 'Uno 1'),
      makePart('led-1', 'led_5mm', 'LED 1', { color: 'red' }),
    ]
    const wires = [
      makeWire('w1', 'uno-1', 'D13', 'led-1', 'anode'),
      makeWire('w2', 'led-1', 'cathode', 'uno-1', 'GND_3'),
    ]

    const erc = evaluateCircuitErc(parts, wires)
    expect(erc.blockingErrors).toHaveLength(0)
    expect(erc.problems).toHaveLength(1)
    expect(erc.problems[0]!.severity).toBe('warning')
    expect(erc.problems[0]!.message).toBe('LED 1 has no resistor in series')
    expect(erc.problems[0]!.partInstanceId).toBe('led-1')
  })

  it('produces zero ERC issues when LED has a 220 ohm series resistor', () => {
    const parts = [
      makePart('uno-1', 'uno', 'Uno 1'),
      makePart('r-1', 'resistor', 'Resistor 1', { resistance: 220 }),
      makePart('led-1', 'led_5mm', 'LED 1', { color: 'red' }),
    ]
    const wires = [
      makeWire('w1', 'uno-1', 'D13', 'r-1', '1'),
      makeWire('w2', 'r-1', '2', 'led-1', 'anode'),
      makeWire('w3', 'led-1', 'cathode', 'uno-1', 'GND_3'),
    ]

    const erc = evaluateCircuitErc(parts, wires)
    expect(erc.problems).toHaveLength(0)
    expect(erc.blockingErrors).toHaveLength(0)
  })

  it('flags 5V wired into a 3.3V ESP32 pin as a blocking error', () => {
    const parts = [makePart('uno-1', 'uno', 'Uno 1'), makePart('esp-1', 'esp32_devkit_v1', 'ESP32')]
    const wires = [makeWire('w1', 'uno-1', '5V', 'esp-1', 'D4')]

    const erc = evaluateCircuitErc(parts, wires)
    expect(erc.blockingErrors).toHaveLength(1)
    expect(erc.blockingErrors[0]!.message).toBe('5 V wired into a 3.3 V pin (ESP32 D4)')
    expect(erc.blockingErrors[0]!.partInstanceId).toBe('esp-1')
  })

  it('an RC522 wired straight to a 5 V Uno runs, with one note', () => {
    const parts = [makePart('uno-1', 'uno', 'Uno 1'), makePart('r', 'rfid_rc522', 'RC522 1')]
    const wires = Object.entries({
      SDA: 'D10',
      SCK: 'D13',
      MOSI: 'D11',
      MISO: 'D12',
      RST: 'D9',
      VCC: '3V3',
      GND: 'GND_1',
    }).map(([pin, uno], i) => makeWire(`w${i}`, 'r', pin, 'uno-1', uno))
    const erc = evaluateCircuitErc(parts, wires)
    expect(erc.blockingErrors).toHaveLength(0)
    expect(erc.problems.map((p) => p.message)).toEqual([
      'RC522 1 is a 3.3 V module on 5 V pins. It usually works; a level shifter is safer.',
    ])
  })

  it.each(['pi4b', 'pi5'])(
    'flags the %s 5 V header pin wired to a GPIO as a blocking error (step 5.11)',
    (partId) => {
      const parts = [makePart('pi-1', partId, 'Pi')]
      const wires = [makeWire('w1', 'pi-1', '5V_1', 'pi-1', 'GPIO17')]
      const erc = evaluateCircuitErc(parts, wires)
      expect(erc.blockingErrors).toHaveLength(1)
      expect(erc.blockingErrors[0]!.message).toBe('5 V wired into a 3.3 V pin (Pi GPIO17)')
    },
  )

  it('accepts the Pi 3V3 pin wired to a GPIO input', () => {
    const parts = [makePart('pi-1', 'pi4b', 'Pi')]
    const wires = [makeWire('w1', 'pi-1', '3V3_1', 'pi-1', 'GPIO27')]
    expect(evaluateCircuitErc(parts, wires).blockingErrors).toHaveLength(0)
  })

  it('accepts a 5 V relay module IN (an input) on a Pi GPIO', () => {
    const parts = [makePart('pi-1', 'pi4b', 'Pi'), makePart('relay-1', 'relay_1ch', 'Relay')]
    const wires = [makeWire('w1', 'pi-1', 'GPIO17', 'relay-1', 'IN')]
    expect(evaluateCircuitErc(parts, wires).blockingErrors).toHaveLength(0)
  })

  it('accepts a 5 V Uno TX into an ESP32 RX through a divider, not directly', () => {
    const parts = [
      makePart('uno-1', 'uno', 'Uno'),
      makePart('esp-1', 'esp32_devkit_v1', 'ESP32'),
      makePart('r1', 'resistor', 'R1', { resistance: 1000 }),
      makePart('r2', 'resistor', 'R2', { resistance: 2000 }),
    ]
    const direct = [makeWire('w1', 'uno-1', 'D1', 'esp-1', 'RX2')]
    expect(evaluateCircuitErc(parts, direct).blockingErrors).toHaveLength(1)
    const divider = [
      makeWire('w1', 'uno-1', 'D1', 'r1', '1'),
      makeWire('w2', 'r1', '2', 'esp-1', 'RX2'),
      makeWire('w3', 'esp-1', 'RX2', 'r2', '1'),
      makeWire('w4', 'r2', '2', 'esp-1', 'GND_1'),
    ]
    expect(evaluateCircuitErc(parts, divider).blockingErrors).toHaveLength(0)
  })
})
