// @vitest-environment node
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import { partCatalog } from '@cirku/parts'
import { findMountOffer, mountedTransform } from '@cirku/parts/mounting'
import type { ServoVisualState } from '@cirku/parts/sdk'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import { afterEach, describe, expect, it } from 'vitest'
import { SimSessionCore } from './simSessionCore'
import type { SimSessionConfig } from './simTypes'

/*
 * 9.13 exit gate through the session core (headless): an ESP32 DevKit mounted in the 38-pin base,
 * the base powered from 12 V, drives a servo on a G-V-S header from the base's 5 V rail. A NodeMCU in
 * its base powered from 9 V reads a pin. A base with no input power leaves the board unpowered.
 */

// Real sketches compiled through the HAL with Zig (`node packages/esp32-hal/build.mjs <ino> -o <wasm>`,
// `--esp8266` for the NodeMCU); the .ino sits beside each .wasm.
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'base-boards')
const fixture = (name: string) => new Uint8Array(readFileSync(join(FIXTURES, name)))

function part(id: string, partId: string, extra: Partial<PartInstance> = {}): PartInstance {
  return {
    id,
    partId,
    name: id,
    transform: { ...IDENTITY_TRANSFORM },
    properties: {},
    pinLabels: {},
    ...extra,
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

function mounted(id: string, partId: string, hostId: string, hostPartId: string, header: string) {
  const offer = findMountOffer(hostPartId, header, partCatalog)!
  return part(id, partId, {
    transform: mountedTransform({ transform: IDENTITY_TRANSFORM }, offer),
    mount: { hostId, header },
  })
}

function config(
  parts: PartInstance[],
  wires: Wire[],
  board: { id: string; partId: string; mcu: 'esp32-hal' | 'esp8266-hal'; wasm: Uint8Array },
): SimSessionConfig {
  const manifests = [...new Set(parts.map((p) => p.partId))]
    .map((id) => partCatalog.get(id))
    .filter((m) => m !== undefined)
  return {
    seed: 3,
    parts,
    wires,
    contacts: [],
    manifests,
    boards: [{ ...board, hex: '' }],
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

function start(cfg: SimSessionConfig): SimSessionCore {
  const core = new SimSessionCore(cfg, { guestLauncher: createNodeGuestLauncher() })
  cores.push(core)
  return core
}

// servo-esp32.ino: 50 Hz servo pulse on GPIO4, 2000 us high, 18 ms low = about 142 degrees.
const SERVO_SKETCH = fixture('servo-esp32.wasm')

function servoProject(inputVolts: number | null) {
  const parts = [
    part('base', 'base_esp32_38'),
    mounted('esp', 'esp32_devkit_v1', 'base', 'base_esp32_38', 'esp32_devkit_30'),
    part('servo', 'servo_sg90'),
  ]
  const wires = [
    // the servo plugs into the D4 G-V-S header: S to signal, V to the 5 V rail, G to ground
    wire('servo', 'SIG', 'base', 'D4'),
    wire('servo', 'VCC', 'base', 'D4_V'),
    wire('servo', 'GND', 'base', 'D4_G'),
  ]
  if (inputVolts !== null) {
    parts.push(part('psu', 'bench_psu', { properties: { v_set: inputVolts } }))
    wires.push(
      wire('psu', 'positive', 'base', 'DC_IN'),
      wire('psu', 'negative', 'base', 'GND_JACK'),
    )
  }
  return config(parts, wires, {
    id: 'esp',
    partId: 'esp32_devkit_v1',
    mcu: 'esp32-hal',
    wasm: SERVO_SKETCH,
  })
}

function servoAngle(core: SimSessionCore, ms: number): number {
  for (let i = 0; i < ms / 50; i++) core.stepSlices(50)
  const visual = core.takeSnapshot().visuals?.servo as ServoVisualState | undefined
  return visual?.angleDeg ?? Number.NaN
}

describe('ESP32 on the 38-pin base (9.13 exit gate)', () => {
  it('12 V on the base drives a servo on a G-V-S header from the 5 V rail to the sketch angle', () => {
    const angle = servoAngle(start(servoProject(12)), 1500)
    expect(angle).toBeGreaterThan(130)
    expect(angle).toBeLessThan(155)
  })

  it('a base with no input power leaves the board and the servo unpowered', () => {
    const core = start(servoProject(null))
    // the servo stays at its rest angle (90): no 5 V on its header
    expect(servoAngle(core, 1500)).toBeCloseTo(90, 0)
  })
})

describe('NodeMCU on its base (9.13)', () => {
  // read-nodemcu.ino: GPIO5 (D1) as an input, polled; the jumper puts the 3.3 V rail on D1's signal pin.
  const READ_SKETCH = fixture('read-nodemcu.wasm')

  function nodemcu(inputVolts: number | null) {
    const parts = [
      part('base', 'base_nodemcu'),
      mounted('node', 'esp8266_nodemcu', 'base', 'base_nodemcu', 'nodemcu_30'),
    ]
    const wires = [wire('base', '3V3', 'base', 'D1')]
    if (inputVolts !== null) {
      parts.push(part('psu', 'bench_psu', { properties: { v_set: inputVolts } }))
      wires.push(
        wire('psu', 'positive', 'base', 'DC_IN'),
        wire('psu', 'negative', 'base', 'GND_JACK'),
      )
    }
    return config(parts, wires, {
      id: 'node',
      partId: 'esp8266_nodemcu',
      mcu: 'esp8266-hal',
      wasm: READ_SKETCH,
    })
  }

  function d1(core: SimSessionCore): string | undefined {
    for (let i = 0; i < 10; i++) core.stepSlices(10)
    return core.takeSnapshot().pinReadings?.node?.D1?.label
  }

  it('reads HIGH on D1 when the base is powered from 9 V', () => {
    expect(d1(start(nodemcu(9)))).toBe('HIGH')
  })

  it('reads no HIGH when the base has no input power', () => {
    expect(d1(start(nodemcu(null)))).not.toBe('HIGH')
  })
})
