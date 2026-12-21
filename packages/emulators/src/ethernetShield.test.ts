import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  HttpMockServer,
  MqttBroker,
  NetworkModel,
  SimScheduler,
  httpRequest,
  type HttpResult,
} from '@cirku/sim-core'
import { AvrEmulator, EthernetShieldNet, W5100, createAvrSimDevice } from './index'

const __dirname = dirname(fileURLToPath(import.meta.url))

function fixture(name: string): string {
  return readFileSync(join(__dirname, 'fixtures', `${name}.hex`), 'utf8')
}

/** An Uno with an Ethernet shield (W5100 on SPI, CS D10) on a router, a broker and an HTTP mock. */
function rig(hexName: string, options: { router?: boolean } = {}) {
  const sched = new SimScheduler({ seed: 1 })
  const net = new NetworkModel({ seed: 1 })
  const broker = new MqttBroker(net)
  const http = new HttpMockServer(net)
  if (options.router !== false) {
    net.upsertAccessPoint({ id: 'router', ssid: 'Cirku', position: [0, 0, 0] })
  }
  net.addHost('pc', '10.77.0.9')
  sched.registerDevice(net)
  sched.registerDevice(broker)
  const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno' })
  emu.loadHex(fixture(hexName))
  const chip = new W5100()
  net.addStation({ id: 'eth', position: [0, 0, 0], wired: true })
  const shield = new EthernetShieldNet({ net, stationId: 'eth', chip })
  emu.registerSpiSlave({
    csPin: 'D10',
    select: () => chip.select(),
    deselect: () => chip.deselect(),
    transfer: (b) => chip.transfer(b),
    reset: () => chip.reset(),
  })
  let serial = ''
  sched.bus.on('uart:tx', (ev) => {
    serial += String.fromCharCode(ev.byte)
  })
  sched.registerDevice(createAvrSimDevice(emu))
  return {
    sched,
    net,
    broker,
    http,
    chip,
    shield,
    emu,
    serial: () => serial,
    run: (ms: number) => sched.runForSync(BigInt(ms) * 1_000_000n),
  }
}

describe('Ethernet shield (W5100 on the Uno)', () => {
  it('the web-server sketch gets a DHCP lease and answers an HTTP client', () => {
    const r = rig('ethernet-webserver-uno')
    // The library waits 560 ms for the chip, then DHCP takes a few round trips.
    r.run(2500)
    expect(r.serial()).toMatch(/IP 192\.168\.\d+\.\d+/)
    const info = r.net.station('eth')
    expect(info.status).toBe('connected')
    expect(info.wired).toBe(true)
    expect(info.ip).toMatch(/^192\.168\./)
    expect(r.chip.macAddress).toBe('de:ad:be:ef:fe:ed')

    let result: HttpResult | null = null
    httpRequest(r.net, 'pc', { method: 'GET', url: `http://${info.ip}/` }, (res) => {
      result = res
    })
    r.run(500)
    const res = result as HttpResult | null
    expect(res?.ok).toBe(true)
    if (res?.ok) {
      expect(res.response.status).toBe(200)
      expect(res.response.body).toContain('Hello from Cirku')
    }
    expect(r.serial()).toContain('served')
  }, 60_000)

  it('publishes to the built-in broker with PubSubClient and a static IP', () => {
    const r = rig('ethernet-mqtt-uno')
    const seen: string[] = []
    r.broker.onTopic((t) => seen.push(`${t.topic}=${new TextDecoder().decode(t.payload)}`))
    r.run(4000)
    expect(r.net.station('eth').ip).toBe('192.168.1.177')
    expect(r.serial()).toContain('mqtt up')
    expect(seen).toContain('cirku/ethernet/hello=hi from uno')
    expect(r.broker.connectedClients()).toContain('uno-eth')
  }, 60_000)

  it('an EthernetClient resolves a name and gets an answer from the HTTP mock', () => {
    const r = rig('ethernet-client-uno')
    r.http.setRoutes([{ method: 'GET', path: '/time', body: '{"t":42}' }])
    r.run(4000)
    expect(r.serial()).toContain('HTTP/1.1 200 OK')
    expect(r.serial()).toContain('{"t":42}')
    expect(r.serial()).toContain('done')
  }, 60_000)

  it('without a router DHCP fails and the sketch says so', () => {
    const r = rig('ethernet-webserver-uno', { router: false })
    r.run(8000)
    expect(r.serial()).toContain('DHCP failed')
    expect(r.net.station('eth').status).not.toBe('connected')
  }, 60_000)
})
