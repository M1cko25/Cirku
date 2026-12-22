import { GuestChannelHost, createGuestChannelBuffer } from '@cirku/emulators'
import type {
  ScriptHandle,
  ScriptInstanceInit,
  ScriptRunner,
  ScriptStepInput,
  ScriptStepOutput,
} from '@cirku/parts/custom'
import {
  buildLockdown,
  userScriptHead,
  BEHAVIOUR_SCRIPT_MAX_CHARS,
} from '../services/behaviourSandbox'

/**
 * Runs custom part behaviour scripts live in the simulation (step 7.9, ADR-071).
 *
 * One locked-down worker per script part type (same lockdown as the Part Builder test: no network,
 * storage or DOM, seeded `Math.random`, simulated clock; no string `eval`). The sim worker talks to
 * it in lockstep over a SharedArrayBuffer (the guest channel of ADR-045): exactly one side runs, the
 * script gets a wall-time limit per step, and a script that throws or hangs stops only its own part.
 */

export interface ScriptWorkerInit {
  readonly source: string
  readonly sab: SharedArrayBuffer
  readonly onError: (message: string) => void
}
export type ScriptWorkerLauncher = (init: ScriptWorkerInit) => { terminate(): void }

/** Wall-time limit for one script step (and for `create`). */
export const SCRIPT_STEP_TIMEOUT_MS = 100
const SCRIPT_START_TIMEOUT_MS = 5000

declare function __cirkuSeed(seed: number): void
declare function __cirkuTime(ms: number): void
declare let __cirkuRng: unknown

/**
 * Runs inside the worker (stringified: self-contained, no imports). Loads the exports, then serves
 * `create` / `step` / `reset` commands from the host until the worker is terminated.
 */
export function scriptWorkerMain(
  scope: { onmessage: ((e: { data: { sab: SharedArrayBuffer } }) => void) | null },
  load: () => { exports: unknown; error: string | null },
  lineOffset: number,
  lineCount: number,
): void {
  scope.onmessage = (e) => {
    scope.onmessage = null
    const i32 = new Int32Array(e.data.sab, 0, 4)
    const sab = e.data.sab
    const enc = new TextEncoder()
    const dec = new TextDecoder()
    const call = (msg: unknown): Record<string, unknown> => {
      const data = enc.encode(JSON.stringify(msg))
      new Uint8Array(sab, 16, data.length).set(data)
      i32[1] = data.length
      Atomics.store(i32, 0, 1)
      Atomics.notify(i32, 0)
      while (Atomics.load(i32, 0) === 1) Atomics.wait(i32, 0, 1)
      const bytes = new Uint8Array(i32[1]!)
      bytes.set(new Uint8Array(sab, 16, i32[1]))
      return JSON.parse(dec.decode(bytes)) as Record<string, unknown>
    }
    const failure = (err: unknown): { error: string } => {
      let message = err instanceof Error ? err.message : String(err)
      const hit = /:(\d+):\d+\)?\s*$/m.exec(err instanceof Error ? String(err.stack ?? '') : '')
      const line = hit ? Number(hit[1]) - lineOffset : 0
      if (line >= 1 && line <= lineCount) message += ` (line ${line})`
      return { error: message }
    }
    const loaded = load()
    const mod = loaded.exports as { create?: unknown } | null
    const loadError =
      loaded.error ??
      (!mod || typeof mod.create !== 'function' ? 'module.exports.create(ctx) is missing' : null)
    type Inst = {
      inst: { step: (i: unknown) => unknown; reset?: () => void }
      pins: string[]
      seed: number
      rng: unknown
    }
    const insts: Record<string, Inst> = {}
    const modes = ['output_high', 'output_low', 'input', 'input_pullup']
    let cmd = call({ op: 'ready', error: loadError })
    for (;;) {
      let res: Record<string, unknown> = {}
      try {
        if (loadError) throw new Error(loadError)
        const key = String(cmd.key)
        if (cmd.op === 'create') {
          const ctx = cmd.ctx as { pins: string[] }
          __cirkuSeed(cmd.seed as number)
          __cirkuTime(0)
          const rng = __cirkuRng
          const inst = (mod!.create as (c: unknown) => Inst['inst'])(ctx)
          if (!inst || typeof inst.step !== 'function')
            throw new Error('create() must return { step }')
          insts[key] = { inst, pins: ctx.pins, seed: cmd.seed as number, rng }
        } else if (cmd.op === 'reset') {
          const it = insts[key]!
          __cirkuSeed(it.seed)
          it.rng = __cirkuRng
          __cirkuTime(0)
          if (typeof it.inst.reset === 'function') it.inst.reset()
        } else if (cmd.op === 'step') {
          const it = insts[key]!
          __cirkuRng = it.rng
          __cirkuTime(cmd.input ? (cmd.input as { timeMs: number }).timeMs : 0)
          const out = it.inst.step(cmd.input) as {
            pinDrives?: Record<string, { mode?: unknown }>
            analogVoltages?: Record<string, unknown>
          } | null
          if (out !== undefined && out !== null) {
            if (typeof out !== 'object') throw new Error('step() must return an object')
            for (const [id, drive] of Object.entries(out.pinDrives ?? {})) {
              if (!it.pins.includes(id)) throw new Error(`step() drives unknown pin "${id}"`)
              if (!drive || !modes.includes(String(drive.mode))) {
                throw new Error(`pin "${id}" has an invalid mode`)
              }
            }
            for (const [id, v] of Object.entries(out.analogVoltages ?? {})) {
              if (!it.pins.includes(id))
                throw new Error(`step() sets a voltage on unknown pin "${id}"`)
              if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 50) {
                throw new Error(`pin "${id}" voltage must be a number between 0 and 50`)
              }
            }
            res = {
              out: { pinDrives: out.pinDrives ?? null, analogVoltages: out.analogVoltages ?? null },
            }
          }
        }
      } catch (err) {
        res = failure(err)
      }
      cmd = call(res)
    }
  }
}

/** Source of the live script worker for one script part type. */
export function buildLiveWorkerSource(script: string): string {
  const head = `${buildLockdown()}\nvar __mod = { exports: {} }, __loadError = null;\ntry {\n${userScriptHead()}`
  const lineOffset = head.split('\n').length - 1
  const lineCount = script.split('\n').length
  return (
    `${head}${script}\n})(__mod, __mod.exports);\n} catch (e) { __loadError = (e && e.message) ? e.message : String(e); }\n` +
    `(${scriptWorkerMain.toString()})(self, function () { return { exports: __mod.exports, error: __loadError }; }, ${lineOffset}, ${lineCount});\n`
  )
}

interface WorkerEntry {
  readonly partId: string
  readonly source: string
  host: GuestChannelHost | null
  proc: { terminate(): void } | null
  startError: string | null
  /** Set once the worker timed out or failed to start: every instance of the part is stopped. */
  dead: string | null
  readonly creates: { key: string; msg: Record<string, unknown>; failed: string | null }[]
}

export interface ScriptHostOptions {
  readonly stepTimeoutMs?: number
  readonly startTimeoutMs?: number
}

/**
 * The `ScriptRunner` the sim session hands to `registerCustomPartBehaviours`. `create()` only queues
 * the instance; `boot()` (awaited with the guest boards) starts the workers and creates the
 * instances, because a browser cannot start a worker from a thread blocked in `Atomics.wait`.
 */
export class ScriptHost implements ScriptRunner {
  readonly #entries = new Map<string, WorkerEntry>()
  readonly #launcher: ScriptWorkerLauncher
  readonly #stepTimeoutMs: number
  readonly #startTimeoutMs: number

  constructor(
    scripts: Iterable<{ partId: string; script: string }>,
    launcher: ScriptWorkerLauncher,
    options: ScriptHostOptions = {},
  ) {
    this.#launcher = launcher
    this.#stepTimeoutMs = options.stepTimeoutMs ?? SCRIPT_STEP_TIMEOUT_MS
    this.#startTimeoutMs = options.startTimeoutMs ?? SCRIPT_START_TIMEOUT_MS
    for (const s of scripts) {
      const tooBig = s.script.length > BEHAVIOUR_SCRIPT_MAX_CHARS
      this.#entries.set(s.partId, {
        partId: s.partId,
        source: tooBig ? '' : buildLiveWorkerSource(s.script),
        host: null,
        proc: null,
        startError: null,
        dead: tooBig ? 'the script is larger than 64 KB' : null,
        creates: [],
      })
    }
  }

  get hasScripts(): boolean {
    return this.#entries.size > 0
  }

  create(init: ScriptInstanceInit): ScriptHandle {
    const entry = this.#entries.get(init.partId)
    if (!entry) throw new Error('this part has no script')
    const key = init.partInstanceId
    const record = {
      key,
      msg: {
        op: 'create',
        key,
        seed: init.seed,
        ctx: { partId: init.partId, pins: init.pins.slice(), properties: init.properties },
      },
      failed: null as string | null,
    }
    entry.creates.push(record)
    return {
      step: (input) => this.#step(entry, record, input),
      reset: () => {
        record.failed = null
        if (!entry.host && !entry.dead) return
        const res = this.#send(entry, { op: 'reset', key })
        if (res.error) {
          record.failed = String(res.error)
          throw new Error(record.failed)
        }
      },
    }
  }

  /** Start every worker and create the queued instances. Never rejects: failures stop the part. */
  async boot(): Promise<void> {
    await Promise.all([...this.#entries.values()].map((e) => this.#bootEntry(e)))
  }

  dispose(): void {
    for (const e of this.#entries.values()) {
      e.proc?.terminate()
      e.proc = null
      e.dead ??= 'the simulation ended'
    }
  }

  async #bootEntry(entry: WorkerEntry): Promise<void> {
    if (entry.dead) return
    const sab = createGuestChannelBuffer(1 << 18)
    const host = new GuestChannelHost(sab)
    entry.host = host
    try {
      entry.proc = this.#launcher({
        source: entry.source,
        sab,
        onError: (m) => (entry.startError = m),
      })
    } catch (err) {
      entry.dead = err instanceof Error ? err.message : String(err)
      return
    }
    const started = await host.waitRequestAsync(this.#startTimeoutMs)
    if (!started) {
      this.#kill(entry, entry.startError ?? 'the script did not start (syntax error?)')
      return
    }
    const ready = host.waitRequest(this.#startTimeoutMs)
    if (!ready || ready.error) {
      this.#kill(entry, String(ready?.error ?? 'the script did not start'))
      return
    }
    for (const c of entry.creates) {
      const res = this.#send(entry, c.msg)
      if (res.error) c.failed = String(res.error)
    }
  }

  #kill(entry: WorkerEntry, reason: string): void {
    entry.dead = reason
    entry.proc?.terminate()
    entry.proc = null
  }

  /** One command, one answer, with the wall-time limit; a timeout kills the part type's worker. */
  #send(entry: WorkerEntry, cmd: Record<string, unknown>): Record<string, unknown> {
    if (entry.dead || !entry.host) return { error: entry.dead ?? 'the script is not running' }
    entry.host.reply(cmd)
    const res = entry.host.waitRequest(this.#stepTimeoutMs)
    if (!res) {
      this.#kill(entry, `took longer than ${this.#stepTimeoutMs} ms in one step`)
      return { error: entry.dead }
    }
    return res
  }

  #step(
    entry: WorkerEntry,
    record: { key: string; failed: string | null },
    input: ScriptStepInput,
  ): ScriptStepOutput {
    if (record.failed) throw new Error(record.failed)
    // The session evaluates every part once at t = 0, before `boot()` started the workers.
    if (!entry.host && !entry.dead) return {}
    const res = this.#send(entry, { op: 'step', key: record.key, input })
    if (res.error) {
      record.failed = String(res.error)
      throw new Error(record.failed)
    }
    return (res.out as ScriptStepOutput | undefined) ?? {}
  }
}
