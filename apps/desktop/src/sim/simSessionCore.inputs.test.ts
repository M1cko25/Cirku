import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { partCatalog, type PartManifest } from '@cirku/parts'
import { IDENTITY_TRANSFORM, type PartInstance } from '@cirku/project-format'
import { nodeLauncher } from './fixtures/nodeLauncher'
import { SimSessionCore } from './simSessionCore'
import type { SimSessionConfig } from './simTypes'

/** Scans a keypad matrix on D2-D8 (columns read 10 us after the row) and a button on D9. */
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

const cores: SimSessionCore[] = []
afterEach(() => cores.splice(0).forEach((c) => c.dispose()))

function start(
  part: PartManifest,
  links: Record<string, string>,
  customBehaviours: SimSessionConfig['customBehaviours'] = [],
) {
  const core = new SimSessionCore(
    {
      seed: 1,
      parts: [place('uno', 'uno'), place('part', part.id)],
      wires: Object.entries(links).map(([pin, unoPin], i) => ({
        id: `w${i}`,
        from: { partInstanceId: 'part', pinId: pin },
        to: { partInstanceId: 'uno', pinId: unoPin },
        color: '#e5484d',
        bends: [],
      })),
      contacts: [],
      manifests: [partCatalog.get('uno')!, part],
      boards: [{ id: 'uno', partId: 'uno', mcu: 'atmega328p', hex: HEX }],
      customBehaviours,
      world: {
        environment: { temperatureC: 22, humidityPct: 50, lightLux: 200 },
        scene: { models: [] },
      } as unknown as SimSessionConfig['world'],
      pressedButtons: [],
      potRatios: {},
      benchSupplies: {},
    },
    { scriptLauncher: nodeLauncher },
  )
  cores.push(core)
  const run = (ms: number) => {
    core.stepSlices(ms)
    return String.fromCharCode(...core.takeSnapshot().uart.flatMap((c) => c.bytes))
  }
  return { core, run }
}

describe('parts a sketch reads', () => {
  it('a matrix keypad works with a sketch that reads the columns right after a row', () => {
    const { core, run } = start(partCatalog.get('keypad_4x4')!, {
      R1: 'D2',
      R2: 'D3',
      R3: 'D4',
      R4: 'D5',
      C1: 'D6',
      C2: 'D7',
      C3: 'D8',
    })
    expect(run(200)).toContain('ready')
    for (const key of ['6', '1', '#']) {
      core.setKeypadKeyPressed('part', key, true)
      expect(run(100)).toBe(`key ${key}\r\n`)
      core.setKeypadKeyPressed('part', key, false)
      expect(run(100)).toBe('')
    }
  })

  it('the behaviour script of a custom part drives its pins in a running session', async () => {
    const manifest = {
      id: 'custom_script',
      name: 'Script part',
      category: 'sensors',
      fidelity: 'behavioural',
      pins: [{ id: 'OUT', label: 'OUT', type: 'digital', voltage: 5 }],
    } as PartManifest
    const { core, run } = start(manifest, { OUT: 'D9' }, [
      {
        manifest: manifest as never,
        meta: { behaviour: { kind: 'script' } } as never,
        behaviourScript: `module.exports = { create() { return { step(i) {
          return { pinDrives: { OUT: { mode: i.timeMs > 300 ? 'output_low' : 'output_high' } } }
        } } } }`,
      },
    ])
    await core.bootGuests()
    expect(run(250)).not.toContain('click')
    expect(run(150)).toContain('click')
  })
})
