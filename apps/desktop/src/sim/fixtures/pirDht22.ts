import { partCatalog } from '@cirku/parts'
import { computeBreadboardContacts } from '@cirku/parts/breadboard'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import { SimSessionCore, type SimSessionCoreOptions } from '../simSessionCore'
import type { SimSessionConfig, SimSnapshot } from '../simTypes'

/**
 * Uno + DHT22 (D2) + PIR (D3) session config, shared by the sim core tests and the Node
 * benchmark (`tools/perf/sim-bench.mjs`). `hex` is the prebuilt Phase 3 DHT22 + PIR sketch
 * (`packages/emulators/src/fixtures/phase3-pir-dht22-uno.hex`).
 */
function makePart(
  id: string,
  partId: string,
  properties: Record<string, unknown> = {},
  position: [number, number, number] = [0, 0, 0],
): PartInstance {
  return {
    id,
    partId,
    name: id,
    transform: { ...IDENTITY_TRANSFORM, position },
    properties,
    pinLabels: {},
  } as PartInstance
}

function wire(id: string, a: string, ap: string, b: string, bp: string): Wire {
  return {
    id,
    from: { partInstanceId: a, pinId: ap },
    to: { partInstanceId: b, pinId: bp },
    color: '#e5484d',
    bends: [],
  }
}

/** Uno + DHT22 (D2) + PIR (D3) with a walking person and a fast day/night cycle (4 s = 24 h). */
export function pirDht22Config(hex: string, seed = 1): SimSessionConfig {
  const parts = [
    makePart('uno-1', 'uno'),
    makePart('dht-1', 'dht22', { model: 'DHT22' }, [0, 0.5, 0]),
    makePart(
      'pir-1',
      'pir_hcsr501',
      { delay_s: 0.35, retrigger: false, range_m: 3.0, fov_deg: 60 },
      [0, 0.8, 0],
    ),
  ]
  const wires = [
    wire('w1', 'uno-1', '5V', 'dht-1', 'VCC'),
    wire('w2', 'uno-1', 'GND_1', 'dht-1', 'GND'),
    wire('w3', 'uno-1', 'D2', 'dht-1', 'DATA'),
    wire('w4', 'uno-1', 'IOREF', 'pir-1', 'VCC'),
    wire('w5', 'uno-1', 'GND_2', 'pir-1', 'GND'),
    wire('w6', 'pir-1', 'OUT', 'uno-1', 'D3'),
  ]
  const manifests = ['uno', 'dht22', 'pir_hcsr501'].map((id) => partCatalog.get(id)!)
  return {
    seed,
    parts,
    wires,
    contacts: computeBreadboardContacts(
      parts.map((p) => ({
        id: p.id,
        partId: p.partId,
        position: p.transform.position,
        rotation: p.transform.rotation,
      })),
    ),
    manifests,
    boards: [{ id: 'uno-1', partId: 'uno', mcu: 'atmega328p', hex }],
    customBehaviours: [],
    world: {
      environment: {
        temperatureC: 22,
        humidityPct: 58,
        lightLux: 200,
        dayNight: {
          enabled: true,
          startHour: 3,
          dayLengthPreset: 'custom',
          dayLengthSimSeconds: 4,
        },
        people: [
          {
            id: '00000000-0000-4000-8000-000000000001',
            name: 'Person',
            waypoints: [
              [-2, 0, 1],
              [2, 0, 1],
            ],
            speedPreset: 'run',
            speedMps: 2,
            loopMode: 'once',
            paused: false,
            visible: true,
          },
        ],
      },
      scene: { models: [] },
    },
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
  }
}

/** The PIR + DHT22 config plus a Nano and a Mega running the app's default Blink (no wires). */
export function threeBoardConfig(
  hex: { uno: string; nano: string; mega: string },
  seed = 1,
): SimSessionConfig {
  const base = pirDht22Config(hex.uno, seed)
  const extra = [
    { id: 'nano-1', partId: 'nano', mcu: 'atmega328p' as const, hex: hex.nano },
    { id: 'mega-1', partId: 'mega2560', mcu: 'atmega2560' as const, hex: hex.mega },
  ]
  const board = base.parts[0]!
  return {
    ...base,
    parts: [
      ...base.parts,
      ...extra.map((b, i) => ({
        ...board,
        id: b.id,
        partId: b.partId,
        name: b.id,
        transform: { ...board.transform, position: [0.5 + i, 0, 0] as [number, number, number] },
      })),
    ],
    manifests: [...base.manifests, ...extra.map((b) => partCatalog.get(b.partId)!)],
    boards: [...base.boards, ...extra],
  }
}

/**
 * Every snapshot of a 1.2 s run, stepped in uneven chunks like the worker, with a serial input and
 * a pot change on the way. Used to compare code paths (identical-output tests).
 */
export function runSnapshots(
  config: SimSessionConfig,
  options: SimSessionCoreOptions = {},
): SimSnapshot[] {
  const core = new SimSessionCore(config, options)
  const out: SimSnapshot[] = [core.takeSnapshot()]
  const chunks = [1, 3, 16, 7, 4, 16, 2, 9]
  let done = 0
  for (let i = 0; done < 1200; i++) {
    const n = chunks[i % chunks.length]!
    core.stepSlices(n)
    done += n
    if (i === 20) core.sendUart(config.boards[0]!.id, [65, 10])
    if (i === 40) core.setPotRatio('nope', 0.5)
    out.push(core.takeSnapshot({ realTimeRatio: 1 }))
  }
  core.dispose()
  return out
}

/** FNV-1a digest of whole snapshots (every section, bigints as text). */
export function snapshotDigest(snapshots: readonly SimSnapshot[]): string {
  let h = 0x811c9dc5
  for (const s of snapshots) {
    const text = JSON.stringify(s, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}
