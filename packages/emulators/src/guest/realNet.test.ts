import { describe, expect, it } from 'vitest'
import {
  MqttBroker,
  NetworkModel,
  RateLimiter,
  SimScheduler,
  type RealNetPolicy,
} from '@cirku/sim-core'
import { GuestNetStack, type GuestOpResult } from './guestNet'
import type {
  RealHttpRequest,
  RealHttpResult,
  RealMqttEvents,
  RealMqttOptions,
  RealNetTransport,
} from './realNet'

const MS = 1_000_000n

class FakeTransport implements RealNetTransport {
  readonly httpCalls: RealHttpRequest[] = []
  readonly mqtt: { opts: RealMqttOptions; events: RealMqttEvents; log: string[] }[] = []
  reply: RealHttpResult = {
    ok: true,
    status: 201,
    headers: {},
    body: '{"pump":"on"}',
    elapsedMs: 42,
  }

  http(_station: string, req: RealHttpRequest): Promise<RealHttpResult> {
    this.httpCalls.push(req)
    return Promise.resolve(this.reply)
  }

  mqttOpen(_station: string, opts: RealMqttOptions, events: RealMqttEvents) {
    const log: string[] = []
    this.mqtt.push({ opts, events, log })
    return {
      publish: (t: string, p: number[]) => log.push(`pub ${t} ${String.fromCharCode(...p)}`),
      subscribe: (f: string) => log.push(`sub ${f}`),
      unsubscribe: (f: string) => log.push(`unsub ${f}`),
      close: () => log.push('close'),
    }
  }
}

function setup(policy: Partial<RealNetPolicy> = {}) {
  const net = new NetworkModel({ seed: 3 })
  const broker = new MqttBroker(net)
  const sched = new SimScheduler({ seed: 3 })
  sched.registerDevice(net)
  sched.registerDevice(broker)
  net.upsertAccessPoint({ id: 'router', ssid: 'Home', password: '', position: [0, 2, 0] })
  net.addStation({ id: 'esp', position: [1, 1, 0] })
  net.wifiBegin('esp', 'Home', '')
  sched.runForSync(600n * MS)
  const transport = new FakeTransport()
  const link = {
    policy: { enabled: true, defaultRoute: 'real' as const, hosts: [], ...policy },
    transport,
    limiter: new RateLimiter(10),
  }
  const stack = new GuestNetStack(net, 'esp', link)
  return { net, sched, transport, stack }
}

function settle(r: GuestOpResult | undefined, limitNs = 10n ** 12n) {
  if (!r) throw new Error('not a network op')
  if (r.kind === 'reply') return r.reply
  if (r.kind === 'exit') throw new Error('exit')
  return r.poll(limitNs)?.reply ?? null
}

describe('guest network stack with the real-internet bridge (8.1-8.3)', () => {
  it('sends HTTPS calls to a real host through the transport and logs them as real', async () => {
    const { net, transport, stack } = setup()
    const op = stack.handle(
      'http',
      { method: 'post', url: 'https://myapp.com/api/plant', body: '{"soil":41}' },
      net.nowNs,
    )
    expect(settle(op)).toBeNull()
    await Promise.resolve()
    await Promise.resolve()
    expect(settle(op)).toEqual({ status: 201, headers: {}, body: '{"pump":"on"}' })
    expect(transport.httpCalls[0]).toMatchObject({
      method: 'POST',
      url: 'https://myapp.com/api/plant',
    })
    const real = net.packetLog().filter((p) => p.detail?.real)
    expect(real.map((p) => p.summary)).toEqual([
      'POST myapp.com/api/plant',
      '201 POST myapp.com/api/plant',
    ])
    expect(real[1]!.detail?.elapsedMs).toBe(42)
  })

  it('keeps the Cirku mock and off-switch calls simulated', () => {
    const { net, transport, stack } = setup({ enabled: false })
    stack.handle('http', { url: 'http://api.cirku.local/time' }, net.nowNs)
    stack.handle('http', { url: 'http://myapp.com/x' }, net.nowNs)
    expect(transport.httpCalls).toHaveLength(0)
  })

  it('reaches localhost when a rule says so, and fails without Wi-Fi', async () => {
    const { net, transport, stack } = setup({
      defaultRoute: 'mock',
      hosts: [{ host: 'localhost:3000', route: 'real' }],
    })
    stack.handle('http', { url: 'http://localhost:3000/readings' }, net.nowNs)
    expect(transport.httpCalls).toHaveLength(1)
    net.wifiDisconnect('esp')
    expect(
      settle(stack.handle('http', { url: 'http://localhost:3000/readings' }, net.nowNs)),
    ).toEqual({
      error: 'no_network',
    })
  })

  it('cuts a runaway loop off after 10 calls per second', () => {
    const { net, transport, stack } = setup()
    const errors = []
    for (let i = 0; i < 15; i++) {
      const r = stack.handle('http', { url: 'https://myapp.com/x' }, net.nowNs)
      if (r?.kind === 'reply') errors.push(r.reply)
    }
    expect(transport.httpCalls).toHaveLength(10)
    expect(errors).toHaveLength(5)
    expect(errors[0]).toEqual({ error: 'rate_limited' })
  })

  it('talks MQTT to a real broker over TLS and stamps incoming messages', () => {
    const { net, sched, transport, stack } = setup()
    const h = (settle(stack.handle('mqtt_new', {}, net.nowNs)) as { h: number }).h
    const connect = stack.handle(
      'mqtt_connect',
      {
        h,
        clientId: 'plant',
        host: 'broker.hivemq.com',
        port: 8883,
        username: 'u',
        password: '{{PW}}',
      },
      net.nowNs,
    )
    expect(settle(connect)).toBeNull()
    const session = transport.mqtt[0]!
    expect(session.opts).toMatchObject({
      host: 'broker.hivemq.com',
      port: 8883,
      tls: true,
      password: '{{PW}}',
    })
    session.events.onConnect()
    expect(settle(connect)).toMatchObject({ rc: 0 })

    stack.handle('mqtt_subscribe', { h, filter: 'plant/pump' }, net.nowNs)
    stack.handle('mqtt_publish', { h, topic: 'plant/soil', payload: '41' }, net.nowNs)
    expect(session.log).toEqual(['sub plant/pump', 'pub plant/soil 41'])

    sched.runForSync(5n * MS)
    session.events.onMessage('plant/pump', [...new TextEncoder().encode('on')], 0, false)
    const poll = settle(stack.handle('mqtt_poll', { h }, net.nowNs)) as {
      messages: { topic: string; payload: number[] }[]
    }
    expect(poll.messages.map((m) => m.topic)).toEqual(['plant/pump'])

    session.events.onClosed('broker closed')
    expect(
      (settle(stack.handle('mqtt_poll', { h }, net.nowNs)) as { lost: string | null }).lost,
    ).toBe('broker closed')
  })

  it('reports a refused real broker connection to the firmware', () => {
    const { net, transport, stack } = setup()
    const h = (settle(stack.handle('mqtt_new', {}, net.nowNs)) as { h: number }).h
    const connect = stack.handle(
      'mqtt_connect',
      { h, host: 'broker.emqx.io', port: 1883 },
      net.nowNs,
    )
    transport.mqtt[0]!.events.onConnectFailed(5, 'not authorised')
    expect(settle(connect)).toMatchObject({ rc: 5, reason: 'not authorised' })
  })
})
