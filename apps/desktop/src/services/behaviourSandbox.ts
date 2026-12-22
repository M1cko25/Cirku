import { controlScriptValues, type PartControl, type PartControlValue } from '@cirku/parts/sdk'

/**
 * Sandbox for custom part behaviour scripts (step 3.9, 3D Asset Plan 7.3/7.6, ADR-026; live in the
 * simulation since step 7.9, ADR-071).
 *
 * The script runs in a throw-away classic Web Worker built from a Blob (allowed by `worker-src blob:`;
 * no `eval`, so the app CSP stays strict). Before the script runs, the worker removes every network
 * and scripting API (fetch, XHR, WebSocket, importScripts, nested workers, storage…). Workers have
 * no DOM. The main thread terminates the worker after a time limit. `Math.random` is seeded and
 * `Date` / `performance.now` follow the simulated clock, so a run is deterministic.
 *
 * Script contract (CommonJS style, plain JavaScript):
 *
 *   module.exports = {
 *     create(ctx) {            // ctx = { partId, pins: string[], properties }
 *       return {
 *         step(inputs) {       // inputs = { timeMs, dtMs, pins: { [id]: { digital, voltage } }, controls }
 *           return { pinDrives: { OUT: { mode: 'output_high' } }, analogVoltages: { AO: 1.2 } }
 *         },
 *         reset() {},
 *       }
 *     },
 *   }
 */

export const BEHAVIOUR_SANDBOX_TIMEOUT_MS = 1000
export const BEHAVIOUR_SANDBOX_STEPS = 200
export const BEHAVIOUR_SCRIPT_MAX_CHARS = 64 * 1024

/** What a passing script did in the test: pins it read, and the last mode/voltage on pins it drove. */
export interface SandboxSummary {
  readonly reads: readonly string[]
  /** Controls of the part the script read (Custom Controls v1). */
  readonly controls?: readonly string[]
  readonly drives: readonly { readonly pin: string; readonly value: string }[]
}

export type SandboxResult = { ok: true; summary?: SandboxSummary } | { ok: false; message: string }

/** One-line result for the Part Builder ("Passed: drives OUT, reads SIG"). */
export function describeSandboxPass(summary: SandboxSummary | undefined): string {
  const drives = summary?.drives.map((d) => d.pin) ?? []
  const reads = summary?.reads ?? []
  const parts = [
    drives.length ? `drives ${drives.join(', ')}` : '',
    reads.length ? `reads ${reads.join(', ')}` : '',
    summary?.controls?.length ? `uses controls ${summary.controls.join(', ')}` : '',
  ].filter(Boolean)
  return parts.length ? `Passed: ${parts.join(', ')}` : 'Passed: ran without errors'
}

/** Names shadowed as function parameters around the user script (belt and braces). */
export const SHADOWED = [
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'importScripts',
  'Worker',
  'SharedWorker',
  'BroadcastChannel',
  'indexedDB',
  'caches',
  'navigator',
  'location',
  'postMessage',
  'close',
  'self',
  'globalThis',
  'Function',
  'require',
  'process',
]

declare function __cirkuSeed(seed: number): void
declare function __cirkuTime(ms: number): void

/**
 * Runs inside the worker. Must stay self-contained (it is stringified into the worker source):
 * no imports, no closures over module scope.
 */
export function sandboxHarness(
  scope: { postMessage: (msg: unknown) => void },
  exported: unknown,
  pinIds: string[],
  controls: { id: string; start: unknown; worked: unknown }[],
  steps: number,
  lineOffset: number,
  lineCount: number,
): void {
  const fail = (message: string) => scope.postMessage({ ok: false, message })
  const modes = ['output_high', 'output_low', 'input', 'input_pullup']
  const reads = new Set<string>()
  const controlReads = new Set<string>()
  const lastDrive: Record<string, string> = {}
  try {
    const mod = exported as { create?: unknown } | null
    if (!mod || typeof mod.create !== 'function') {
      fail('module.exports.create(ctx) is missing')
      return
    }
    const run = (): string => {
      // Same seed and clock on both runs: seeded Math.random is fine, real time and entropy are not.
      __cirkuSeed(1)
      __cirkuTime(0)
      const create = mod.create as (ctx: unknown) => unknown
      const inst = create({ partId: 'sandbox', pins: pinIds.slice(), properties: {} }) as {
        step?: unknown
        reset?: unknown
      } | null
      if (!inst || typeof inst.step !== 'function') throw new Error('create() must return { step }')
      const trace: unknown[] = []
      for (let i = 0; i < steps; i++) {
        const plain: Record<string, { digital: boolean; voltage: number }> = {}
        for (let p = 0; p < pinIds.length; p++) {
          const high = ((i >> p) & 1) === 1
          plain[pinIds[p]!] = { digital: high, voltage: high ? 5 : 0 }
        }
        const pins = new Proxy(plain, {
          get(target, key) {
            if (typeof key === 'string' && key in target) reads.add(key)
            return (target as Record<string | symbol, unknown>)[key]
          },
        })
        // Work each control once, one after the other, after a stretch with none of them touched.
        const turn = Math.floor(i / Math.max(1, Math.floor(steps / (controls.length + 1)))) - 1
        const values: Record<string, unknown> = {}
        for (let c = 0; c < controls.length; c++) {
          values[controls[c]!.id] = c === turn ? controls[c]!.worked : controls[c]!.start
        }
        const controlInputs = new Proxy(values, {
          get(target, key) {
            if (typeof key === 'string' && key in target) controlReads.add(key)
            return (target as Record<string | symbol, unknown>)[key]
          },
        })
        __cirkuTime(i)
        const out = (inst.step as (inputs: unknown) => unknown)({
          timeMs: i,
          dtMs: 1,
          pins,
          controls: controlInputs,
        }) as {
          pinDrives?: Record<string, { mode?: unknown }>
          analogVoltages?: Record<string, unknown>
        } | null
        if (out === undefined || out === null) {
          trace.push(null)
          continue
        }
        if (typeof out !== 'object') throw new Error('step() must return an object')
        for (const [id, drive] of Object.entries(out.pinDrives ?? {})) {
          if (!pinIds.includes(id)) throw new Error(`step() drives unknown pin "${id}"`)
          if (!drive || !modes.includes(String(drive.mode))) {
            throw new Error(`pin "${id}" has an invalid mode`)
          }
          lastDrive[id] = String(drive.mode)
        }
        for (const [id, v] of Object.entries(out.analogVoltages ?? {})) {
          if (!pinIds.includes(id)) throw new Error(`step() sets a voltage on unknown pin "${id}"`)
          if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 50) {
            throw new Error(`pin "${id}" voltage must be a number between 0 and 50`)
          }
          lastDrive[id] = `${v} V`
        }
        trace.push({ d: out.pinDrives ?? null, a: out.analogVoltages ?? null })
      }
      if (typeof inst.reset === 'function') (inst.reset as () => void)()
      return JSON.stringify(trace)
    }
    const first = run()
    const second = run()
    if (first !== second) {
      fail('the script gives different results on two runs (use no randomness or real time)')
      return
    }
    scope.postMessage({
      ok: true,
      summary: {
        reads: [...reads],
        controls: [...controlReads],
        drives: Object.entries(lastDrive).map(([pin, value]) => ({ pin, value })),
      },
    })
  } catch (err) {
    let message = err instanceof Error ? err.message : String(err)
    // The user's script starts on line `lineOffset + 1` of the worker source.
    const hit = /:(\d+):\d+\)?\s*$/m.exec(err instanceof Error ? String(err.stack ?? '') : '')
    const line = hit ? Number(hit[1]) - lineOffset : 0
    if (line >= 1 && line <= lineCount) message += ` (line ${line})`
    fail(message)
  }
}

/**
 * Lockdown that runs first in every script worker: removes network, storage and timer globals
 * from the whole prototype chain and makes time and randomness deterministic (seeded
 * `Math.random`, simulated `Date` / `performance.now`).
 */
export function buildLockdown(): string {
  const removed = SHADOWED.filter(
    (n) =>
      !['self', 'globalThis', 'postMessage', 'close', 'Function', 'require', 'process'].includes(n),
  )
  return `
var __cirkuRng = null, __cirkuMs = 0;
function __cirkuSeed(seed) {
  var a = seed >>> 0;
  __cirkuRng = function () {
    a = (a + 0x6D2B79F5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function __cirkuTime(ms) { __cirkuMs = ms; }
(function () {
  var names = ${JSON.stringify(removed)};
  names = names.concat(['WebTransport', 'RTCPeerConnection', 'Request', 'Response', 'Headers', 'FileReader', 'FileReaderSync', 'OffscreenCanvas', 'CacheStorage', 'IDBFactory', 'requestAnimationFrame', 'setInterval', 'setTimeout', 'setImmediate', 'queueMicrotask']);
  var o = self;
  while (o) {
    for (var i = 0; i < names.length; i++) {
      try { if (Object.prototype.hasOwnProperty.call(o, names[i])) delete o[names[i]]; } catch (e) {}
      try { if (Object.prototype.hasOwnProperty.call(o, names[i])) Object.defineProperty(o, names[i], { value: undefined, configurable: false, writable: false }); } catch (e) {}
    }
    o = Object.getPrototypeOf(o);
  }
  try { Math.random = function () { return __cirkuRng ? __cirkuRng() : 0; }; } catch (e) {}
  try {
    var RealDate = Date;
    self.Date = new Proxy(RealDate, {
      construct: function (t, args) { return args.length ? new (Function.prototype.bind.apply(t, [null].concat(args)))() : new t(__cirkuMs); },
      apply: function (t) { return new t(__cirkuMs).toString(); },
      get: function (t, k) { return k === 'now' ? function () { return __cirkuMs; } : t[k]; },
    });
  } catch (e) {}
  try { if (typeof performance !== 'undefined') performance.now = function () { return __cirkuMs; }; } catch (e) {}
})();`
}

/** Opening of the strict-mode function that shadows the dangerous globals around a user script. */
export function userScriptHead(): string {
  return `(function (module, exports, ${SHADOWED.join(', ')}) {\n"use strict";\n`
}

/** Each control's value at rest and once someone works it, as the script reads them. */
export function sandboxControls(
  controls: readonly PartControl[],
): { id: string; start: PartControlValue; worked: PartControlValue }[] {
  const start = controlScriptValues(controls, {})
  return controls.map((c) => {
    let worked: PartControlValue
    switch (c.kind) {
      case 'button':
        worked = true
        break
      case 'switch':
        worked = !c.start
        break
      case 'slider':
      case 'number':
        worked = c.start === c.max ? c.min : c.max
        break
      case 'text':
        worked = 'test'.slice(0, c.maxLength)
        break
      case 'tap':
        worked = c.objects[0]?.value ?? null
        break
    }
    return { id: c.id, start: start[c.id] ?? null, worked }
  })
}

/** Build the classic-worker source for the Part Builder test; `lineOffset` maps stack lines to script lines. */
export function buildSandboxWorkerSourceWithMeta(
  script: string,
  pinIds: readonly string[],
  controls: readonly PartControl[] = [],
): { source: string; lineOffset: number } {
  const post = 'var __post = self.postMessage.bind(self);'
  const head = `${post}\n${buildLockdown()}\ntry {\nvar __m = { exports: {} };\n${userScriptHead()}`
  const lineOffset = head.split('\n').length - 1
  const lineCount = script.split('\n').length
  const harness = `(${sandboxHarness.toString()})({ postMessage: __post }, __m.exports, ${JSON.stringify([...pinIds])}, ${JSON.stringify(sandboxControls(controls))}, ${BEHAVIOUR_SANDBOX_STEPS}, ${lineOffset}, ${lineCount});`
  const source = `${head}${script}\n})(__m, __m.exports);\n${harness}\n} catch (e) { __post({ ok: false, message: (e && e.message) ? e.message : String(e) }); }\n`
  return { source, lineOffset }
}

/** Build the classic-worker source: lock down globals, load the script, run the harness. */
export function buildSandboxWorkerSource(
  script: string,
  pinIds: readonly string[],
  controls: readonly PartControl[] = [],
): string {
  return buildSandboxWorkerSourceWithMeta(script, pinIds, controls).source
}

/** Run the sandbox test for a behaviour script. Resolves (never rejects). */
export function testBehaviourScript(
  script: string,
  pinIds: readonly string[],
  controls: readonly PartControl[] = [],
  timeoutMs = BEHAVIOUR_SANDBOX_TIMEOUT_MS,
): Promise<SandboxResult> {
  if (script.length > BEHAVIOUR_SCRIPT_MAX_CHARS) {
    return Promise.resolve({ ok: false, message: 'the script is larger than 64 KB' })
  }
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || !URL.createObjectURL) {
    return Promise.resolve({ ok: false, message: 'scripts can only be tested in the app' })
  }
  const built = buildSandboxWorkerSourceWithMeta(script, pinIds, controls)
  const url = URL.createObjectURL(new Blob([built.source], { type: 'text/javascript' }))
  return new Promise((resolve) => {
    let settled = false
    const worker = new Worker(url)
    const finish = (result: SandboxResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      worker.terminate()
      URL.revokeObjectURL(url)
      resolve(result)
    }
    const timer = setTimeout(
      () => finish({ ok: false, message: `took longer than ${timeoutMs / 1000} s` }),
      timeoutMs,
    )
    worker.onmessage = (ev: MessageEvent<SandboxResult>) => {
      const data = ev.data
      finish(
        data && data.ok === true
          ? { ok: true, summary: data.summary }
          : {
              ok: false,
              message: String((data as { message?: unknown })?.message ?? 'unknown error'),
            },
      )
    }
    worker.onerror = (ev) => {
      ev.preventDefault()
      const line = ev.lineno - built.lineOffset
      finish({
        ok: false,
        message: `${ev.message || 'the script has a syntax error'}${line >= 1 ? ` (line ${line})` : ''}`,
      })
    }
  })
}
