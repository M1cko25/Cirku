import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as Comlink from 'comlink'
import { describe, expect, it } from 'vitest'
import { partCatalog } from '@cirku/parts'
import { computeBreadboardContacts } from '@cirku/parts/breadboard'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import { SimSessionCore, SOLVE_EVERY_SLICES } from './simSessionCore'
import { createSimWorkerTarget, type SimRunnerClock, type SimWorkerApi } from './simWorkerApi'
import type { SimSessionConfig, SimSnapshot } from './simTypes'

const __dirname = dirname(fileURLToPath(import.meta.url))
/** Real Adafruit DHT22 + PIR sketch, prebuilt for the Phase 3 exit gate. */
const PIR_DHT22_HEX = readFileSync(
  join(__dirname, '../../../../packages/emulators/src/fixtures/phase3-pir-dht22-uno.hex'),
  'utf8',
)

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
function pirDht22Config(seed = 1): SimSessionConfig {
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
    boards: [{ id: 'uno-1', partId: 'uno', mcu: 'atmega328p', hex: PIR_DHT22_HEX }],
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

interface SerialCapture {
  text: string
  times: string[]
}

function collect(snapshots: SimSnapshot[]): SerialCapture {
  const bytes: number[] = []
  const times: string[] = []
  for (const s of snapshots) {
    for (const chunk of s.uart) {
      bytes.push(...chunk.bytes)
      times.push(...chunk.timesNs.map(String))
    }
  }
  return { text: String.fromCharCode(...bytes), times }
}

const RUN_MS = 1500

/** Reference: step the pure core in one go. */
function runCoreDirect(seed = 1): SerialCapture {
  const core = new SimSessionCore(pirDht22Config(seed))
  core.stepSlices(RUN_MS)
  const capture = collect([core.takeSnapshot()])
  core.dispose()
  return capture
}

/** A fake clock whose ticks advance by uneven, seeded wall-time steps. */
function createFakeClock(seed: number) {
  let nowMs = 0
  let rng = seed >>> 0
  const queue: (() => void)[] = []
  const clock: SimRunnerClock = {
    now: () => nowMs,
    setTimer(fn) {
      queue.push(fn)
      return () => {}
    },
    yieldNow(fn) {
      queue.push(fn)
      return () => {}
    },
  }
  return {
    clock,
    /** Run queued ticks until `untilMs` of fake wall time, jumping 1–40 ms between ticks. */
    advance(untilMs: number) {
      while (nowMs < untilMs && queue.length > 0) {
        rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0
        nowMs += 1 + (rng % 40)
        queue.shift()!()
      }
    },
  }
}

describe('SimSessionCore (simulation worker core, ADR-031)', () => {
  it('runs the real DHT22 + PIR sketch deterministically: same seed -> identical serial bytes and times', () => {
    const a = runCoreDirect()
    const b = runCoreDirect()
    expect(a.text.startsWith('READY')).toBe(true)
    expect(a.text).toMatch(/T=-?\d+\.\d+ H=58\.0 PIR=[01]/)
    expect(a.text).not.toContain('DHT_ERR')
    expect(a).toEqual(b)
  }, 30_000)

  it('gives the same output however the real-time loop chunks the slices (wall-clock independent)', () => {
    const reference = runCoreDirect()
    for (const seed of [1, 7]) {
      const fake = createFakeClock(seed)
      const target = createSimWorkerTarget(fake.clock)
      const snapshots: SimSnapshot[] = []
      target.subscribe((s) => snapshots.push(s))
      target.init(pirDht22Config())
      target.run(1)
      // Run past RUN_MS of sim time, then compare only bytes sent within the reference window.
      fake.advance(RUN_MS + 200)
      target.pause()
      const got = collect(snapshots)
      const n = reference.times.length
      const lastSimNs = snapshots[snapshots.length - 1]!.simTimeNs
      expect(lastSimNs).toBeGreaterThanOrEqual(BigInt(RUN_MS) * 1_000_000n)
      expect(got.text.slice(0, n)).toBe(reference.text)
      expect(got.times.slice(0, n)).toEqual(reference.times)
      // Snapshots arrive in order.
      expect(snapshots.every((s, i) => i === 0 || s.seq === snapshots[i - 1]!.seq + 1)).toBe(true)
      target.dispose()
    }
  }, 60_000)

  it('solves the circuit on a fixed simulated-time grid', () => {
    expect(SOLVE_EVERY_SLICES).toBeGreaterThan(0)
    const core = new SimSessionCore(pirDht22Config())
    core.stepSlices(SOLVE_EVERY_SLICES * 3)
    expect(core.nowNs).toBe(BigInt(SOLVE_EVERY_SLICES * 3) * 1_000_000n)
    const first = core.takeSnapshot()
    expect(first.pinReadings?.['uno-1']).toBeDefined()
    // Nothing changed since -> unchanged sections are left out.
    const second = core.takeSnapshot()
    expect(second.pinReadings).toBeUndefined()
    expect(second.seq).toBe(first.seq + 1)
    core.dispose()
  })

  it('works over a Comlink MessageChannel like the real worker, with snapshots in order', async () => {
    const channel = new MessageChannel()
    Comlink.expose(createSimWorkerTarget(), channel.port1)
    const api = Comlink.wrap<SimWorkerApi>(channel.port2)
    const snapshots: SimSnapshot[] = []
    try {
      await api.subscribe(Comlink.proxy((s: SimSnapshot) => void snapshots.push(s)))
      const initSeq = await api.init(pirDht22Config())
      let lastSeq = initSeq
      for (let i = 0; i < 40; i++) lastSeq = await api.step()
      // Wait until the last snapshot arrived on the listener channel.
      for (let i = 0; i < 100 && snapshots[snapshots.length - 1]?.seq !== lastSeq; i++) {
        await new Promise((r) => setTimeout(r, 5))
      }
      expect(snapshots.map((s) => s.seq)).toEqual(
        Array.from({ length: lastSeq - initSeq + 1 }, (_, i) => initSeq + i),
      )
      expect(snapshots[snapshots.length - 1]!.simTimeNs).toBe(40_000_000n)
      expect(await api.sendUart('nope', [65])).toBe(-1)
    } finally {
      await api.dispose()
      api[Comlink.releaseProxy]()
      channel.port1.close()
      channel.port2.close()
    }
  })
})
