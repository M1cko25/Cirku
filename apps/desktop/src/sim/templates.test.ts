// @vitest-environment node
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import { isValidPartPin, partCatalog } from '@cirku/parts'
import { serializeProject, parseProject, type ProjectDocument } from '@cirku/project-format'
import { afterEach, describe, expect, it } from 'vitest'
import { evaluateCircuitErc } from '@/services/ercService'
import { getTemplate, projectTemplates } from '@/services/templates'
import { buildOccupancyProblems, getProjectBreadboardContacts } from '@/services/wireService'
import type { TemplateId } from '@/types/templates'
import { SimSessionCore } from './simSessionCore'
import type { SimBoardConfig, SimSessionConfig } from './simTypes'

/*
 * Step 7.1, headless: each starter template builds a valid project, and its prebuilt firmware
 * (packages/emulators/src/fixtures/templates, built by tools/templates/build-fixtures.mjs from the
 * strings in services/templates/firmware.ts) runs through the session core the sim worker uses.
 */

const __dirname = dirname(fileURLToPath(import.meta.url))
const FIX = join(__dirname, '../../../../packages/emulators/src/fixtures/templates')
const wasm = (n: string) => new Uint8Array(readFileSync(join(FIX, n)))

function build(id: TemplateId): ProjectDocument {
  return getTemplate(id)!.build({ id: `tpl-${id}`, now: '2026-12-19T00:00:00.000Z' })
}

function config(doc: ProjectDocument, boards: SimBoardConfig[]): SimSessionConfig {
  const manifests = [...new Set(doc.parts.map((p) => p.partId))]
    .map((id) => partCatalog.get(id))
    .filter((m) => m !== undefined)
  return {
    seed: 7,
    parts: doc.parts,
    wires: doc.wires,
    contacts: getProjectBreadboardContacts(doc.parts),
    manifests,
    boards,
    customBehaviours: [],
    world: { environment: doc.environment, scene: doc.scene },
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
  } as unknown as SimSessionConfig
}

const cores: SimSessionCore[] = []
afterEach(() => {
  for (const c of cores.splice(0)) c.dispose()
})

async function start(cfg: SimSessionConfig) {
  const core = new SimSessionCore(cfg, { guestLauncher: createNodeGuestLauncher() })
  await core.bootGuests()
  cores.push(core)
  let visuals: Record<string, unknown> = {}
  let leds: Readonly<Record<string, number>> = {}
  const serial: Record<string, string> = {}
  const seen = new Map<string, Set<string>>()
  const run = (ms: number) => {
    for (let i = 0; i < ms / 100; i++) {
      core.stepSlices(100)
      const snap = core.takeSnapshot()
      if (snap.visuals) visuals = snap.visuals as Record<string, unknown>
      if (snap.leds) leds = snap.leds
      for (const u of snap.uart) {
        serial[u.boardId] = (serial[u.boardId] ?? '') + String.fromCharCode(...u.bytes)
      }
      for (const t of core.network?.broker.topics() ?? []) {
        const set = seen.get(t.topic) ?? new Set<string>()
        set.add(new TextDecoder().decode(t.payload))
        seen.set(t.topic, set)
      }
    }
  }
  return { core, serial, seen, run, visuals: () => visuals, leds: () => leds }
}

describe('project templates (step 7.1)', () => {
  it('has the Phase 7 templates first, each a valid project with firmware, an environment and a dashboard', () => {
    expect(projectTemplates.slice(0, 4).map((t) => t.meta.id)).toEqual([
      'smart-room',
      'greenhouse',
      'parking-sensor',
      'plant-monitor',
    ])
    // The nine Phase 9 templates (9.16) are checked in templates.phase9.test.ts: some have no dashboard.
    for (const t of projectTemplates.slice(0, 4)) {
      const doc = t.build({ id: `tpl-${t.meta.id}`, now: '2026-12-19T00:00:00.000Z' })
      expect(parseProject(serializeProject(doc)).ok, t.meta.id).toBe(true)
      expect(doc.devices.length, t.meta.id).toBeGreaterThan(0)
      for (const d of doc.devices) expect(doc.files.some((f) => f.path === d.mainFile)).toBe(true)
      expect(doc.dashboard?.widgets.length).toBeGreaterThan(0)
      // Every wire end and device points at a real part and pin.
      for (const w of doc.wires) {
        for (const end of [w.from, w.to]) {
          const p = doc.parts.find((x) => x.id === end.partInstanceId)
          expect(p, `${t.meta.id}: ${end.partInstanceId}`).toBeDefined()
          const m = partCatalog.get(p!.partId)
          // Breadboard holes count as pins too.
          if (m) expect(isValidPartPin(m, end.pinId), `${p!.partId}.${end.pinId}`).toBe(true)
        }
      }
    }
    // One of them uses a Pi gateway.
    expect(build('parking-sensor').parts.some((p) => p.partId === 'pi4b')).toBe(true)
  })

  it('every template opens with no Problems: Run is not blocked, one wire end per pin', () => {
    for (const t of projectTemplates) {
      const doc = build(t.meta.id)
      const erc = evaluateCircuitErc(doc.parts, doc.wires)
      expect(
        erc.problems.map((p) => p.message),
        t.meta.id,
      ).toEqual([])
      expect(
        buildOccupancyProblems(doc).map((p) => p.message),
        t.meta.id,
      ).toEqual([])
    }
  })

  it('smart room: reports light and motion, the lamp follows dark + motion, the switch overrides', async () => {
    const doc = build('smart-room')
    const { core, seen, run, visuals, leds } = await start(
      config(doc, [
        {
          id: 'esp-1',
          partId: 'esp32_devkit_v1',
          mcu: 'esp32-hal',
          hex: '',
          wasm: wasm('smart-room.wasm'),
        },
      ]),
    )
    run(8000)
    expect(JSON.parse([...seen.get('room/light')!][0]!)).toMatchObject({ dark: 1 })
    expect(seen.get('room/lamp')).toContain('ON') // someone walked in while it was dark
    const relay = () => (visuals()['relay-1'] as { energized?: boolean }).energized
    expect(core.mqttPublish('room/lamp/set', 'ON')).toBe(true)
    run(500)
    expect(relay()).toBe(true)
    expect(leds()['lamp-1']).toBeGreaterThan(0.2) // the relay contact feeds the lamp
    expect(core.mqttPublish('room/lamp/set', 'OFF')).toBe(true)
    run(500)
    expect(relay()).toBe(false)
    expect(leds()['lamp-1'] ?? 0).toBe(0)
    expect(core.network!.net.stations().map((s) => [s.id, s.status])).toEqual([
      ['esp-1', 'connected'],
    ])
  }, 60_000)

  it('smart room: stays off in a bright room', async () => {
    const doc = build('smart-room')
    doc.environment = { ...doc.environment, lightLux: 500 }
    const { seen, run } = await start(
      config(doc, [
        {
          id: 'esp-1',
          partId: 'esp32_devkit_v1',
          mcu: 'esp32-hal',
          hex: '',
          wasm: wasm('smart-room.wasm'),
        },
      ]),
    )
    run(8000)
    expect(JSON.parse([...seen.get('room/light')!][0]!)).toMatchObject({ dark: 0 })
    expect(seen.has('room/lamp')).toBe(false)
  }, 60_000)

  it('greenhouse: dry soil switches the pump on, wet soil leaves it off', async () => {
    const dry = build('greenhouse')
    const boards = (): SimBoardConfig[] => [
      {
        id: 'esp-1',
        partId: 'esp32_devkit_v1',
        mcu: 'esp32-hal',
        hex: '',
        wasm: wasm('greenhouse.wasm'),
      },
    ]
    const a = await start(config(dry, boards()))
    a.run(5000)
    expect(JSON.parse([...a.seen.get('greenhouse/soil')!][0]!)).toHaveProperty('pct')
    expect(a.seen.has('greenhouse/light')).toBe(true)
    expect(a.seen.get('greenhouse/pump')).toContain('ON')
    expect((a.visuals()['relay-1'] as { energized?: boolean }).energized).toBe(true)
    expect((a.visuals()['pump-1'] as { speed?: number }).speed).toBeGreaterThan(0.4)
    expect(a.core.mqttPublish('greenhouse/pump/set', 'OFF')).toBe(true)
    a.run(500)
    expect((a.visuals()['relay-1'] as { energized?: boolean }).energized).toBe(false)
    a.run(2000)
    expect((a.visuals()['pump-1'] as { speed?: number }).speed).toBeLessThan(0.05)

    const wet = build('greenhouse')
    wet.environment = { ...wet.environment, soilMoisturePct: 80 }
    const b = await start(config(wet, boards()))
    b.run(5000)
    expect(b.seen.has('greenhouse/pump')).toBe(false)
  }, 60_000)

  it('parking sensor: the Uno measures, the Pi gateway publishes and marks the spot taken', async () => {
    const doc = build('parking-sensor')
    const pi = doc.files.find((f) => f.path === 'pi-1/main.py')!.content
    const { seen, run, serial } = await start(
      config(doc, [
        {
          id: 'uno-1',
          partId: 'uno',
          mcu: 'atmega328p',
          hex: readFileSync(join(FIX, 'parking-uno.hex'), 'utf8'),
        },
        { id: 'pi-1', partId: 'pi4b', mcu: 'pi', hex: '', python: pi },
      ]),
    )
    run(30_000)
    const cms = [...(seen.get('parking/distance') ?? [])].map(
      (v) => (JSON.parse(v) as { cm: number }).cm,
    )
    expect(cms.length).toBeGreaterThan(1)
    expect(serial['pi-1']).toContain('connected to broker')
    // The car drives in, stops about 20 cm from the sensor and reverses out again.
    expect(Math.min(...cms)).toBeLessThan(40)
    expect(Math.max(...cms)).toBeGreaterThan(200)
    expect([...(seen.get('parking/occupied') ?? [])]).toEqual(expect.arrayContaining(['1', '0']))
  }, 300_000)
})
