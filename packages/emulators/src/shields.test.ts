import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { lcdRowsText } from '@cirku/parts/behaviours'
import { findMountOffer, mountedTransform } from '@cirku/parts/mounting'
import type { PartManifest } from '@cirku/parts/types'
import type {
  LcdVisualState,
  MotorShieldVisualState,
  MotorVisualState,
  ServoVisualState,
} from '@cirku/parts/sdk'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import { SimScheduler } from '@cirku/sim-core'
import unoJson from '../../parts/src/boards/uno/part.json'
import servoJson from '../../parts/src/actuators/servo_sg90/part.json'
import motorJson from '../../parts/src/actuators/motor_130/part.json'
import batteryJson from '../../parts/src/power/battery_9v/part.json'
import lcdShield from '../../parts/src/shields/shield_lcd_keypad/part.json'
import motorShield from '../../parts/src/shields/shield_motor_l293d/part.json'
import sensorShield from '../../parts/src/shields/shield_sensor_v5/part.json'
import relayShield from '../../parts/src/shields/shield_relay_4ch/part.json'
import ledJson from '../../parts/src/basic/led_5mm/part.json'
import {
  AvrEmulator,
  AvrPartRuntimeBridge,
  createAvrSimDevice,
  type BridgeUserInputs,
} from './index'

const __dirname = dirname(fileURLToPath(import.meta.url))

const CATALOG: ReadonlyMap<string, PartManifest> = new Map<string, PartManifest>(
  [
    unoJson,
    servoJson,
    motorJson,
    batteryJson,
    lcdShield,
    motorShield,
    sensorShield,
    relayShield,
    ledJson,
  ].map((m) => [m.id, m as PartManifest]),
)

function part(id: string, partId: string, name = id, mountOn?: string): PartInstance {
  const base: PartInstance = {
    id,
    partId,
    name,
    transform: { ...IDENTITY_TRANSFORM },
    properties: {},
    pinLabels: {},
  }
  if (!mountOn) return base
  const host = { transform: IDENTITY_TRANSFORM }
  const offer = findMountOffer('uno', 'arduino_r3', CATALOG)!
  return {
    ...base,
    transform: mountedTransform(host, offer),
    mount: { hostId: mountOn, header: 'arduino_r3' },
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

function fixture(name: string): string {
  return readFileSync(join(__dirname, 'fixtures', `${name}.hex`), 'utf8')
}

function run(
  hex: string,
  parts: PartInstance[],
  wires: Wire[],
  ms: number,
  sample?: (bridge: AvrPartRuntimeBridge, ms: number) => void,
  userInputs?: () => BridgeUserInputs,
): AvrPartRuntimeBridge {
  const scheduler = new SimScheduler({ seed: 3, sliceNs: 1_000_000n })
  const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno' })
  emu.loadHex(hex)
  const bridge = new AvrPartRuntimeBridge({
    emulator: emu,
    boardPartInstanceId: 'uno',
    parts,
    wires,
    catalog: CATALOG,
    seed: 3,
    userInputs,
  })
  scheduler.registerDevice(createAvrSimDevice(emu))
  let elapsed = 0
  scheduler.registerAfterSliceHook({
    id: 'bridge',
    onAfterSlice(ctx) {
      bridge.afterSlice(ctx.endNs, ctx.durationNs)
      elapsed += 1
      sample?.(bridge, elapsed)
    },
  })
  scheduler.runForSync(BigInt(ms) * 1_000_000n)
  return bridge
}

function inputs(keys: readonly string[]): () => BridgeUserInputs {
  return () => ({
    version: 1,
    pressedButtons: new Set(),
    potRatios: {},
    benchSupplies: {},
    pressedKeypadKeys: { lcd: keys },
  })
}

describe('LCD keypad shield on an Uno (LiquidCrystal lcd(8, 9, 4, 5, 6, 7))', () => {
  const parts = [
    part('uno', 'uno', 'Uno'),
    part('lcd', 'shield_lcd_keypad', 'LCD keypad shield', 'uno'),
  ]

  function screen(keys: readonly string[]): { rows: string[]; backlight: boolean } {
    const bridge = run(fixture('lcd-keypad-uno'), parts, [], 200, undefined, inputs(keys))
    const visual = bridge.getAllVisualStates().lcd as LcdVisualState
    bridge.dispose()
    return { rows: lcdRowsText(visual), backlight: visual.backlight }
  }

  it('writes text on the LCD with no wires at all', () => {
    const { rows, backlight } = screen([])
    expect(rows[0]).toBe('HELLO CIRKU     ')
    expect(backlight).toBe(true)
  })

  it('reads 1023 on A0 with no key and each key at its ladder value', () => {
    expect(screen([]).rows[1]).toMatch(/^A0=1023/)
    const expected: Record<string, number> = { RIGHT: 0, UP: 93, DOWN: 254, LEFT: 414, SELECT: 640 }
    for (const [key, value] of Object.entries(expected)) {
      const row = screen([key]).rows[1]!
      const reading = Number(/^A0=(\d+)/.exec(row)?.[1])
      expect(Math.abs(reading - value), `${key}: ${row}`).toBeLessThanOrEqual(2)
    }
  })

  it('is the same on every run', () => {
    expect(screen(['LEFT'])).toEqual(screen(['LEFT']))
  })
})

describe('L293D motor shield on an Uno (AFMotor-style sketch)', () => {
  const parts = [
    part('uno', 'uno', 'Uno'),
    part('ms', 'shield_motor_l293d', 'Motor shield', 'uno'),
    part('m1', 'motor_130', 'Motor 1'),
    part('bat', 'battery_9v', 'Motor battery'),
  ]
  const wires = [
    wire('w1', 'm1', 'positive', 'ms', 'M1A'),
    wire('w2', 'm1', 'negative', 'ms', 'M1B'),
    wire('w3', 'bat', 'positive', 'ms', 'EXT_PWR_PLUS'),
    wire('w4', 'bat', 'negative', 'ms', 'EXT_PWR_GND'),
  ]

  it('spins the motor forward, then backward, through the shield 74HC595', () => {
    const seen: { forward?: number; backward?: number; register?: number } = {}
    const bridge = run(fixture('motor-shield-uno'), parts, wires, 200, (b, ms) => {
      const motor = b.getAllVisualStates().m1 as MotorVisualState | undefined
      if (ms === 95 && motor) seen.forward = motor.speed
      if (ms === 98) seen.register = (b.getAllVisualStates().ms as MotorShieldVisualState).register
      if (ms === 195 && motor) seen.backward = motor.speed
    })
    expect(seen.register).toBe(0b100) // M1A (QC) set: forward
    expect(seen.forward).toBeGreaterThan(0.2)
    expect(seen.backward).toBeLessThan(-0.1)
    const ms = bridge.getAllVisualStates().ms as MotorShieldVisualState
    expect(ms.powered).toBe(true)
    bridge.dispose()
  })

  it('does nothing without motor power', () => {
    const bridge = run(
      fixture('motor-shield-uno'),
      parts.filter((p) => p.id !== 'bat'),
      wires.filter((w) => w.from.partInstanceId !== 'bat'),
      150,
    )
    const motor = bridge.getAllVisualStates().m1 as MotorVisualState
    expect(Math.abs(motor.speed)).toBeLessThan(0.01)
    expect((bridge.getAllVisualStates().ms as MotorShieldVisualState).powered).toBe(false)
    bridge.dispose()
  })
})

describe('sensor shield v5 with a servo on a G-V-S header', () => {
  it('moves the servo plugged into D9 (S to D9, V to 5 V, G to ground)', () => {
    const parts = [
      part('uno', 'uno', 'Uno'),
      part('ss', 'shield_sensor_v5', 'Sensor shield', 'uno'),
      part('sv', 'servo_sg90', 'Servo'),
    ]
    const wires = [
      wire('s', 'sv', 'SIG', 'ss', 'D9'),
      wire('v', 'sv', 'VCC', 'ss', 'D9_V'),
      wire('g', 'sv', 'GND', 'ss', 'D9_G'),
    ]
    const bridge = run(fixture('sensor-shield-servo-uno'), parts, wires, 500)
    const servo = bridge.getAllVisualStates().sv as ServoVisualState
    expect(servo.angleDeg).toBeGreaterThan(140)
    expect(servo.angleDeg).toBeLessThan(160)
    bridge.dispose()
  })
})
