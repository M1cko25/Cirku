import {
  MqttClient,
  httpRequest,
  type MqttQos,
  type NetworkModel,
  type TcpConnection,
} from '@cirku/sim-core'
import type { GuestMessage } from './channel'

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
  readonly client: MqttClient
  inbox: Stamped<{ topic: string; payload: number[]; qos: number; retain: boolean }>[]
  connectResult: Stamped<{ rc: number; reason: string }> | null
  lostAt: Stamped<string> | null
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
  readonly #mqtt = new Map<number, MqttHandle>()
  readonly #tcp = new Map<number, TcpHandle>()
  #nextHandle = 1

  constructor(net: NetworkModel, stationId: string) {
    this.#net = net
    this.#station = stationId
  }

  get stationId(): string {
    return this.#station
  }

  /** Closes every connection (guest reset or exit). */
  dispose(): void {
    for (const h of this.#mqtt.values()) h.client.disconnect()
    for (const h of this.#tcp.values()) h.conn?.close()
    this.#mqtt.clear()
    this.#tcp.clear()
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
        const data = bytesOf(req.data)
        h.conn.send(data, data.length)
        return { kind: 'reply', reply: { ok: true, sent: data.length } }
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
    this.#mqtt.set(id, handle)
    return id
  }

  #mqttConnect(req: GuestMessage, guestNs: bigint): GuestOpResult {
    const h = this.#mqtt.get(num(req.h))
    if (!h) return { kind: 'reply', reply: { rc: -2, reason: 'bad_handle' } }
    h.connectResult = null
    h.lostAt = null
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
    const deadline = guestNs + DEFAULT_CONNECT_TIMEOUT_NS
    return {
      kind: 'block',
      poll(limitNs) {
        const at = readyAt(h.connectResult, guestNs)
        if (at !== null && h.connectResult) return { atNs: at, reply: { ...h.connectResult.value } }
        if (deadline < limitNs) {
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

  #tcpConnect(req: GuestMessage, guestNs: bigint): GuestOpResult {
    const id = this.#nextHandle++
    const handle: TcpHandle = { conn: null, opened: null, closed: null, inbox: [] }
    this.#tcp.set(id, handle)
    const net = this.#net
    handle.conn = net.connectTcp(this.#station, str(req.host), num(req.port), {
      onOpen: () => {
        handle.opened = { atNs: net.nowNs, value: true }
      },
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
