import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { partCatalog } from '@cirku/parts'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import { SimSessionCore } from './simSessionCore'
import type { SimSessionConfig } from './simTypes'

const HEX = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../packages/emulators/src/fixtures/custom-controls-uno.hex',
  ),
  'utf8',
)

const place = (id: string, partId: string) =>
  ({
    id,
    partId,
    name: id,
    transform: { ...IDENTITY_TRANSFORM },
    properties: {},
    pinLabels: {},
  }) as PartInstance

function config(partId: string, links: [string, string][]): SimSessionConfig {
  return {
    seed: 1,
    parts: [place('uno', 'uno'), place('m', partId)],
    wires: links.map(([pin, unoPin], i): Wire => ({
      id: `w${i}`,
      from: { partInstanceId: 'm', pinId: pin },
      to: { partInstanceId: 'uno', pinId: unoPin },
      color: '#e5484d',
      bends: [],
    })),
    contacts: [],
    manifests: [partCatalog.get('uno')!, partCatalog.get(partId)!],
    boards: [{ id: 'uno', partId: 'uno', mcu: 'atmega328p', hex: HEX }],
    customBehaviours: [],
    world: {
      environment: { temperatureC: 22, humidityPct: 50, lightLux: 200 },
      scene: { models: [] },
    } as unknown as SimSessionConfig['world'],
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
  }
}

const cores: SimSessionCore[] = []
afterEach(() => cores.splice(0).forEach((c) => c.dispose()))
function start(c: SimSessionConfig) {
  const core = new SimSessionCore(c)
  cores.push(core)
  core.stepSlices(20)
  core.recompute()
  return core
}
const label = (core: SimSessionCore, pin: string) => {
  readings = core.takeSnapshot().pinReadings ?? readings // left out when nothing changed
  return readings['m']![pin]!.label
}
let readings: NonNullable<ReturnType<SimSessionCore['takeSnapshot']>['pinReadings']> = {}
const turn = (core: SimSessionCore, property: string, value: number) => {
  const ok = core.setTrimmer('m', property, value)
  core.stepSlices(5)
  core.recompute()
  return ok
}

describe('onboard potentiometers while running', () => {
  it('flips a light sensor’s digital output at the new threshold', () => {
    const cfg = config('ldr_module', [
      ['VCC', '5V'],
      ['GND', 'GND_1'],
      ['DO', 'D2'],
      ['AO', 'A0'],
    ])
    const core = start(cfg)
    const out = () => label(core, 'DO')
    expect(turn(core, 'threshold', 1)).toBe(true)
    expect(out()).toMatch(/LOW|^0/i)
    turn(core, 'threshold', 0)
    expect(out()).toMatch(/HIGH|^5/i)
    expect(cfg.parts[1]!.properties).toEqual({}) // the caller's project is left alone
  })

  it('changes the output of a buck converter', () => {
    const cfg = config('buck_lm2596', [
      ['OUT_N', 'GND_1'],
      ['OUT_P', 'A0'],
    ])
    const wire = (id: string, a: string, b: string): Wire => ({
      id,
      from: { partInstanceId: 'bat', pinId: a },
      to: { partInstanceId: 'm', pinId: b },
      color: '#e5484d',
      bends: [],
    })
    const core = start({
      ...cfg,
      parts: [...cfg.parts, place('bat', 'battery_9v')],
      wires: [...cfg.wires, wire('b1', 'positive', 'IN_P'), wire('b2', 'negative', 'IN_N')],
      manifests: [...cfg.manifests, partCatalog.get('battery_9v')!],
    })
    const out = () => label(core, 'OUT_P')
    expect(out()).toContain('5')
    expect(turn(core, 'vout', 3.3)).toBe(true)
    expect(out()).toContain('3.3')
    turn(core, 'vout', 100) // the end stop is 35 V, and 9 V in cannot give more than it has
    expect(out()).toContain('7.5')
  })

  it('refuses other settings and other parts', () => {
    const core = start(config('ldr_module', []))
    expect(core.setTrimmer('m', 'gamma', 1)).toBe(false)
    expect(core.setTrimmer('uno', 'threshold', 1)).toBe(false)
    expect(core.setTrimmer('nope', 'threshold', 1)).toBe(false)
    expect(core.setTrimmer('m', 'threshold', Number.NaN)).toBe(false)
  })
})
