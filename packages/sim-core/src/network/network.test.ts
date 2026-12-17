import { describe, expect, it } from 'vitest'
import { SimScheduler } from '../scheduler'
import {
  BROKER_HOST,
  HttpMockServer,
  MqttBroker,
  MqttClient,
  NetworkModel,
  httpRequest,
  isValidTopicFilter,
  mqttPacketSize,
  topicMatches,
  utf8Decode,
  utf8Encode,
  type HttpResult,
  type MqttMessage,
  type NetworkObstacle,
} from './index'

const MS = 1_000_000n

function setup(options: { seed?: number; obstacles?: NetworkObstacle[] } = {}) {
  const net = new NetworkModel({ seed: options.seed ?? 7, obstacles: options.obstacles })
  const broker = new MqttBroker(net)
  const http = new HttpMockServer(net)
  const sched = new SimScheduler({ seed: options.seed ?? 7 })
  sched.registerDevice(net)
  sched.registerDevice(broker)
  net.upsertAccessPoint({ id: 'router', ssid: 'Home', password: 'secret', position: [0, 2, 0] })
  const run = (ms: number) => sched.runForSync(BigInt(ms) * MS)
  return { net, broker, http, sched, run }
}

function joined(
  net: NetworkModel,
  id: string,
  pos: [number, number, number],
  run: (ms: number) => void,
) {
  net.addStation({ id, position: pos })
  net.wifiBegin(id, 'Home', 'secret')
  run(600)
  expect(net.station(id).status).toBe('connected')
}

const text = (m: MqttMessage) => utf8Decode(m.payload)

describe('radio', () => {
  it('signal falls with distance and drops by the wall material on the line of sight', () => {
    const wall: NetworkObstacle = {
      id: 'w1',
      kind: 'wall',
      material: 'concrete',
      min: [4, 0, -5],
      max: [4.2, 3, 5],
    }
    const { net } = setup({ obstacles: [wall] })
    const near = net.rssiAt([1, 2, 0], 'router')!
    const far = net.rssiAt([3.5, 2, 0], 'router')!
    const behind = net.rssiAt([5, 2, 0], 'router')!
    expect(near).toBeGreaterThan(far)
    // Free-space part from 3.5 m to 5 m is ~3.4 dB; the concrete wall adds 15 dB.
    expect(far - behind).toBeGreaterThan(15)
    expect(far - behind).toBeLessThan(21)
    net.setObstacles([{ ...wall, enabled: false }])
    expect(far - net.rssiAt([5, 2, 0], 'router')!).toBeLessThan(6)
  })

  it('associates in 300–500 ms with a DHCP address, and reports wrong password and out of range', () => {
    const { net, run } = setup()
    net.addStation({ id: 'esp', position: [2, 1, 0] })
    net.wifiBegin('esp', 'Home', 'secret')
    run(299)
    expect(net.station('esp').status).toBe('connecting')
    run(250)
    const info = net.station('esp')
    expect(info).toMatchObject({ status: 'connected', ip: '192.168.1.100', gateway: '192.168.1.1' })
    expect(info.rssiDbm).toBeLessThan(-40)

    net.addStation({ id: 'bad', position: [2, 1, 0] })
    net.wifiBegin('bad', 'Home', 'nope')
    net.addStation({ id: 'far', position: [2000, 1, 0] })
    net.wifiBegin('far', 'Home', 'secret')
    run(600)
    expect(net.station('bad').status).toBe('wrong_password')
    expect(net.station('far').status).toBe('no_ap')
  })

  it('a router outage disconnects its stations and closes their connections', () => {
    const { net, broker, run } = setup()
    joined(net, 'esp', [2, 1, 0], run)
    const c = new MqttClient(net, 'esp')
    const reasons: string[] = []
    c.onDisconnect = (r) => reasons.push(r)
    c.connect({ clientId: 'esp' })
    run(50)
    expect(broker.connectedClients()).toEqual(['esp'])
    net.setAccessPointEnabled('router', false)
    run(50)
    expect(net.station('esp').status).toBe('connection_lost')
    expect(reasons).toEqual(['link_lost'])
    expect(broker.connectedClients()).toEqual([])
  })

  it('moving a station far away drops it on the next signal update', () => {
    const { net, run } = setup()
    joined(net, 'esp', [2, 1, 0], run)
    net.setStationPosition('esp', [5000, 1, 0])
    run(150)
    expect(net.station('esp').status).toBe('connection_lost')
  })
})

describe('transport', () => {
  it('TCP to a port nobody listens on is refused; with no Wi-Fi it fails at once', () => {
    const { net, run } = setup()
    joined(net, 'esp', [2, 1, 0], run)
    const reasons: string[] = []
    net.connectTcp('esp', BROKER_HOST, 9999, { onClose: (r) => reasons.push(r) })
    net.addStation({ id: 'offline', position: [1, 1, 1] })
    net.connectTcp('offline', BROKER_HOST, 1883, { onClose: (r) => reasons.push(r) })
    run(50)
    expect(reasons.sort()).toEqual(['no_network', 'refused'])
  })

  it('on a weak link TCP re-sends lost segments in order, UDP loses them', () => {
    const { net, run } = setup({ seed: 3 })
    // About -84 dBm: noticeable loss.
    joined(net, 'weak', [40, 2, 0], run)
    expect(net.station('weak').rssiDbm!).toBeLessThan(-80)
    const got: number[] = []
    net.listenTcp(BROKER_HOST, 7000, {
      onConnection: () => ({ onData: (d) => got.push(d as number) }),
    })
    let udp = 0
    net.listenUdp(BROKER_HOST, 7001, { onDatagram: () => udp++ })
    const conn = net.connectTcp('weak', BROKER_HOST, 7000, {
      onOpen: (c) => {
        for (let i = 0; i < 50; i++) c.send(i, 100)
      },
    })
    for (let i = 0; i < 200; i++) net.sendUdp('weak', 5000, BROKER_HOST, 7001, i, 100)
    run(20_000)
    expect(conn.open).toBe(true)
    expect(got).toEqual(Array.from({ length: 50 }, (_, i) => i))
    expect(net.packetLog().some((p) => p.retransmits > 0)).toBe(true)
    expect(udp).toBeGreaterThan(50)
    expect(udp).toBeLessThan(200)
  })

  it('latency grows with packet size (bandwidth)', () => {
    const { net, run } = setup()
    joined(net, 'esp', [1, 2, 0], run)
    const times: bigint[] = []
    net.listenUdp(BROKER_HOST, 7002, { onDatagram: () => times.push(net.nowNs) })
    const t0 = net.nowNs
    net.sendUdp('esp', 1, BROKER_HOST, 7002, 'small', 10)
    run(20)
    net.sendUdp('esp', 1, BROKER_HOST, 7002, 'big', 60_000)
    const t1 = net.nowNs
    run(100)
    expect(times[0]! - t0).toBeLessThan(5n * MS)
    // 60 kB at 20 Mbit/s is 24 ms on the radio.
    expect(times[1]! - t1).toBeGreaterThan(24n * MS)
  })

  it('same seed, same packet log; another seed differs', () => {
    const scenario = (seed: number) => {
      const { net, run } = setup({ seed })
      joined(net, 'a', [10, 2, 0], run)
      joined(net, 'b', [35, 2, 3], run)
      const c = new MqttClient(net, 'a')
      const d = new MqttClient(net, 'b')
      c.connect({ clientId: 'a' })
      d.connect({ clientId: 'b' })
      run(50)
      d.subscribe('t/#', 1)
      run(50)
      for (let i = 0; i < 30; i++) c.publish(`t/${i}`, `v${i}`, (i % 2) as 0 | 1)
      run(3000)
      return net
        .packetLog()
        .map((p) => `${p.sentNs}:${p.deliveredNs}:${p.summary}:${p.retransmits}`)
    }
    expect(scenario(11)).toEqual(scenario(11))
    expect(scenario(11)).not.toEqual(scenario(12))
  })
})

describe('MQTT topics', () => {
  it('matches wildcards like MQTT 3.1.1', () => {
    const cases: [string, string, boolean][] = [
      ['home/+/temp', 'home/kitchen/temp', true],
      ['home/+/temp', 'home/kitchen/hum', false],
      ['home/#', 'home', true],
      ['home/#', 'home/a/b/c', true],
      ['#', 'anything/at/all', true],
      ['#', '$SYS/broker', false],
      ['+/x', '$SYS/x', false],
      ['$SYS/#', '$SYS/broker', true],
      ['a/+', 'a/b/c', false],
      ['a/b', 'a/b', true],
      ['+', '/x', false],
      ['+/+', '/x', true],
    ]
    for (const [f, t, want] of cases) expect(topicMatches(f, t), `${f} vs ${t}`).toBe(want)
    expect(isValidTopicFilter('a/#/b')).toBe(false)
    expect(isValidTopicFilter('a/b+')).toBe(false)
    expect(isValidTopicFilter('a/+/#')).toBe(true)
  })

  it('packet sizes follow the wire encoding', () => {
    expect(mqttPacketSize({ type: 'PINGREQ' })).toBe(2)
    // 2 + topic(2+5) + payload 3 = 12 body bytes + 2 header bytes.
    expect(
      mqttPacketSize({
        type: 'PUBLISH',
        topic: 'a/b/c',
        payload: utf8Encode('abc'),
        qos: 0,
        retain: false,
      }),
    ).toBe(12)
    const big = mqttPacketSize({
      type: 'PUBLISH',
      topic: 't',
      payload: new Uint8Array(200),
      qos: 1,
      retain: false,
      packetId: 1,
    })
    expect(big).toBe(1 + 2 + 2 + 1 + 2 + 200)
  })
})

describe('MQTT broker', () => {
  function clients(n: number) {
    const s = setup()
    const out: { c: MqttClient; got: MqttMessage[] }[] = []
    for (let i = 0; i < n; i++) {
      joined(s.net, `dev${i}`, [1 + i, 1, 0], s.run)
      const c = new MqttClient(s.net, `dev${i}`)
      const got: MqttMessage[] = []
      c.onMessage = (m) => got.push(m)
      c.connect({ clientId: `dev${i}` })
      out.push({ c, got })
    }
    s.run(50)
    return { ...s, devs: out }
  }

  it('routes publishes to matching subscribers (QoS 0 and 1)', () => {
    const { devs, run, broker } = clients(3)
    const [a, b, c] = devs as [(typeof devs)[0], (typeof devs)[0], (typeof devs)[0]]
    b.c.subscribe('home/+/temp', 1)
    c.c.subscribe('home/#', 0)
    run(50)
    a.c.publish('home/kitchen/temp', '21.5', 1)
    a.c.publish('home/kitchen/hum', '40', 0)
    run(50)
    expect(b.got.map(text)).toEqual(['21.5'])
    expect(b.got[0]!.qos).toBe(1)
    expect(c.got.map(text)).toEqual(['21.5', '40'])
    expect(c.got[0]!.qos).toBe(0) // downgraded to the subscription's QoS
    expect(broker.topics().map((t) => t.topic)).toEqual(['home/kitchen/hum', 'home/kitchen/temp'])
  })

  it('retained messages reach later subscribers; an empty retained publish clears it', () => {
    const { devs, run, broker } = clients(2)
    const [a, b] = devs as [(typeof devs)[0], (typeof devs)[0]]
    a.c.publish('status/door', 'open', 0, true)
    run(50)
    expect(broker.retained('status/door')).toBeDefined()
    b.c.subscribe('status/+')
    run(50)
    expect(b.got.map((m) => [text(m), m.retain])).toEqual([['open', true]])
    a.c.publish('status/door', '', 0, true)
    run(50)
    expect(broker.retained('status/door')).toBeUndefined()
  })

  it('a persistent session gets QoS 1 messages sent while it was offline', () => {
    const { devs, run } = clients(2)
    const [a, b] = devs as [(typeof devs)[0], (typeof devs)[0]]
    b.c.connect({ clientId: 'dev1', cleanSession: false })
    run(50)
    b.c.subscribe('alerts', 1)
    run(50)
    b.c.disconnect()
    run(50)
    a.c.publish('alerts', 'one', 1)
    a.c.publish('alerts', 'two', 0) // QoS 0 is not queued
    run(50)
    b.c.connect({ clientId: 'dev1', cleanSession: false })
    run(100)
    expect(b.got.map(text)).toEqual(['one'])
  })

  it('publishes the last will when a client vanishes, not on a clean disconnect', () => {
    const { net, devs, run } = clients(3)
    const [a, b, watcher] = devs as [(typeof devs)[0], (typeof devs)[0], (typeof devs)[0]]
    watcher.c.subscribe('wills/#')
    a.c.connect({ clientId: 'dev0', will: { topic: 'wills/dev0', payload: 'gone' } })
    b.c.connect({ clientId: 'dev1', will: { topic: 'wills/dev1', payload: 'gone' } })
    run(50)
    b.c.disconnect()
    net.setStationPosition('dev0', [9000, 0, 0]) // walks out of range
    run(200)
    expect(watcher.got.map((m) => m.topic)).toEqual(['wills/dev0'])
  })

  it('keep-alive: a silent client is dropped after 1.5 × keep-alive; polling keeps it', () => {
    const { net, run, broker } = setup()
    joined(net, 'quiet', [1, 1, 0], run)
    joined(net, 'busy', [1, 1, 1], run)
    const quiet = new MqttClient(net, 'quiet')
    const busy = new MqttClient(net, 'busy')
    quiet.connect({ clientId: 'quiet', keepAliveS: 2 })
    busy.connect({ clientId: 'busy', keepAliveS: 2 })
    for (let i = 0; i < 40; i++) {
      run(100)
      busy.poll(net.nowNs)
    }
    expect(broker.connectedClients()).toEqual(['busy'])
    expect(quiet.connected).toBe(false)
  })

  it('the app can publish into the broker (NETWORK panel form)', () => {
    const { devs, run, broker } = clients(1)
    devs[0]!.c.subscribe('cmd/led')
    run(50)
    broker.publish('cmd/led', 'on', 1, true)
    run(50)
    expect(devs[0]!.got.map(text)).toEqual(['on'])
  })
})

describe('HTTP mock', () => {
  it('answers routes, /time, /echo and 404 with network delay', () => {
    const { net, http, run } = setup()
    joined(net, 'esp', [1, 1, 0], run)
    http.setRoutes([{ method: 'GET', path: '/api/*', body: '{"ok":true}', delayMs: 30 }])
    const results: HttpResult[] = []
    httpRequest(net, 'esp', { method: 'GET', url: 'http://api.cirku.local/api/x?y=1' }, (r) =>
      results.push(r),
    )
    httpRequest(net, 'esp', { method: 'GET', url: 'http://api.cirku.local/time' }, (r) =>
      results.push(r),
    )
    httpRequest(
      net,
      'esp',
      { method: 'POST', url: 'http://api.cirku.local/echo', body: 'hi' },
      (r) => results.push(r),
    )
    httpRequest(net, 'esp', { method: 'GET', url: 'http://api.cirku.local/nope' }, (r) =>
      results.push(r),
    )
    run(200)
    const byBody = results.map((r) => (r.ok ? `${r.response.status} ${r.response.body}` : r.error))
    expect(byBody).toContain('200 {"ok":true}')
    expect(byBody).toContain('200 hi')
    expect(byBody).toContain('404 Not Found')
    expect(byBody.some((b) => /^200 \{"simTimeMs":\d+\}$/.test(b))).toBe(true)
    const slow = results.find((r) => r.ok && r.response.body === '{"ok":true}')!
    expect(slow.ok && slow.elapsedNs).toBeGreaterThan(30n * MS)
    expect(http.requests()).toHaveLength(4)
  })

  it('fails with no network and with an unknown host', () => {
    const { net, run } = setup()
    net.addStation({ id: 'off', position: [0, 0, 0] })
    joined(net, 'on', [1, 1, 0], run)
    const errors: string[] = []
    httpRequest(net, 'off', { method: 'GET', url: 'http://api.cirku.local/time' }, (r) =>
      errors.push(r.ok ? 'ok' : r.error),
    )
    httpRequest(net, 'on', { method: 'GET', url: 'http://nowhere.example/x' }, (r) =>
      errors.push(r.ok ? 'ok' : r.error),
    )
    run(100)
    expect(errors.sort()).toEqual(['no_network', 'unreachable'])
  })
})

describe('faults and inspector data (5.5, 5.7)', () => {
  it('a cut link drops the station, logs it, and it re-joins when restored', () => {
    const { net, run } = setup()
    joined(net, 'esp', [1, 1, 0], run)
    net.setStationLinkCut('esp', true)
    expect(net.station('esp').status).toBe('connection_lost')
    run(3000)
    expect(net.station('esp').status).toBe('connection_lost')
    net.setStationLinkCut('esp', false)
    run(600)
    expect(net.station('esp').status).toBe('connected')
    const wifi = net.packetLog().filter((p) => p.protocol === 'wifi')
    expect(wifi.map((p) => [p.summary.split(' ')[0], p.deliveredNs === null])).toEqual([
      ['connected', false],
      ['disconnected', true],
      ['connected', false],
    ])
  })

  it('a timed router outage turns the router off and back on; stations re-join', () => {
    const { net, run } = setup()
    joined(net, 'esp', [1, 1, 0], run)
    net.scheduleOutage('router', 1000n * MS, 2000n * MS)
    run(500) // t = 1.1 s
    expect(net.station('esp').status).not.toBe('connected')
    expect(net.outages()[0]!.active).toBe(true)
    run(2000) // t = 3.1 s: back on, re-join within the retry interval
    run(1500)
    expect(net.station('esp').status).toBe('connected')
    expect(net.outages()).toEqual([])
  })

  it('publish packets carry topic, payload, QoS and retained for the detail pane', () => {
    const { net, broker, run } = setup()
    joined(net, 'esp', [1, 1, 0], run)
    const c = new MqttClient(net, 'esp')
    c.connect({ clientId: 'esp' })
    run(100)
    c.publish('home/t', 'hi', 1, true)
    run(100)
    const row = net.packetLog().find((p) => p.summary.startsWith('PUBLISH home/t'))!
    expect(row.detail).toEqual({ topic: 'home/t', payload: [104, 105], qos: 1, retained: true })
    expect(broker.topics()[0]!.retained).toBe(true)
  })
})
