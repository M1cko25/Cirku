// @vitest-environment node
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import { partCatalog } from '@cirku/parts'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import { afterEach, describe, expect, it } from 'vitest'
import { SimSessionCore } from './simSessionCore'
import type { SimSessionConfig } from './simTypes'

/*
 * ESP8266 NodeMCU (ADR-054) through the session core: the guest names pins GPIO<n>, the part's
 * pins are D0..D8, so part pins must follow the GPIO they alias (live pins, wires, LEDs).
 */

const __dirname = dirname(fileURLToPath(import.meta.url))
const BLINK = new Uint8Array(
  readFileSync(join(__dirname, '../../../../packages/emulators/src/fixtures/esp8266/blink.wasm')),
)

function part(id: string, partId: string, position: [number, number, number], properties = {}) {
  return {
    id,
    partId,
    name: id,
    transform: { ...IDENTITY_TRANSFORM, position },
    properties,
    pinLabels: {},
  } as PartInstance
}

let wireSeq = 0
function wire(a: string, ap: string, b: string, bp: string): Wire {
  return {
    id: `w${++wireSeq}`,
    from: { partInstanceId: a, pinId: ap },
    to: { partInstanceId: b, pinId: bp },
    color: '#22aa55',
    bends: [],
  }
}

function config(): SimSessionConfig {
  const parts = [
    part('node-1', 'esp8266_nodemcu', [0, 0.8, 0]),
    part('r-1', 'resistor', [1, 0.8, 0], { resistance: 330 }),
    part('led-1', 'led_5mm', [2, 0.8, 0]),
  ]
  const wires = [
    wire('node-1', 'D1', 'r-1', '1'),
    wire('r-1', '2', 'led-1', 'anode'),
    wire('led-1', 'cathode', 'node-1', 'GND_1'),
  ]
  const manifests = [...new Set(parts.map((p) => p.partId))]
    .map((id) => partCatalog.get(id))
    .filter((m) => m !== undefined)
  return {
    seed: 3,
    parts,
    wires,
    contacts: [],
    manifests,
    boards: [{ id: 'node-1', partId: 'esp8266_nodemcu', mcu: 'esp8266-hal', hex: '', wasm: BLINK }],
    customBehaviours: [],
    world: {
      environment: { temperatureC: 22, humidityPct: 50, lightLux: 300 },
      scene: { models: [] },
    },
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
  } as unknown as SimSessionConfig
}

const cores: SimSessionCore[] = []
afterEach(() => {
  for (const c of cores.splice(0)) c.dispose()
})

function run() {
  const core = new SimSessionCore(config(), { guestLauncher: createNodeGuestLauncher() })
  cores.push(core)
  const led: number[] = []
  const d4: string[] = []
  const d1: string[] = []
  let lastLed = 0
  for (let i = 0; i < 60; i++) {
    core.stepSlices(10)
    const snap = core.takeSnapshot()
    if (snap.leds && 'led-1' in snap.leds) lastLed = snap.leds['led-1']!
    led.push(lastLed)
    const readings = snap.pinReadings?.['node-1']
    if (readings) {
      d4.push(readings.D4!.label)
      d1.push(readings.D1!.label)
    }
  }
  return { led, d4, d1, core }
}

describe('NodeMCU in the session core (headless)', () => {
  it('D1 drives an LED through a resistor and the LED toggles', () => {
    const { led } = run()
    expect(led.some((b) => b > 0)).toBe(true)
    expect(led.some((b) => b === 0)).toBe(true)
  })

  it('part pin D4 follows LED_BUILTIN (GPIO2, active LOW) and D1 shows its level', () => {
    const { d4, d1 } = run()
    expect(new Set(d4)).toEqual(new Set(['HIGH', 'LOW']))
    expect(d1).toContain('HIGH')
    expect(d1).toContain('LOW')
  })

  it('lights the board LED while GPIO2 is LOW', () => {
    const { core } = run()
    const seen = new Set<number>()
    for (let i = 0; i < 40; i++) {
      core.stepSlices(10)
      const l13 = core.takeSnapshot().boardLeds?.['node-1']?.l13
      if (l13 !== undefined) seen.add(l13)
    }
    expect([...seen].sort()).toEqual([0, 1])
  })
})
