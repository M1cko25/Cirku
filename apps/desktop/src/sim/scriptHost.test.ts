import { afterEach, describe, expect, it } from 'vitest'
import { Worker } from 'node:worker_threads'
import { createScriptBehaviour, SCRIPT_STEP_NS } from '@cirku/parts/custom'
import type { PartBehaviourInputs, PartInitContext, PartManifest } from '@cirku/parts'
import { ScriptHost, type ScriptWorkerLauncher } from './scriptHost'

/** Node stand-in for the sim worker's blob launcher: same source, same lockdown, worker thread. */
const nodeLauncher: ScriptWorkerLauncher = ({ source, sab, onError }) => {
  // One line, so line numbers in the source stay the same as in a real worker.
  const shim =
    `const { parentPort } = require('node:worker_threads'); ` +
    `globalThis.self = globalThis; globalThis.postMessage = (m) => parentPort.postMessage(m); ` +
    `parentPort.once('message', (d) => globalThis.onmessage && globalThis.onmessage({ data: d })); `
  const worker = new Worker(shim + source, { eval: true })
  worker.on('error', (e) => onError(e.message))
  worker.unref()
  worker.postMessage({ sab })
  return { terminate: () => void worker.terminate() }
}

const MANIFEST = {
  id: 'custom_t',
  pins: [
    { id: 'SIG', label: 'SIG', type: 'digital' },
    { id: 'OUT', label: 'OUT', type: 'digital' },
    { id: 'AO', label: 'AO', type: 'analog' },
  ],
} as unknown as PartManifest

function ctx(id: string, seed = 7): PartInitContext {
  let a = seed
  return {
    partInstanceId: id,
    partId: 'custom_t',
    manifest: MANIFEST,
    properties: {},
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    forward: [0, 0, 1],
    rng: {
      next: () => (a = (a * 16807) % 2147483647) / 2147483647,
      nextInt: (n) => (a = (a * 16807) % 2147483647) % n,
    },
  }
}

function inputs(ms: number, sigHigh: boolean): PartBehaviourInputs {
  return {
    timeNs: BigInt(ms) * 1_000_000n,
    dtNs: 1_000_000n,
    pins: { SIG: { level: sigHigh ? 'high' : 'low', digital: sigHigh, voltage: sigHigh ? 5 : 0 } },
    environment: {
      temperatureC: 20,
      humidityPct: 50,
      lightLux: 400,
      lightNormalized: 0.4,
      soilMoisture: 0.4,
      soilMoisturePct: 40,
      gasPpm: 400,
      zoneId: 'global',
    },
    world: undefined as never,
    rng: undefined as never,
  }
}

const hosts: ScriptHost[] = []
async function boot(script: string, opts?: ConstructorParameters<typeof ScriptHost>[2]) {
  const host = new ScriptHost([{ partId: 'custom_t', script }], nodeLauncher, opts)
  hosts.push(host)
  const module = createScriptBehaviour('custom_t', host)
  const a = module.create(ctx('a'))
  const b = module.create(ctx('b', 99))
  await host.boot()
  return { host, a, b }
}
afterEach(() => hosts.splice(0).forEach((h) => h.dispose()))

const FOLLOW = `module.exports = { create(ctx) {
  return { step(i) {
    return { pinDrives: { OUT: { mode: i.pins.SIG.digital ? 'output_high' : 'output_low' } }, analogVoltages: { AO: Math.random() } }
  }, reset() {} }
} }`

describe('live behaviour scripts', () => {
  it('runs a script in the sandbox worker and follows its inputs', async () => {
    const { a } = await boot(FOLLOW)
    expect(a.step(inputs(0, true)).pinDrives?.OUT?.mode).toBe('output_high')
    expect(a.step(inputs(5, false)).pinDrives?.OUT?.mode).toBe('output_low')
  })

  it('holds outputs between script steps (SCRIPT_STEP_NS)', async () => {
    const { a } = await boot(FOLLOW)
    a.step(inputs(0, true))
    const held = a.step(inputs(1, false))
    expect(held.pinDrives?.OUT?.mode).toBe('output_high')
    expect(Number(SCRIPT_STEP_NS)).toBeGreaterThan(1_000_000)
  })

  it('is deterministic: same seed gives the same random values on a new run', async () => {
    const run = async () => {
      const { a } = await boot(FOLLOW)
      return [0, 5, 10].map((ms) => a.step(inputs(ms, true)).analogVoltages?.AO)
    }
    const first = await run()
    const second = await run()
    expect(first).toEqual(second)
    expect(new Set(first).size).toBe(3)
  })

  it('reports a throwing script as "Script stopped" with the reason and line', async () => {
    const { a, b } = await boot(`module.exports = { create(ctx) {
  let n = 0
  return { step() {
    n++
    if (n === 2) throw new Error('boom')
    return {}
  } }
} }`)
    expect(a.step(inputs(0, true)).visual).toBeUndefined()
    const out = a.step(inputs(5, true))
    expect(out.visual).toMatchObject({ kind: 'script', status: 'stopped' })
    expect((out.visual as { reason: string }).reason).toContain('boom')
    expect((out.visual as { reason: string }).reason).toContain('(line 5)')
    // the other instance of the same part keeps running
    expect(b.step(inputs(0, true)).visual).toBeUndefined()
    expect(b.step(inputs(5, true)).visual).toMatchObject({ kind: 'script' })
  })

  it('ends a script that runs too long and reports it, without hanging the caller', async () => {
    const { a } = await boot(
      `module.exports = { create() { return { step() { while (true) {} } } } }`,
      {
        stepTimeoutMs: 80,
      },
    )
    const started = Date.now()
    const out = a.step(inputs(0, true))
    expect(Date.now() - started).toBeLessThan(2000)
    expect((out.visual as { reason: string }).reason).toMatch(/took longer/)
  })

  it('has no network, storage, timers or real clock inside the script', async () => {
    const { a } = await boot(`module.exports = { create() { return { step() {
      const seen = [typeof fetch, typeof XMLHttpRequest, typeof WebSocket, typeof self, typeof globalThis, typeof setTimeout, typeof indexedDB, typeof require, typeof process]
      if (seen.some((t) => t !== 'undefined')) throw new Error('visible: ' + seen.join())
      if (Date.now() !== 5) throw new Error('real clock: ' + Date.now())
      return {}
    } } } }`)
    expect(a.step(inputs(5, true)).visual).toBeUndefined()
  })

  it('stops the part when the script has a syntax error or no create()', async () => {
    const bad = await boot(`module.exports = {`, { startTimeoutMs: 1500 })
    expect((bad.a.step(inputs(0, true)).visual as { reason: string }).reason).toBeTruthy()
    const none = await boot(`module.exports = {}`)
    expect((none.a.step(inputs(0, true)).visual as { reason: string }).reason).toContain(
      'create(ctx) is missing',
    )
  })

  it('rejects drives on unknown pins', async () => {
    const { a } = await boot(
      `module.exports = { create() { return { step() { return { pinDrives: { NOPE: { mode: 'output_high' } } } } } } }`,
    )
    expect((a.step(inputs(0, true)).visual as { reason: string }).reason).toContain(
      'unknown pin "NOPE"',
    )
  })
})
