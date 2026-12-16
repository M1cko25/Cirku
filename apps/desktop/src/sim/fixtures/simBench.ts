import type { SupportedMcu } from '@cirku/emulators'
import { partCatalog, type PartManifest } from '@cirku/parts'
import { computeBreadboardContacts } from '@cirku/parts/breadboard'
import { parseProject } from '@cirku/project-format'
import { SimSessionCore, type SimSessionCoreOptions } from '../simSessionCore'
import type { SimSessionConfig } from '../simTypes'
import { pirDht22Config, runSnapshots, snapshotDigest, threeBoardConfig } from './pirDht22'

/** Firmware per board type for `projectSessionConfig`. */
export type BoardFirmware = Readonly<Record<string, { mcu: SupportedMcu; hex: string }>>

/**
 * Session config for a whole project file (like `buildSessionConfig` in the simulation store):
 * every board part whose type is in `firmware` runs that hex (the app compiles a Blink sketch
 * for boards without their own code). Used with the 50-part world project
 * (`tools/perf/make-world-perf-project.mjs`): Uno = perf sketch, Mega and Nano = Blink.
 */
export function projectSessionConfig(
  projectText: string,
  firmware: BoardFirmware,
  seed = 1,
): SimSessionConfig {
  const parsed = parseProject(projectText)
  if (!parsed.ok) throw new Error(`${parsed.error} ${parsed.issues.join('; ')}`)
  const project = parsed.project
  const manifests: PartManifest[] = []
  for (const partId of new Set(project.parts.map((p) => p.partId))) {
    const manifest = partCatalog.get(partId)
    if (manifest) manifests.push(manifest)
  }
  const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
  return {
    seed,
    parts: plain(project.parts),
    wires: plain(project.wires),
    contacts: computeBreadboardContacts(
      project.parts.map((p) => ({
        id: p.id,
        partId: p.partId,
        position: p.transform.position,
        rotation: p.transform.rotation,
      })),
    ),
    manifests,
    boards: project.parts
      .filter((p) => Object.hasOwn(firmware, p.partId))
      .map((p) => ({ id: p.id, partId: p.partId, ...firmware[p.partId]! })),
    customBehaviours: [],
    world: plain({
      environment: project.environment,
      scene: { models: (project.scene.models ?? []).map((m) => ({ ...m, glbBase64: '' })) },
    }),
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
  }
}

export interface SimBenchResult {
  /** Simulated milliseconds stepped in the timed part (after warm-up). */
  simMs: number
  /** Wall milliseconds for the timed part. */
  wallMs: number
  /** Simulated time / wall time for the timed part. */
  ratio: number
  /** Ratio of the first `warmupMs` (boot, JIT warm-up). */
  warmupRatio: number
  /** FNV-1a hash of every serial byte and its sim timestamp, to check that outputs did not change. */
  outputHash: string
  serialBytes: number
}

/**
 * Node benchmark of the simulation worker core (Uno + PIR + DHT22, or a whole project):
 * steps `warmupMs` then `simMs` of simulated time in 16-slice chunks (like the worker's
 * real-time loop) and reports sim time / wall time. Run through `tools/perf/sim-bench.mjs`.
 */
export function runSimBench(
  /** Hex of the 3-part fixture, or firmware per board type with `projectText`. */
  firmware: string | BoardFirmware,
  opts: {
    simMs?: number
    warmupMs?: number
    seed?: number
    now?: () => number
    /** Run this project file instead of the 3-part Uno + PIR + DHT22 fixture. */
    projectText?: string
    /** Core options; `{ avrCore: 'avr8js', reuseSolve: false }` is the pre-optimisation path. */
    core?: SimSessionCoreOptions
  } = {},
): SimBenchResult {
  const simMs = opts.simMs ?? 8000
  const warmupMs = opts.warmupMs ?? 2000
  const now = opts.now ?? (() => performance.now())
  const seed = opts.seed ?? 1
  const core = new SimSessionCore(
    typeof firmware === 'string'
      ? pirDht22Config(firmware, seed)
      : projectSessionConfig(opts.projectText ?? '', firmware, seed),
    opts.core,
  )
  let h = 0x811c9dc5
  let serialBytes = 0
  const drain = () => {
    const snap = core.takeSnapshot()
    for (const chunk of snap.uart) {
      for (let i = 0; i < chunk.bytes.length; i++) {
        serialBytes++
        h = Math.imul(h ^ chunk.bytes[i]!, 0x01000193)
        const t = chunk.timesNs[i]!.toString()
        for (let j = 0; j < t.length; j++) h = Math.imul(h ^ t.charCodeAt(j), 0x01000193)
      }
    }
  }
  const step = (ms: number) => {
    for (let done = 0; done < ms; done += 16) {
      core.stepSlices(Math.min(16, ms - done))
      drain()
    }
  }
  const t0 = now()
  step(warmupMs)
  const t1 = now()
  step(simMs)
  const t2 = now()
  core.dispose()
  return {
    simMs,
    wallMs: t2 - t1,
    ratio: simMs / (t2 - t1),
    warmupRatio: warmupMs / (t1 - t0),
    outputHash: (h >>> 0).toString(16),
    serialBytes,
  }
}

/**
 * Digests of whole-snapshot runs (see `runSnapshots`), for comparing this code with another
 * checkout: `node tools/perf/sim-bench.mjs --digest --baseline <dir>`.
 */
export function goldenDigests(hex: { uno: string; nano: string; mega: string }): {
  pirDht22: string
  threeBoards: string
} {
  return {
    pirDht22: snapshotDigest(runSnapshots(pirDht22Config(hex.uno, 3))),
    threeBoards: snapshotDigest(runSnapshots(threeBoardConfig(hex, 5))),
  }
}
