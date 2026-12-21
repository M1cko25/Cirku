import {
  BROKER_HOST,
  MQTT_PORT,
  MqttClient,
  httpRequest,
  parseHttpUrl,
  routeFor,
  utf8Encode,
  utf8Length,
  type MqttQos,
  type NetworkModel,
  type TcpConnection,
} from '@cirku/sim-core'
import type { GuestMessage } from './channel'
import { base64ToBytes } from './base64'
import { RealMqttClient, type GuestMqttClient, type RealNetLink } from './realNet'

/**
 * Network system calls of a guest (ESP32 HAL sketch or Pi Python script) on the sim-core network
 * model (ADR-042/045): Wi-Fi, DNS, MQTT (on sim-core's `MqttClient`), HTTP and raw TCP.
 *
 * Everything the network delivers is stamped with the simulated time it arrived, and a guest only
 * sees it once its own clock has reached that time, so a guest never reads the future.
 */

/** How a system call finishes: now (after `costNs`), or when `poll` reports completion. */
export type GuestOpResult =
  | { readonly kind: 'reply'; readonly reply: GuestMessage; readonly costNs?: bigint }
  | {
      readonly kind: 'block'
      /** Completion time and reply, or `null` if still waiting at `limitNs`. */
      readonly poll: (limitNs: bigint) => { atNs: bigint; reply: GuestMessage } | null
    }
  | { readonly kind: 'exit'; readonly code: number; readonly error?: string }

interface Stamped<T> {
  readonly atNs: bigint
  readonly value: T
}

interface MqttHandle {
  /** Sim-core's client, or a `RealMqttClient` when the broker is on the real internet (8.2). */
  client: GuestMqttClient
  inbox: Stamped<{ topic: string; payload: number[]; qos: number; retain: boolean }>[]
  connectResult: Stamped<{ rc: number; reason: string }> | null
  lostAt: Stamped<string> | null
}

interface TcpListenHandle {
  readonly port: number
  readonly accepted: Stamped<number>[]
  close(): void
}

interface TcpHandle {
  conn: TcpConnection | null
  opened: Stamped<true> | null
  closed: Stamped<string> | null
  inbox: Stamped<number[]>[]
}

const MS = 1_000_000n
const DEFAULT_CONNECT_TIMEOUT_NS = 10_000n * MS

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback
}

function bytesOf(v: unknown): Uint8Array {
  if (typeof v === 'string') return new TextEncoder().encode(v)
  if (Array.isArray(v)) return Uint8Array.from(v.map((b) => num(b) & 0xff))
  return new Uint8Array(0)
}

function readyAt<T>(stamp: Stamped<T> | null, guestNs: bigint): bigint | null {
  return stamp ? (stamp.atNs > guestNs ? stamp.atNs : guestNs) : null
}

export class GuestNetStack {
  readonly #net: NetworkModel
  readonly #station: string
  readonly #real: RealNetLink | null
  readonly #mqtt = new Map<number, MqttHandle>()
  readonly #tcp = new Map<number, TcpHandle>()
  readonly #listeners = new Map<number, TcpListenHandle>()
  #nextHandle = 1

  /** `real`: the real-internet bridge (Phase 8, ADR-077); absent = everything stays simulated. */
  constructor(net: NetworkModel, stationId: string, real: RealNetLink | null = null) {
    this.#net = net
    this.#station = stationId
    this.#real = real
  }

  /** True if a call to `host:port` goes to the real internet. */
  #isReal(host: string, port: number): boolean {
    if (!this.#real) return false
    return routeFor(this.#real.policy, host, port, this.#net.knowsHost(host)) === 'real'
  }

  #online(): boolean {
    return this.#net.station(this.#station).status === 'connected'
  }

  get stationId(): string {
    return this.#station
  }

  /** Closes every connection (guest reset or exit). */
  dispose(): void {
    for (const h of this.#mqtt.values()) h.client.disconnect()
    for (const h of this.#tcp.values()) h.conn?.close()
    for (const l of this.#listeners.values()) l.close()
    this.#mqtt.clear()
    this.#tcp.clear()
    this.#listeners.clear()
  }

  /** Handles a network system call at guest time `guestNs`; `undefined` = not a network op. */
  handle(op: string, req: GuestMessage, guestNs: bigint): GuestOpResult | undefined {
    const net = this.#net
    // Packets the guest sends leave at the guest's own time, not at the start of the slice.
    if (guestNs > net.nowNs) net.advanceTo(guestNs)
    switch (op) {
      case 'wifi_begin':
        net.wifiBegin(this.#station, str(req.ssid), str(req.password))
        return { kind: 'reply', reply: {} }
      case 'wifi_disconnect':
        net.wifiDisconnect(this.#station)
        return { kind: 'reply', reply: {} }
      case 'wifi_status': {
        const st = net.station(this.#station)
        return {
          kind: 'reply',
          reply: {
            status: st.status,
            ip: st.ip,
            gateway: st.gateway,
            rssi: st.rssiDbm,
            ssid: st.ssid,
          },
        }
      }
      case 'wifi_scan':
        return { kind: 'reply', reply: { networks: net.scan(this.#station) } }
      case 'wait_network':
        return this.#waitNetwork(guestNs, BigInt(Math.round(num(req.timeoutMs, 15_000))) * MS)
      case 'resolve':
        return { kind: 'reply', reply: { ip: net.resolve(str(req.host)) } }
      case 'mqtt_new':
        return { kind: 'reply', reply: { h: this.#newMqtt() } }
      case 'mqtt_connect':
        return this.#mqttConnect(req, guestNs)
      case 'mqtt_disconnect': {
        const h = this.#mqtt.get(num(req.h))
        h?.client.disconnect()
        return { kind: 'reply', reply: {} }
      }
      case 'mqtt_publish': {
        const h = this.#mqtt.get(num(req.h))
        if (!h || !h.client.connected) return { kind: 'reply', reply: { ok: false, mid: 0 } }
        const mid = h.client.publish(
          str(req.topic),
          bytesOf(req.payload),
          (num(req.qos) === 1 ? 1 : 0) as MqttQos,
          req.retain === true,
        )
        return { kind: 'reply', reply: { ok: true, mid } }
      }
      case 'mqtt_subscribe': {
        const h = this.#mqtt.get(num(req.h))
        if (!h || !h.client.connected) return { kind: 'reply', reply: { ok: false, mid: 0 } }
        const mid = h.client.subscribe(str(req.filter), (num(req.qos) === 1 ? 1 : 0) as MqttQos)
        return { kind: 'reply', reply: { ok: true, mid } }
      }
      case 'mqtt_unsubscribe': {
        const h = this.#mqtt.get(num(req.h))
        if (!h || !h.client.connected) return { kind: 'reply', reply: { ok: false, mid: 0 } }
        return { kind: 'reply', reply: { ok: true, mid: h.client.unsubscribe(str(req.filter)) } }
      }
      case 'mqtt_poll':
        return { kind: 'reply', reply: this.#mqttPoll(num(req.h), guestNs) }
      case 'http':
        return this.#http(req, guestNs)
      case 'tcp_connect':
        return this.#tcpConnect(req, guestNs)
      case 'tcp_send': {
        const h = this.#tcp.get(num(req.h))
        if (!h?.conn || h.closed) return { kind: 'reply', reply: { ok: false } }
        const data =
          typeof req.dataB64 === 'string' ? base64ToBytes(req.dataB64) : bytesOf(req.data)
        h.conn.send(data, data.length)
        return { kind: 'reply', reply: { ok: true, sent: data.length } }
      }
      case 'tcp_listen':
        return { kind: 'reply', reply: { h: this.#tcpListen(num(req.port)) } }
      case 'tcp_accept':
        return { kind: 'reply', reply: { h: this.#tcpAccept(num(req.h), guestNs) } }
      case 'tcp_unlisten': {
        const l = this.#listeners.get(num(req.h))
        l?.close()
        this.#listeners.delete(num(req.h))
        return { kind: 'reply', reply: {} }
      }
      case 'tcp_recv':
        return this.#tcpRecv(req, guestNs)
      case 'tcp_close': {
        const h = this.#tcp.get(num(req.h))
        h?.conn?.close()
        this.#tcp.delete(num(req.h))
        return { kind: 'reply', reply: {} }
      }
      default:
        return undefined
    }
  }

  /** Earliest time at or after `fromNs` something arrives for these MQTT handles. */
  nextMqttEvent(handles: readonly number[], fromNs: bigint): bigint | null {
    let best: bigint | null = null
    for (const id of handles) {
      const h = this.#mqtt.get(id)
      if (!h) continue
      const stamps = [...h.inbox.map((m) => m.atNs), h.lostAt?.atNs]
      for (const at of stamps) {
        if (at === undefined) continue
        const t = at < fromNs ? fromNs : at
        if (best === null || t < best) best = t
      }
    }
    return best
  }

  #waitNetwork(guestNs: bigint, timeoutNs: bigint): GuestOpResult {
    const deadline = guestNs + timeoutNs
    const net = this.#net
    const station = this.#station
    return {
      kind: 'block',
      poll(limitNs) {
        const st = net.station(station)
        const settled =
          st.status === 'connected' ||
          st.status === 'wrong_password' ||
          st.status === 'no_ap' ||
          st.status === 'idle'
        if (settled) {
          const at = net.nowNs > guestNs ? net.nowNs : guestNs
          return { atNs: at, reply: { status: st.status, ip: st.ip } }
        }
        if (deadline < limitNs) return { atNs: deadline, reply: { status: st.status, ip: st.ip } }
        return null
      },
    }
  }

  #newMqtt(): number {
    const id = this.#nextHandle++
    const client = new MqttClient(this.#net, this.#station)
    const handle: MqttHandle = { client, inbox: [], connectResult: null, lostAt: null }
    this.#bindMqtt(handle, client)
    this.#mqtt.set(id, handle)
    return id
  }

  /** Points `handle` at `client`: arrivals are stamped with the simulated time they come in. */
  #bindMqtt(handle: MqttHandle, client: GuestMqttClient): void {
    handle.client = client
    client.onMessage = (m) => {
      handle.inbox.push({
        atNs: this.#net.nowNs,
        value: { topic: m.topic, payload: Array.from(m.payload), qos: m.qos, retain: m.retain },
      })
    }
    client.onConnect = () => {
      handle.connectResult = { atNs: this.#net.nowNs, value: { rc: 0, reason: '' } }
    }
    client.onDisconnect = (reason) => {
      const stamp = { atNs: this.#net.nowNs, value: reason }
      if (handle.connectResult === null) {
        handle.connectResult = {
          atNs: stamp.atNs,
          value: { rc: client.lastReturnCode > 0 ? client.lastReturnCode : -1, reason },
        }
      } else handle.lostAt = stamp
    }
  }

  #mqttConnect(req: GuestMessage, guestNs: bigint): GuestOpResult {
    const h = this.#mqtt.get(num(req.h))
    if (!h) return { kind: 'reply', reply: { rc: -2, reason: 'bad_handle' } }
    h.connectResult = null
    h.lostAt = null
    const host = str(req.host) || BROKER_HOST
    const port = typeof req.port === 'number' ? req.port : MQTT_PORT
    const real = this.#isReal(host, port)
    if (real !== h.client instanceof RealMqttClient) {
      h.client.disconnect()
      this.#bindMqtt(
        h,
        real
          ? new RealMqttClient(this.#real!, this.#net, this.#station)
          : new MqttClient(this.#net, this.#station),
      )
    }
    if (real && !this.#online()) {
      return { kind: 'reply', reply: { rc: -1, reason: 'no_network' } }
    }
    const will =
      typeof req.willTopic === 'string'
        ? {
            topic: req.willTopic,
            payload: bytesOf(req.willPayload),
            qos: (num(req.willQos) === 1 ? 1 : 0) as MqttQos,
            retain: req.willRetain === true,
          }
        : undefined
    h.client.connect({
      clientId: str(req.clientId, `cirku-${this.#station}`),
      host: str(req.host) || undefined,
      port: typeof req.port === 'number' ? req.port : undefined,
      keepAliveS: typeof req.keepAlive === 'number' ? req.keepAlive : undefined,
      cleanSession: req.cleanSession !== false,
      username: typeof req.username === 'string' ? req.username : undefined,
      password: typeof req.password === 'string' ? req.password : undefined,
      will,
    })
    // A real broker answers in wall-clock time; the bridge's own timeout ends the wait.
    const deadline = real ? null : guestNs + DEFAULT_CONNECT_TIMEOUT_NS
    return {
      kind: 'block',
      poll(limitNs) {
        const at = readyAt(h.connectResult, guestNs)
        if (at !== null && h.connectResult) return { atNs: at, reply: { ...h.connectResult.value } }
        if (deadline !== null && deadline < limitNs) {
          h.client.disconnect()
          return { atNs: deadline, reply: { rc: -4, reason: 'timeout' } }
        }
        return null
      },
    }
  }

  #mqttPoll(handleId: number, guestNs: bigint): GuestMessage {
    const h = this.#mqtt.get(handleId)
    if (!h) return { connected: false, messages: [] }
    h.client.poll(guestNs)
    const due = h.inbox.filter((m) => m.atNs <= guestNs)
    h.inbox = h.inbox.filter((m) => m.atNs > guestNs)
    const lost = h.lostAt && h.lostAt.atNs <= guestNs ? h.lostAt.value : null
    const lostLater = h.lostAt !== null && h.lostAt.atNs > guestNs
    if (lost !== null) h.lostAt = null
    // Nothing changes for this client before its next stamped arrival (or the next slice).
    let nextAt: bigint | null = h.lostAt?.atNs ?? null
    for (const m of h.inbox) if (nextAt === null || m.atNs < nextAt) nextAt = m.atNs
    return {
      nextAt: nextAt === null ? null : Number(nextAt),
      connected: h.client.connected || lostLater,
      lost,
      messages: due.map((m) => m.value),
    }
  }

  #http(req: GuestMessage, guestNs: bigint): GuestOpResult {
    let result: Stamped<GuestMessage> | null = null
    const headers =
      req.headers && typeof req.headers === 'object'
        ? Object.fromEntries(
            Object.entries(req.headers as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
          )
        : undefined
    const target = parseHttpUrl(str(req.url))
    if (target && this.#isReal(target.host, target.port)) {
      return this.#realHttp(req, headers ?? {}, target, guestNs)
    }
    httpRequest(
      this.#net,
      this.#station,
      { method: str(req.method, 'GET'), url: str(req.url), headers, body: str(req.body) },
      (r) => {
        const value: GuestMessage = r.ok
          ? { status: r.response.status, headers: r.response.headers, body: r.response.body }
          : { error: r.error }
        result = { atNs: this.#net.nowNs, value }
      },
      num(req.timeoutMs, 5000),
    )
    return {
      kind: 'block',
      poll() {
        const done = result as Stamped<GuestMessage> | null
        if (!done) return null
        return { atNs: done.atNs > guestNs ? done.atNs : guestNs, reply: done.value }
      },
    }
  }

  /** An HTTP(S) call to the real internet through the bridge (8.1–8.3). */
  #realHttp(
    req: GuestMessage,
    headers: Record<string, string>,
    target: { host: string; port: number; path: string },
    guestNs: bigint,
  ): GuestOpResult {
    const link = this.#real!
    const net = this.#net
    const station = this.#station
    const method = str(req.method, 'GET').toUpperCase()
    const url = str(req.url)
    const body = str(req.body)
    const remote = `${target.host}:${target.port}`
    const log = (
      summary: string,
      delivered: boolean,
      incoming: boolean,
      size: number,
      detail: Record<string, unknown>,
    ) =>
      net.logExternal(
        incoming ? remote : station,
        incoming ? station : remote,
        target.port,
        size,
        {
          app: 'HTTP',
          summary,
          detail: { method, url, real: true, ...(incoming ? { incoming: true } : {}), ...detail },
        },
        delivered,
      )
    const fail = (error: string): GuestOpResult => {
      log(`${method} ${target.host}${target.path}`, false, false, 0, { headers, error })
      return { kind: 'reply', reply: { error } }
    }
    if (!this.#online()) return fail('no_network')
    if (!link.limiter.take(station, net.nowNs)) return fail('rate_limited')

    log(`${method} ${target.host}${target.path}`, true, false, utf8Length(body) + 64, {
      headers,
      payload: Array.from(utf8Encode(body).subarray(0, 1024)),
    })
    let result: Stamped<GuestMessage> | null = null
    const finish = (value: GuestMessage) => {
      result = { atNs: net.nowNs, value }
    }
    const timeoutMs = num(req.timeoutMs, 5000)
    link.transport
      .http(station, { method, url, headers, body, timeoutMs })
      .then((r) => {
        if (r.ok) {
          log(
            `${r.status} ${method} ${target.host}${target.path}`,
            true,
            true,
            utf8Length(r.body) + 64,
            {
              status: r.status,
              headers: r.headers,
              elapsedMs: r.elapsedMs,
              payload: Array.from(utf8Encode(r.body).subarray(0, 1024)),
            },
          )
          finish({ status: r.status, headers: r.headers, body: r.body })
        } else {
          log(`${method} ${target.host}${target.path} failed`, false, true, 0, {
            error: r.error,
            elapsedMs: r.elapsedMs,
          })
          finish({ error: r.error })
        }
      })
      .catch((err: unknown) => {
        const error = `bridge: ${err instanceof Error ? err.message : String(err)}`
        log(`${method} ${target.host}${target.path} failed`, false, true, 0, { error })
        finish({ error })
      })
    return {
      kind: 'block',
      poll() {
        const done = result as Stamped<GuestMessage> | null
        if (!done) return null
        return { atNs: done.atNs > guestNs ? done.atNs : guestNs, reply: done.value }
      },
    }
  }

  #tcpConnect(req: GuestMessage, guestNs: bigint): GuestOpResult {
    const id = this.#nextHandle++
    const handle: TcpHandle = { conn: null, opened: null, closed: null, inbox: [] }
    this.#tcp.set(id, handle)
    const net = this.#net
    handle.conn = net.connectTcp(this.#station, str(req.host), num(req.port), {
      onOpen: () => {
        handle.opened = { atNs: net.nowNs, value: true }
      },
      ...this.#tcpDataCallbacks(handle),
    })
    return {
      kind: 'block',
      poll() {
        const opened = readyAt(handle.opened, guestNs)
        if (opened !== null) return { atNs: opened, reply: { h: id } }
        const closed = readyAt(handle.closed, guestNs)
        if (closed !== null) return { atNs: closed, reply: { error: handle.closed!.value } }
        return null
      },
    }
  }

  /** Data and close callbacks shared by connections the guest opened and ones it accepted. */
  #tcpDataCallbacks(handle: TcpHandle): {
    onData(data: unknown): void
    onClose(reason: string): void
  } {
    const net = this.#net
    return {
      onData: (data) => {
        const bytes =
          data instanceof Uint8Array
            ? Array.from(data)
            : typeof data === 'string'
              ? Array.from(new TextEncoder().encode(data))
              : []
        handle.inbox.push({ atNs: net.nowNs, value: bytes })
      },
      onClose: (reason) => {
        handle.closed = { atNs: net.nowNs, value: reason }
      },
    }
  }

  /** WiFiServer::begin: connections to `port` on this station wait in the accept queue (ADR-095). */
  #tcpListen(port: number): number {
    const id = this.#nextHandle++
    const net = this.#net
    const accepted: Stamped<number>[] = []
    const close = net.listenTcp(this.#station, port, {
      onConnection: (conn) => {
        const hid = this.#nextHandle++
        const handle: TcpHandle = {
          conn,
          opened: { atNs: net.nowNs, value: true },
          closed: null,
          inbox: [],
        }
        this.#tcp.set(hid, handle)
        accepted.push({ atNs: net.nowNs, value: hid })
        return this.#tcpDataCallbacks(handle)
      },
    })
    this.#listeners.set(id, { port, accepted, close })
    return id
  }

  /** The next waiting connection whose arrival the guest's clock has reached, or -1. */
  #tcpAccept(listenerId: number, guestNs: bigint): number {
    const l = this.#listeners.get(listenerId)
    const first = l?.accepted[0]
    if (!l || !first || first.atNs > guestNs) return -1
    l.accepted.shift()
    return first.value
  }

  #tcpRecv(req: GuestMessage, guestNs: bigint): GuestOpResult {
    const h = this.#tcp.get(num(req.h))
    if (!h) return { kind: 'reply', reply: { data: [], closed: true } }
    const max = Math.max(1, num(req.max, 4096))
    const deadline = guestNs + BigInt(Math.round(num(req.timeoutMs, 5000))) * MS
    return {
      kind: 'block',
      poll(limitNs) {
        const first = h.inbox[0]
        if (first) {
          const at = first.atNs > guestNs ? first.atNs : guestNs
          if (at < limitNs) {
            const data: number[] = []
            while (h.inbox.length > 0 && data.length < max && h.inbox[0]!.atNs <= at) {
              const chunk = h.inbox[0]!
              const take = chunk.value.slice(0, max - data.length)
              data.push(...take)
              if (take.length === chunk.value.length) h.inbox.shift()
              else h.inbox[0] = { atNs: chunk.atNs, value: chunk.value.slice(take.length) }
            }
            return { atNs: at, reply: { data, closed: false } }
          }
        }
        const closed = readyAt(h.closed, guestNs)
        if (closed !== null && h.inbox.length === 0) {
          return { atNs: closed, reply: { data: [], closed: true } }
        }
        if (deadline < limitNs)
          return { atNs: deadline, reply: { data: [], closed: false, timeout: true } }
        return null
      },
    }
  }
}
