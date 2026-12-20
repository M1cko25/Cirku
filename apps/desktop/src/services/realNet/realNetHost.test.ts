import { describe, expect, it, vi } from 'vitest'
import { RealNetPermissions, createRealNetHost, type RealNetAnswer } from './realNetHost'
import { withHostAllowed } from './realNetSession'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }))

describe('real network safety gate (8.6)', () => {
  it('blocks unknown hosts when there is no prompt', async () => {
    const p = new RealNetPermissions()
    expect(await p.check({ stationId: 'esp', host: 'myapp.com', kind: 'HTTPS' })).toBe(false)
  })

  it('lets "Always" hosts through, with or without a port', async () => {
    const p = new RealNetPermissions({ allowedHosts: ['myapp.com', 'localhost:3000'] })
    expect(await p.check({ stationId: 'esp', host: 'myapp.com:8443', kind: 'HTTPS' })).toBe(true)
    expect(await p.check({ stationId: 'esp', host: 'localhost:3000', kind: 'HTTP' })).toBe(true)
    expect(await p.check({ stationId: 'esp', host: 'localhost:8080', kind: 'HTTP' })).toBe(false)
  })

  it('asks once per host for all boards and remembers the answer until Stop', async () => {
    let resolve: (a: RealNetAnswer) => void = () => {}
    const prompt = vi.fn(() => new Promise<RealNetAnswer>((r) => (resolve = r)))
    const saved: string[] = []
    const p = new RealNetPermissions({ prompt, onAlways: (h) => saved.push(h) })
    const a = p.check({ stationId: 'esp', host: 'myapp.com', kind: 'HTTPS' })
    const b = p.check({ stationId: 'pi', host: 'myapp.com', kind: 'HTTPS' })
    resolve('always')
    expect(await Promise.all([a, b])).toEqual([true, true])
    expect(prompt).toHaveBeenCalledTimes(1)
    expect(saved).toEqual(['myapp.com'])

    const blocked = new RealNetPermissions({ prompt: () => Promise.resolve('block') })
    expect(await blocked.check({ stationId: 'esp', host: 'x.io', kind: 'HTTP' })).toBe(false)
    expect(await blocked.check({ stationId: 'esp', host: 'x.io', kind: 'HTTP' })).toBe(false)
  })

  it('marks a host allowed in the project settings', () => {
    const s = {
      enabled: true,
      defaultRoute: 'real' as const,
      hosts: [{ host: 'myapp.com', route: 'real' as const }],
    }
    expect(withHostAllowed(s, 'myapp.com').hosts).toEqual([
      { host: 'myapp.com', route: 'real', allowed: true },
    ])
    expect(withHostAllowed(s, 'localhost:3000').hosts[1]).toEqual({
      host: 'localhost:3000',
      route: 'real',
      allowed: true,
    })
  })
})

describe('real network host (main thread)', () => {
  function setup(allowed: string[]) {
    let handler: ((e: { payload: unknown }) => void) | null = null
    const invoke = vi.fn<(cmd: string, args?: unknown) => Promise<unknown>>(async (cmd) =>
      cmd === 'realnet_http'
        ? { ok: true, status: 200, headers: {}, body: 'ok', elapsedMs: 5 }
        : undefined,
    )
    const host = createRealNetHost({
      invoke: invoke as never,
      listen: async (_e, h) => {
        handler = h
        return () => {}
      },
      projectId: 'p1',
      permissions: new RealNetPermissions({ allowedHosts: allowed }),
    })
    return { host, invoke, emit: (payload: unknown) => handler?.({ payload }) }
  }

  it('sends allowed HTTP calls to Rust and refuses the rest as "blocked"', async () => {
    const { host, invoke } = setup(['myapp.com'])
    const req = {
      method: 'GET',
      url: 'https://myapp.com/x',
      headers: {},
      body: '',
      timeoutMs: 5000,
    }
    expect(await host.http('esp', req)).toMatchObject({ ok: true, status: 200 })
    expect(invoke).toHaveBeenCalledWith('realnet_http', { projectId: 'p1', req })
    expect(await host.http('esp', { ...req, url: 'https://evil.example/x' })).toMatchObject({
      ok: false,
      error: 'blocked',
    })
  })

  it('opens MQTT sessions and routes Rust events back to the board', async () => {
    const { host, invoke, emit } = setup(['broker.hivemq.com'])
    const events = {
      onConnect: vi.fn(),
      onConnectFailed: vi.fn(),
      onMessage: vi.fn(),
      onClosed: vi.fn(),
    }
    const opts = {
      host: 'broker.hivemq.com',
      port: 8883,
      tls: true,
      clientId: 'c',
      keepAliveS: 15,
      cleanSession: true,
    }
    host.mqttOpen(1, 'esp', opts, events)
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('realnet_mqtt_open', expect.anything()),
    )
    const sessionId = (
      invoke.mock.calls.find((c) => c[0] === 'realnet_mqtt_open')![1] as unknown as {
        sessionId: number
      }
    ).sessionId
    emit({ sessionId, kind: 'connect', data: null })
    emit({
      sessionId,
      kind: 'message',
      data: { topic: 't', payload: [104, 105], qos: 0, retain: false },
    })
    expect(events.onConnect).toHaveBeenCalled()
    expect(events.onMessage).toHaveBeenCalledWith('t', [104, 105], 0, false)
    host.mqttPublish(1, 't', [1], 0, false)
    expect(invoke).toHaveBeenCalledWith('realnet_mqtt_publish', {
      sessionId,
      topic: 't',
      payload: [1],
      qos: 0,
      retain: false,
    })
  })

  it('tells the board when a broker is blocked', async () => {
    const { host } = setup([])
    const events = {
      onConnect: vi.fn(),
      onConnectFailed: vi.fn(),
      onMessage: vi.fn(),
      onClosed: vi.fn(),
    }
    host.mqttOpen(
      1,
      'esp',
      { host: 'b.io', port: 1883, tls: false, clientId: 'c', keepAliveS: 15, cleanSession: true },
      events,
    )
    await vi.waitFor(() => expect(events.onConnectFailed).toHaveBeenCalledWith(-1, 'blocked'))
  })
})
