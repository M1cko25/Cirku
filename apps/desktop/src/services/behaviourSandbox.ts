/**
 * Sandbox test for custom part behaviour scripts (step 3.9, 3D Asset Plan 7.3/7.6, ADR-025).
 *
 * The script runs in a throw-away classic Web Worker built from a Blob (allowed by `worker-src blob:`;
 * no `eval`, so the app CSP stays strict). Before the script runs, the worker removes every network
 * and scripting API (fetch, XHR, WebSocket, importScripts, nested workers, storage…). Workers have
 * no DOM. The main thread terminates the worker after a time limit.
 *
 * Script contract (CommonJS style, plain JavaScript):
 *
 *   module.exports = {
 *     create(ctx) {            // ctx = { partId, pins: string[], properties }
 *       return {
 *         step(inputs) {       // inputs = { timeMs, pins: { [id]: { digital, voltage } } }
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

export type SandboxResult = { ok: true } | { ok: false; message: string }

/** Names shadowed as function parameters around the user script (belt and braces). */
const SHADOWED = [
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
]

/**
 * Runs inside the worker. Must stay self-contained (it is stringified into the worker source):
 * no imports, no closures over module scope.
 */
export function sandboxHarness(
  scope: { postMessage: (msg: unknown) => void },
  exported: unknown,
  pinIds: string[],
  steps: number,
): void {
  const fail = (message: string) => scope.postMessage({ ok: false, message })
  const modes = ['output_high', 'output_low', 'input', 'input_pullup']
  try {
    const mod = exported as { create?: unknown } | null
    if (!mod || typeof mod.create !== 'function') {
      fail('module.exports.create(ctx) is missing')
      return
    }
    const run = (): string => {
      const create = mod.create as (ctx: unknown) => unknown
      const inst = create({ partId: 'sandbox', pins: pinIds.slice(), properties: {} }) as {
        step?: unknown
        reset?: unknown
      } | null
      if (!inst || typeof inst.step !== 'function') throw new Error('create() must return { step }')
      const trace: unknown[] = []
      for (let i = 0; i < steps; i++) {
        const pins: Record<string, { digital: boolean; voltage: number }> = {}
        for (let p = 0; p < pinIds.length; p++) {
          const high = ((i >> p) & 1) === 1
          pins[pinIds[p]!] = { digital: high, voltage: high ? 5 : 0 }
        }
        const out = (inst.step as (inputs: unknown) => unknown)({ timeMs: i, pins }) as {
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
        }
        for (const [id, v] of Object.entries(out.analogVoltages ?? {})) {
          if (!pinIds.includes(id)) throw new Error(`step() sets a voltage on unknown pin "${id}"`)
          if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 50) {
            throw new Error(`pin "${id}" voltage must be a number between 0 and 50`)
          }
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
    scope.postMessage({ ok: true })
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err))
  }
}

/** Build the classic-worker source: lock down globals, load the script, run the harness. */
export function buildSandboxWorkerSource(script: string, pinIds: readonly string[]): string {
  const lockdown = `
(function () {
  var names = ${JSON.stringify(SHADOWED.filter((n) => !['self', 'globalThis', 'postMessage', 'close', 'Function'].includes(n)))};
  names = names.concat(['WebTransport', 'RTCPeerConnection', 'Request', 'Response', 'Headers', 'FileReader', 'FileReaderSync', 'OffscreenCanvas', 'CacheStorage', 'IDBFactory', 'requestAnimationFrame', 'setInterval', 'setTimeout']);
  var o = self;
  while (o) {
    for (var i = 0; i < names.length; i++) {
      try { if (Object.prototype.hasOwnProperty.call(o, names[i])) delete o[names[i]]; } catch (e) {}
      try { if (Object.prototype.hasOwnProperty.call(o, names[i])) Object.defineProperty(o, names[i], { value: undefined, configurable: false, writable: false }); } catch (e) {}
    }
    o = Object.getPrototypeOf(o);
  }
})();`
  const post = 'var __post = self.postMessage.bind(self);'
  const wrapped = `var __m = { exports: {} };
(function (module, exports, ${SHADOWED.join(', ')}) {
"use strict";
${script}
})(__m, __m.exports);`
  const harness = `(${sandboxHarness.toString()})({ postMessage: __post }, __m.exports, ${JSON.stringify([...pinIds])}, ${BEHAVIOUR_SANDBOX_STEPS});`
  return `${post}\n${lockdown}\ntry {\n${wrapped}\n${harness}\n} catch (e) { __post({ ok: false, message: (e && e.message) ? e.message : String(e) }); }\n`
}

/** Run the sandbox test for a behaviour script. Resolves (never rejects). */
export function testBehaviourScript(
  script: string,
  pinIds: readonly string[],
  timeoutMs = BEHAVIOUR_SANDBOX_TIMEOUT_MS,
): Promise<SandboxResult> {
  if (script.length > BEHAVIOUR_SCRIPT_MAX_CHARS) {
    return Promise.resolve({ ok: false, message: 'the script is larger than 64 KB' })
  }
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || !URL.createObjectURL) {
    return Promise.resolve({ ok: false, message: 'scripts can only be tested in the app' })
  }
  const url = URL.createObjectURL(
    new Blob([buildSandboxWorkerSource(script, pinIds)], { type: 'text/javascript' }),
  )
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
          ? { ok: true }
          : {
              ok: false,
              message: String((data as { message?: unknown })?.message ?? 'unknown error'),
            },
      )
    }
    worker.onerror = (ev) => {
      ev.preventDefault()
      finish({ ok: false, message: ev.message || 'the script has a syntax error' })
    }
  })
}
