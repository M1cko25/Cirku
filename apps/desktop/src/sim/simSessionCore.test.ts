import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as Comlink from 'comlink'
import { describe, expect, it } from 'vitest'
import { SimSessionCore, SOLVE_EVERY_SLICES } from './simSessionCore'
import { createSimWorkerTarget, type SimRunnerClock, type SimWorkerApi } from './simWorkerApi'
import type { SimSessionConfig, SimSnapshot } from './simTypes'
import {
  pirDht22Config as makeConfig,
  runSnapshots,
  snapshotDigest,
  threeBoardConfig as makeThreeBoardConfig,
} from './fixtures/pirDht22'

const __dirname = dirname(fileURLToPath(import.meta.url))
/** Real Adafruit DHT22 + PIR sketch, prebuilt for the Phase 3 exit gate. */
const PIR_DHT22_HEX = readFileSync(
  join(__dirname, '../../../../packages/emulators/src/fixtures/phase3-pir-dht22-uno.hex'),
  'utf8',
)

function pirDht22Config(seed = 1): SimSessionConfig {
  return makeConfig(PIR_DHT22_HEX, seed)
}

const fixture = (name: string) =>
  readFileSync(join(__dirname, '../../../../packages/emulators/src/fixtures', name), 'utf8')

function threeBoardConfig(seed = 1): SimSessionConfig {
  return makeThreeBoardConfig(
    { uno: PIR_DHT22_HEX, nano: fixture('blink-nano.hex'), mega: fixture('blink-mega2560.hex') },
    seed,
  )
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

  it('gives the same output however the real-time loop chunks the slices (wall-clock independent)', async () => {
    const reference = runCoreDirect()
    for (const seed of [1, 7]) {
      const fake = createFakeClock(seed)
      const target = createSimWorkerTarget(fake.clock)
      const snapshots: SimSnapshot[] = []
      target.subscribe((s) => snapshots.push(s))
      await target.init(pirDht22Config())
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

  it('optimised path (table-decoded AVR loop, reused solves) gives identical snapshots to the old path', () => {
    // Old path = avr8js's stock instruction loop + re-solving the circuit every time (before the
    // sim-speed work). Same seed and inputs -> every snapshot identical: serial bytes and their
    // sim times, LEDs, visuals, pin readings, board LEDs, badges.
    for (const config of [pirDht22Config(3), threeBoardConfig(5)]) {
      const old = runSnapshots(config, { avrCore: 'avr8js', reuseSolve: false })
      const optimised = runSnapshots(config, {})
      expect(optimised.length).toBe(old.length)
      expect(optimised).toEqual(old)
      // The run did something worth comparing.
      expect(old.some((s) => s.uart.length > 0)).toBe(true)
      expect(old.some((s) => s.pinReadings !== undefined && s.seq > 1)).toBe(true)
    }
  }, 120_000)

  it('matches the pre-optimisation code exactly (golden digests of every snapshot)', () => {
    // Computed with `node tools/perf/sim-bench.mjs --digest --baseline <checkout>` on origin/main
    // b9b9037 plus only the ATmega2560 data-space fix (f75d6a5), i.e. before any speed work: stock
    // avr8js loop, old bridge and solve. The optimised code must give the same snapshots.
    // Re-baselined 2026-12-18 (ADR-067): the only change is pinReadings (a sensor's own pin drive, e.g. the PIR OUT, is now in the session solve).
    // Re-baselined 2026-12-22 (ADR-099): the only change is the label of 5 V power pins, "5 V" instead of "HIGH".
    expect(snapshotDigest(runSnapshots(pirDht22Config(3)))).toBe('c8f3c141')
    expect(snapshotDigest(runSnapshots(threeBoardConfig(5)))).toBe('31e0e1b0')
  }, 120_000)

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
