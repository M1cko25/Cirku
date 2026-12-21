// @vitest-environment node
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findMountOffer, mountedTransform } from '@cirku/parts/mounting'
import { partCatalog } from '@cirku/parts'
import { IDENTITY_TRANSFORM, type PartInstance } from '@cirku/project-format'
import { httpRequest, type HttpResult } from '@cirku/sim-core'
import { afterEach, describe, expect, it } from 'vitest'
import { SimSessionCore, WIFI_ROUTER_PART_ID } from './simSessionCore'
import type { SimSessionConfig, SimSnapshot } from './simTypes'

/*
 * 9.12 through the session core the sim worker runs: an Uno with an Ethernet shield mounted on it
 * and a router. The shield's W5100 gets a lease, the sketch serves a page, the Network panel's data
 * lists the shield with its MAC and IP.
 */

const __dirname = dirname(fileURLToPath(import.meta.url))
const FIXTURES = join(__dirname, '../../../../packages/emulators/src/fixtures')
const hex = (name: string) => readFileSync(join(FIXTURES, `${name}.hex`), 'utf8')

function part(id: string, partId: string, extra: Partial<PartInstance> = {}): PartInstance {
  return {
    id,
    partId,
    name: id,
    transform: { ...IDENTITY_TRANSFORM },
    properties: {},
    pinLabels: {},
    ...extra,
  } as PartInstance
}

function config(sketch: string): SimSessionConfig {
  const offer = findMountOffer('uno', 'arduino_r3', partCatalog)!
  const shield = part('eth-1', 'shield_ethernet', {
    transform: mountedTransform({ transform: IDENTITY_TRANSFORM }, offer),
    mount: { hostId: 'uno-1', header: 'arduino_r3' },
  })
  const parts = [
    part('uno-1', 'uno'),
    shield,
    part('router-1', WIFI_ROUTER_PART_ID, { properties: { ssid: 'Home' } }),
  ]
  const manifests = [...new Set(parts.map((p) => p.partId))]
    .map((id) => partCatalog.get(id))
    .filter((m) => m !== undefined)
  return {
    seed: 3,
    parts,
    wires: [],
    contacts: [],
    manifests,
    boards: [{ id: 'uno-1', partId: 'uno', mcu: 'atmega328p', hex: hex(sketch) }],
    customBehaviours: [],
    world: {
      environment: { temperatureC: 22, humidityPct: 50, lightLux: 300 },
      scene: { models: [] },
    },
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
  } as unknown as SimSessionConfig
}

const cores: SimSessionCore[] = []
afterEach(() => {
  for (const c of cores.splice(0)) c.dispose()
})

describe('Ethernet shield in a session (9.12)', () => {
  it('serves a page to an HTTP client and lists the shield with MAC and IP', () => {
    const core = new SimSessionCore(config('ethernet-webserver-uno'), {})
    cores.push(core)
    let network: SimSnapshot['network']
    let serial = ''
    const run = (ms: number) => {
      for (let i = 0; i < ms / 100; i++) {
        core.stepSlices(100)
        const snap = core.takeSnapshot()
        if (snap.network) network = snap.network
        for (const u of snap.uart) serial += String.fromCharCode(...u.bytes)
      }
    }
    run(3000)
    expect(serial).toMatch(/IP 192\.168\.\d+\.\d+/)
    const station = network?.stations.find((s) => s.id === 'eth-1')
    expect(station).toMatchObject({
      status: 'connected',
      wired: true,
      mac: 'de:ad:be:ef:fe:ed',
    })
    expect(station?.ip).toMatch(/^192\.168\./)

    let result: HttpResult | null = null
    httpRequest(
      core.network!.net,
      'api.cirku.local',
      { method: 'GET', url: `http://${station!.ip}/` },
      (r) => {
        result = r
      },
    )
    run(500)
    const res = result as HttpResult | null
    expect(res?.ok).toBe(true)
    if (res?.ok) expect(res.response.body).toContain('Hello from Cirku')
  }, 120_000)

  it('a sketch publishes on MQTT with PubSubClient over the shield', () => {
    const core = new SimSessionCore(config('ethernet-mqtt-uno'), {})
    cores.push(core)
    for (let i = 0; i < 40; i++) core.stepSlices(100)
    const topic = core.network!.broker.topics().find((t) => t.topic === 'cirku/ethernet/hello')
    expect(topic && new TextDecoder().decode(topic.payload)).toBe('hi from uno')
  }, 120_000)
})
