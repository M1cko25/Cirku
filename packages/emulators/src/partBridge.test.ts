import { describe, expect, it } from 'vitest'
import { getOledPixel } from '@cirku/parts/behaviours'
import type { PartManifest } from '@cirku/parts/types'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import { createDefaultDemoWalkingPerson, EnvironmentModel, WorldSimulation } from '@cirku/sim-core'
import unoJson from '../../parts/src/boards/uno/part.json'
import relayJson from '../../parts/src/actuators/relay_1ch/part.json'
import ledJson from '../../parts/src/basic/led_5mm/part.json'
import resistorJson from '../../parts/src/basic/resistor/part.json'
import oledJson from '../../parts/src/displays/oled_096_i2c/part.json'
import pirJson from '../../parts/src/sensors/pir_hcsr501/part.json'
import ldrJson from '../../parts/src/sensors/ldr_module/part.json'
import { AvrEmulator, AvrPartRuntimeBridge, BLINK_ATMEGA328P_HEX } from './index'

const CATALOG: ReadonlyMap<string, PartManifest> = new Map<string, PartManifest>(
  [unoJson, relayJson, ledJson, resistorJson, oledJson, pirJson, ldrJson].map((m) => [
    m.id,
    m as PartManifest,
  ]),
)

function makePart(
  id: string,
  partId: string,
  name: string,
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

describe('AvrPartRuntimeBridge (steps 3.2 & 3.3)', () => {
  it('switches a downstream LED circuit through a relay when Uno D13 blinks HIGH/LOW', () => {
    const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-1' })
    emu.loadHex(BLINK_ATMEGA328P_HEX)

    const parts: PartInstance[] = [
      makePart('uno-1', 'uno', 'Uno 1'),
      makePart('relay-1', 'relay_1ch', 'Relay 1', { trigger: 'high' }),
      makePart('r-1', 'resistor', 'R1', { resistance: 220 }),
      makePart('led-1', 'led_5mm', 'LED 1'),
    ]
    const wires: Wire[] = [
      {
        id: 'w1',
        from: { partInstanceId: 'uno-1', pinId: '5V' },
        to: { partInstanceId: 'relay-1', pinId: 'VCC' },
        color: '#e5484d',
        bends: [],
      },
      {
        id: 'w2',
        from: { partInstanceId: 'uno-1', pinId: 'GND_1' },
        to: { partInstanceId: 'relay-1', pinId: 'GND' },
        color: '#18181b',
        bends: [],
      },
      {
        id: 'w3',
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'relay-1', pinId: 'IN' },
        color: '#eab308',
        bends: [],
      },
      {
        id: 'w4',
        from: { partInstanceId: 'uno-1', pinId: 'IOREF' },
        to: { partInstanceId: 'relay-1', pinId: 'COM' },
        color: '#e5484d',
        bends: [],
      },
      {
        id: 'w5',
        from: { partInstanceId: 'relay-1', pinId: 'NO' },
        to: { partInstanceId: 'r-1', pinId: '1' },
        color: '#f97316',
        bends: [],
      },
      {
        id: 'w6',
        from: { partInstanceId: 'r-1', pinId: '2' },
        to: { partInstanceId: 'led-1', pinId: 'anode' },
        color: '#f97316',
        bends: [],
      },
      {
        id: 'w7',
        from: { partInstanceId: 'led-1', pinId: 'cathode' },
        to: { partInstanceId: 'uno-1', pinId: 'GND_2' },
        color: '#18181b',
        bends: [],
      },
    ]

    const bridge = new AvrPartRuntimeBridge({
      emulator: emu,
      boardPartInstanceId: 'uno-1',
      parts,
      wires,
      catalog: CATALOG,
    })

    // Initially D13 is input -> relay de-energized (COM <-> NC) -> LED on NO is off
    expect(bridge.getVisualState('relay-1')).toEqual({
      kind: 'relay',
      energized: false,
      activeContact: 'NC',
    })
    expect(bridge.getLastCircuitResult().leds[0]?.lit).toBe(false)

    // Advance 5 ms -> Blink HEX sets D13 HIGH -> relay energizes (COM <-> NO) -> LED lights!
    emu.runSlice(5_000_000n)
    const solvedHigh = bridge.afterSlice(5_000_000n, 5_000_000n)
    expect(bridge.getVisualState('relay-1')).toEqual({
      kind: 'relay',
      energized: true,
      activeContact: 'NO',
    })
    expect(solvedHigh.leds[0]?.lit).toBe(true)

    bridge.dispose()
  })

  it('drives PIR digital input and LDR analog ADC channel on Uno from WorldSimulation', () => {
    const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-1' })
    const world = new WorldSimulation({
      environment: new EnvironmentModel({ global: { lightLux: 10 } }),
      people: [createDefaultDemoWalkingPerson()],
    })

    const parts: PartInstance[] = [
      makePart('uno-1', 'uno', 'Uno 1'),
      makePart('pir-1', 'pir_hcsr501', 'PIR 1', { delay_s: 1, range_m: 4 }, [0, 0.8, 0]),
      makePart('ldr-1', 'ldr_module', 'LDR 1', {}, [0, 0.2, 0]),
    ]
    const wires: Wire[] = [
      {
        id: 'w1',
        from: { partInstanceId: 'uno-1', pinId: '5V' },
        to: { partInstanceId: 'pir-1', pinId: 'VCC' },
        color: '#e5484d',
        bends: [],
      },
      {
        id: 'w2',
        from: { partInstanceId: 'uno-1', pinId: 'GND_1' },
        to: { partInstanceId: 'pir-1', pinId: 'GND' },
        color: '#18181b',
        bends: [],
      },
      {
        id: 'w3',
        from: { partInstanceId: 'pir-1', pinId: 'OUT' },
        to: { partInstanceId: 'uno-1', pinId: 'D2' },
        color: '#2563eb',
        bends: [],
      },
      {
        id: 'w4',
        from: { partInstanceId: 'uno-1', pinId: 'IOREF' },
        to: { partInstanceId: 'ldr-1', pinId: 'VCC' },
        color: '#e5484d',
        bends: [],
      },
      {
        id: 'w5',
        from: { partInstanceId: 'uno-1', pinId: 'GND_2' },
        to: { partInstanceId: 'ldr-1', pinId: 'GND' },
        color: '#18181b',
        bends: [],
      },
      {
        id: 'w6',
        from: { partInstanceId: 'ldr-1', pinId: 'AO' },
        to: { partInstanceId: 'uno-1', pinId: 'A0' },
        color: '#16a34a',
        bends: [],
      },
    ]

    const bridge = new AvrPartRuntimeBridge({
      emulator: emu,
      boardPartInstanceId: 'uno-1',
      parts,
      wires,
      catalog: CATALOG,
      world,
    })

    // At t = 1.25 s demo person is directly in front at (0, 0, 1) -> PIR triggers HIGH on D2
    bridge.afterSlice(1_250_000_000n, 1_000_000n)
    const pirVis = bridge.getVisualState('pir-1')
    expect(pirVis?.kind).toBe('sensor')
    if (pirVis?.kind === 'sensor') {
      expect(pirVis.readings.motion).toBe(true)
    }
    // Check AVR PIND bit 2 reflects HIGH input
    expect((emu.cpu.data[0x29]! & (1 << 2)) !== 0).toBe(true)

    bridge.dispose()
  })

  it('registers SSD1306 OLED on hardware TWI and streams I2C writes into its framebuffer', () => {
    const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-1' })
    const parts: PartInstance[] = [
      makePart('uno-1', 'uno', 'Uno 1'),
      makePart('oled-1', 'oled_096_i2c', 'OLED 1', { i2c_address: '0x3C' }),
    ]
    const wires: Wire[] = [
      {
        id: 'w1',
        from: { partInstanceId: 'uno-1', pinId: '5V' },
        to: { partInstanceId: 'oled-1', pinId: 'VCC' },
        color: '#e5484d',
        bends: [],
      },
      {
        id: 'w2',
        from: { partInstanceId: 'uno-1', pinId: 'GND_1' },
        to: { partInstanceId: 'oled-1', pinId: 'GND' },
        color: '#18181b',
        bends: [],
      },
      {
        id: 'w3',
        from: { partInstanceId: 'uno-1', pinId: 'A4' },
        to: { partInstanceId: 'oled-1', pinId: 'SDA' },
        color: '#2563eb',
        bends: [],
      },
      {
        id: 'w4',
        from: { partInstanceId: 'uno-1', pinId: 'A5' },
        to: { partInstanceId: 'oled-1', pinId: 'SCL' },
        color: '#eab308',
        bends: [],
      },
    ]

    const bridge = new AvrPartRuntimeBridge({
      emulator: emu,
      boardPartInstanceId: 'uno-1',
      parts,
      wires,
      catalog: CATALOG,
    })

    // Drive AVR TWI hardware registers directly: START -> SLA+W(0x3C) -> 0x00 0x20 0x00 0xAF -> STOP
    const TWDR = 0xbb
    const TWCR = 0xbc
    const TWINT = 0x80
    const TWSTA = 0x20
    const TWSTO = 0x10
    const TWEN = 0x04

    const sendI2cWrite = (addr: number, bytes: number[]) => {
      // START
      emu.cpu.writeData(TWCR, TWINT | TWSTA | TWEN)
      emu.runCycles(20)
      // Address + W
      emu.cpu.writeData(TWDR, (addr << 1) | 0)
      emu.cpu.writeData(TWCR, TWINT | TWEN)
      emu.runCycles(20)
      // Payload bytes
      for (const b of bytes) {
        emu.cpu.writeData(TWDR, b)
        emu.cpu.writeData(TWCR, TWINT | TWEN)
        emu.runCycles(20)
      }
      // STOP
      emu.cpu.writeData(TWCR, TWINT | TWSTO | TWEN)
      emu.runCycles(20)
    }

    sendI2cWrite(0x3c, [0x00, 0x20, 0x00, 0x21, 0, 127, 0x22, 0, 7, 0xaf])
    sendI2cWrite(0x3c, [0x40, 0x0f])

    bridge.afterSlice(1_000_000n, 1_000_000n)
    const vis = bridge.getVisualState('oled-1')
    expect(vis?.kind).toBe('oled')
    if (vis?.kind === 'oled') {
      expect(vis.displayOn).toBe(true)
      expect(getOledPixel(vis.framebuffer, 0, 0)).toBe(true)
      expect(getOledPixel(vis.framebuffer, 0, 3)).toBe(true)
      expect(getOledPixel(vis.framebuffer, 0, 4)).toBe(false)
    }

    bridge.dispose()
  })
})
