// @vitest-environment node
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Server } from 'node:http'
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import type { RealNetTransport } from '@cirku/emulators'
import type { WaterState } from '@cirku/sim-core'
import { partCatalog } from '@cirku/parts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getTemplate } from '@/services/templates'
import { getProjectBreadboardContacts } from '@/services/wireService'
import { SimSessionCore } from './simSessionCore'
import type { SimSessionConfig } from './simTypes'

/*
 * Phase 8 exit gate, headless (8.7): the Plant monitor template's real firmware posts readings to
 * the sample server (examples/plant-monitor/plant-server.mjs) on a local port through the
 * real-internet bridge; the server's "Water now" turns the simulated pump on and the
 * water goes from the tank to the plant pot. No real internet: the transport is Node's fetch against 127.0.0.1.
 */

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '../../../..')
const wasm = new Uint8Array(
  readFileSync(join(ROOT, 'packages/emulators/src/fixtures/templates/plant-monitor.wasm')),
)

let server: Server
let port = 0

beforeAll(async () => {
  const mod = (await import(join(ROOT, 'examples/plant-monitor/plant-server.mjs'))) as {
    start(port: number): Promise<Server>
  }
  server = await mod.start(0)
  port = (server.address() as AddressInfo).port
})
afterAll(() => server?.close())

/** The sketch calls localhost:3000; the test server listens on a free port. */
function fetchTransport(log: string[]): RealNetTransport {
  return {
    async http(_station, req) {
      const url = req.url.replace('localhost:3000', `127.0.0.1:${port}`)
      const start = Date.now()
      log.push(`${req.method} ${req.url}`)
      try {
        const res = await fetch(url, {
          method: req.method,
          headers: req.headers,
          body: req.method === 'GET' ? undefined : req.body,
          signal: AbortSignal.timeout(req.timeoutMs),
        })
        return {
          ok: true,
          status: res.status,
          headers: Object.fromEntries(res.headers),
          body: await res.text(),
          elapsedMs: Date.now() - start,
        }
      } catch (err) {
        return { ok: false, error: String(err), elapsedMs: Date.now() - start }
      }
    },
    mqttOpen() {
      throw new Error('MQTT_HOST is empty in the template')
    },
  }
}

describe('plant monitor through the real-internet bridge (Phase 8 exit gate)', () => {
  it('posts readings to a local server and waters when the server says so', async () => {
    const doc = getTemplate('plant-monitor')!.build({
      id: 'tpl-plant',
      now: '2026-12-20T00:00:00.000Z',
    })
    expect(doc.realNetwork?.enabled).toBe(false)
    const manifests = [...new Set(doc.parts.map((p) => p.partId))]
      .map((id) => partCatalog.get(id))
      .filter((m) => m !== undefined)
    const calls: string[] = []
    const cfg = {
      seed: 7,
      parts: doc.parts,
      wires: doc.wires,
      contacts: getProjectBreadboardContacts(doc.parts),
      manifests,
      boards: [{ id: 'esp-1', partId: 'esp32_devkit_v1', mcu: 'esp32-hal', hex: '', wasm }],
      customBehaviours: [],
      world: { environment: doc.environment, scene: doc.scene, parts: doc.parts },
      pressedButtons: [],
      potRatios: {},
      benchSupplies: {},
      realNetwork: { ...doc.realNetwork!, enabled: true },
      sensorCurves: doc.sensorCurves,
    } as unknown as SimSessionConfig
    const core = new SimSessionCore(cfg, {
      guestLauncher: createNodeGuestLauncher(),
      realNetTransport: fetchTransport(calls),
    })
    await core.bootGuests()
    let serial = ''
    let water: WaterState | undefined
    let visuals: Record<string, { speed?: number; energized?: boolean }> = {}
    const run = async (ms: number) => {
      for (let i = 0; i < ms / 50; i++) {
        core.stepSlices(50)
        // Let the bridge's HTTP answers come in between slices, as the worker's event loop does.
        await new Promise((r) => setTimeout(r, 2))
        const snap = core.takeSnapshot()
        if (snap.visuals) visuals = snap.visuals as typeof visuals
        if (snap.water) water = snap.water
        for (const u of snap.uart) serial += String.fromCharCode(...u.bytes)
      }
    }
    const state = async () =>
      (await (await fetch(`http://127.0.0.1:${port}/api/state`)).json()) as {
        latest: { soil: number; temperature: number | null; pump: boolean } | null
        command: string
      }
    try {
      await run(5000)
      expect(calls.some((c) => c === 'POST http://localhost:3000/api/readings')).toBe(true)
      const first = await state()
      expect(first.latest).not.toBeNull()
      expect(first.latest!.soil).toBeGreaterThan(30)
      expect(first.latest!.soil).toBeLessThan(45)
      // The DHT22 follows its day/night curve (22-33 °C).
      expect(first.latest!.temperature).toBeGreaterThanOrEqual(21.5)
      expect(first.latest!.temperature).toBeLessThanOrEqual(33.5)
      expect(serial).toContain('POST 200')

      // Real calls are in the packet log, marked real.
      const real = core.network!.net.packetLog().filter((p) => p.detail?.real)
      expect(real.some((p) => p.summary.startsWith('200 POST localhost'))).toBe(true)

      // "Water now" on the web page: the next answer says pump on.
      await fetch(`http://127.0.0.1:${port}/api/pump`, {
        method: 'POST',
        body: JSON.stringify({ pump: 'water' }),
      })
      await run(4000)
      expect(serial).toContain('command: on')
      expect(serial).toContain('pump ON')
      expect(visuals['relay-1']?.energized).toBe(true)
      expect(visuals['pump-1']?.speed ?? 0).toBeGreaterThan(0.2)
      const after = (await state()).latest!
      expect(after.pump).toBe(true)
      // The tank goes down, the soil gets wet and the sensor sees it.
      expect(water!.items['tank-1']!.litres).toBeLessThan(1.49)
      expect(water!.items['pot-1']!.soilMoisturePct).toBeGreaterThan(41)
      expect(after.soil).toBeGreaterThan(first.latest!.soil)
    } finally {
      core.dispose()
    }
  }, 60_000)
})
