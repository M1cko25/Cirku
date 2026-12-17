import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { partCatalog } from '@cirku/parts'
import { IDENTITY_TRANSFORM, type PartInstance } from '@cirku/project-format'
import { describe, expect, it } from 'vitest'
import { SimSessionCore } from './simSessionCore'
import type { SimSessionConfig } from './simTypes'

/*
 * Step 5.1 headless gate: a Raspberry Pi Pico running arduino-pico Blink (.uf2) in the same sim
 * session core as the AVR boards (ADR-031/044). Serial1 output reaches the snapshot's UART
 * chunks and the on-board LED (GP25) shows up as the board's `l13` LED.
 */

const __dirname = dirname(fileURLToPath(import.meta.url))
const BLINK_UF2 = new Uint8Array(
  readFileSync(join(__dirname, '../../../../packages/emulators/src/fixtures/rp2040/rom-blink.uf2')),
)

function picoConfig(): SimSessionConfig {
  const pico = {
    id: 'pico-1',
    partId: 'pico',
    name: 'Pico',
    transform: IDENTITY_TRANSFORM,
    properties: {},
    pinLabels: {},
  } as PartInstance
  return {
    seed: 1,
    parts: [pico],
    wires: [],
    contacts: [],
    manifests: [partCatalog.get('pico')!],
    boards: [{ id: 'pico-1', partId: 'pico', mcu: 'rp2040', hex: '', uf2: BLINK_UF2 }],
    customBehaviours: [],
    world: {
      environment: { temperatureC: 22, humidityPct: 50, lightLux: 300 },
      scene: { models: [] },
    },
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
  } as SimSessionConfig
}

describe('SimSessionCore with a Raspberry Pi Pico', () => {
  it('runs Pico Blink: serial text and the GP25 LED', () => {
    const core = new SimSessionCore(picoConfig())
    const ledLevels = new Set<number>()
    let text = ''
    for (let i = 0; i < 10; i++) {
      core.stepSlices(10)
      const snap = core.takeSnapshot()
      for (const chunk of snap.uart) text += String.fromCharCode(...chunk.bytes)
      const led = snap.boardLeds?.['pico-1']
      if (led) ledLevels.add(led.l13)
    }
    expect(text).toContain('rom-blink boot')
    expect(text).toContain('tick 3')
    expect(ledLevels).toEqual(new Set([0, 1]))
  })
})
