import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { partCatalog } from '@cirku/parts'
import type { CustomPartPackage } from '@cirku/parts/custom'
import { createCustomPartDraft, customPartInputSchema, draftToPackage } from '@cirku/project-api'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import {
  guideControlExamples,
  keypad4x3Example,
} from '../../../../packages/project-api/src/testing/controlExamples'
import { nodeLauncher } from './fixtures/nodeLauncher'
import { SimSessionCore } from './simSessionCore'
import type { SimSessionConfig } from './simTypes'

/** Exit gate of Custom Controls v1 (CC.7): a user-built keypad and joystick on a real Uno sketch. */
const HEX = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../packages/emulators/src/fixtures/custom-controls-uno.hex',
  ),
  'utf8',
)

function build(input: Record<string, unknown>): CustomPartPackage {
  const made = createCustomPartDraft(customPartInputSchema.parse(input), partCatalog)
  if (!made.ok) throw new Error(made.errors.join('\n'))
  return draftToPackage(made.draft, {
    modelGlb: null,
    thumbnailPng: null,
    now: '2026-12-22T00:00:00.000Z',
  })
}

const place = (id: string, partId: string, properties: Record<string, unknown> = {}) =>
  ({
    id,
    partId,
    name: id,
    transform: { ...IDENTITY_TRANSFORM },
    properties,
    pinLabels: {},
  }) as PartInstance

function config(
  custom: { id: string; pkg: CustomPartPackage; properties?: Record<string, unknown> }[],
  links: [string, string, string][],
): SimSessionConfig {
  return {
    seed: 1,
    parts: [
      place('uno', 'uno'),
      ...custom.map((c) => place(c.id, c.pkg.manifest.id, c.properties)),
    ],
    wires: links.map(([part, pin, unoPin], i): Wire => ({
      id: `w${i}`,
      from: { partInstanceId: part, pinId: pin },
      to: { partInstanceId: 'uno', pinId: unoPin },
      color: '#e5484d',
      bends: [],
    })),
    contacts: [],
    manifests: [partCatalog.get('uno')!, ...custom.map((c) => c.pkg.manifest)],
    boards: [{ id: 'uno', partId: 'uno', mcu: 'atmega328p', hex: HEX }],
    customBehaviours: custom.map((c) => c.pkg),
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

function start(...args: Parameters<typeof config>) {
  const core = new SimSessionCore(config(...args), { scriptLauncher: nodeLauncher })
  cores.push(core)
  /** Run and return what the sketch printed meanwhile. */
  const run = (ms: number) => {
    core.stepSlices(ms)
    return String.fromCharCode(...core.takeSnapshot().uart.flatMap((c) => c.bytes))
  }
  return { core, run }
}

const KEYPAD_WIRES: [string, string, string][] = ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3'].map(
  (pin, i) => ['pad', pin, `D${i + 2}`],
)

describe('controls of user-built parts', () => {
  it('the library keypad is read by the same scanning sketch', () => {
    const base = config([], [])
    const core = new SimSessionCore({
      ...base,
      parts: [...base.parts, place('pad', 'keypad_4x4')],
      manifests: [...base.manifests, partCatalog.get('keypad_4x4')!],
      wires: KEYPAD_WIRES.map(([part, pin, unoPin], i): Wire => ({
        id: `w${i}`,
        from: { partInstanceId: part, pinId: pin },
        to: { partInstanceId: 'uno', pinId: unoPin },
        color: '#e5484d',
        bends: [],
      })),
    })
    cores.push(core)
    core.stepSlices(200)
    core.takeSnapshot()
    core.setKeypadKeyPressed('pad', '6', true)
    core.stepSlices(150)
    const text = String.fromCharCode(...core.takeSnapshot().uart.flatMap((c) => c.bytes))
    expect(text).toBe('key 6\r\n')
  })

  it('a keypad key pressed on the part is read by the sketch, also after a very short click', () => {
    const { core, run } = start([{ id: 'pad', pkg: build(keypad4x3Example()) }], KEYPAD_WIRES)
    expect(run(200)).toContain('ready')
    for (const [id, key] of [
      ['k_5', '5'],
      ['k_hash', '#'],
      ['k_1', '1'],
    ] as const) {
      expect(core.setControl('pad', id, true)).toBe(true)
      expect(core.setControl('pad', id, false)).toBe(true)
      expect(run(150)).toBe(`key ${key}\r\n`)
    }
  })

  it('a held key prints once and lets go when it is released', () => {
    const { core, run } = start([{ id: 'pad', pkg: build(keypad4x3Example()) }], KEYPAD_WIRES)
    run(200)
    core.setControl('pad', 'k_8', true)
    expect(run(300)).toBe('key 8\r\n')
    core.setControl('pad', 'k_8', false)
    core.stepSlices(100)
    core.setControl('pad', 'k_8', true, 120)
    expect(run(400)).toBe('key 8\r\n')
    // holdMs let go by itself, so the next press counts again.
    core.setControl('pad', 'k_8', true)
    expect(run(100)).toBe('key 8\r\n')
  })

  it('a joystick moves analogRead and its button pulls SW low', () => {
    const { core, run } = start(
      [{ id: 'joy', pkg: build(guideControlExamples()[1]!) }],
      [
        ['joy', 'GND', 'GND_1'],
        ['joy', '5V', '5V'],
        ['joy', 'VRX', 'A0'],
        ['joy', 'VRY', 'A1'],
        ['joy', 'SW', 'D9'],
      ],
    )
    const centre = /joy (\d+) (\d+)/.exec(run(300))!
    expect(Number(centre[1])).toBeCloseTo(512, -1)
    expect(Number(centre[2])).toBeCloseTo(512, -1)
    core.setControl('joy', 'x', 100)
    expect(run(100)).toMatch(/joy 10[12]\d 5[01]\d/)
    core.setControl('joy', 'x', 0)
    core.setControl('joy', 'y', -100)
    expect(run(100)).toMatch(/joy 5[01]\d \d\r/)
    core.setControl('joy', 'sw', true)
    expect(run(100)).toContain('click')
  })

  it('a script reads its controls, and an object tapped for a moment is seen', async () => {
    const reader = build({
      name: 'Card reader',
      spec: {
        body: { widthMm: 30, depthMm: 30 },
        features: [{ kind: 'header', id: 'j', xMm: 0, yMm: 10, cols: 2, pinIds: ['OUT', 'GND'] }],
      },
      controls: [
        {
          kind: 'tap',
          id: 'card',
          label: 'Card',
          objects: [
            { name: 'Blue card', value: 'A1B2' },
            { name: 'White card', value: 'FFFF' },
          ],
        },
      ],
      script: `module.exports = { create() { return { step(i) {
        return { pinDrives: { OUT: { mode: i.controls.card === 'A1B2' ? 'output_low' : 'output_high' } } }
      } } } }`,
    })
    // OUT goes to the sketch's joystick button input (low = "click").
    const { core, run } = start(
      [{ id: 'reader', pkg: reader }],
      [
        ['reader', 'OUT', 'D9'],
        ['reader', 'GND', 'GND_1'],
      ],
    )
    await core.bootGuests()
    run(200)
    core.setControl('reader', 'card', 'White card', 200)
    expect(run(400)).not.toContain('click')
    core.setControl('reader', 'card', 'Blue card')
    core.setControl('reader', 'card', null)
    expect(run(200)).toContain('click')
  })

  it('refuses unknown controls and values that do not fit', () => {
    const { core } = start([{ id: 'pad', pkg: build(keypad4x3Example()) }], KEYPAD_WIRES)
    expect(core.setControl('pad', 'nope', true)).toBe(false)
    expect(core.setControl('pad', 'k_1', 5)).toBe(false)
    expect(core.setControl('uno', 'k_1', true)).toBe(false)
  })

  it('starts from the values saved on the placed part', () => {
    const joy = build(guideControlExamples()[1]!)
    const { run } = start(
      [{ id: 'joy', pkg: joy, properties: { control_values: { x: 100 } } }],
      [
        ['joy', 'VRX', 'A0'],
        ['joy', 'VRY', 'A1'],
        ['joy', 'GND', 'GND_1'],
      ],
    )
    expect(run(200)).toMatch(/joy 10[12]\d 5[01]\d/)
  })
})
