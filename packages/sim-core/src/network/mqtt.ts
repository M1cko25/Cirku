import type { SimDevice, SimSliceContext } from '../scheduler'
import type { NetworkModel, PacketDetail, TcpCallbacks, TcpConnection } from './networkModel'
import { utf8Encode, utf8Length } from './utf8'

/**
 * Built-in MQTT broker and client (step 5.4, ADR-043). MQTT 3.1.1 semantics at message level:
 * CONNECT / CONNACK, SUBSCRIBE with `+` and `#`, QoS 0 and 1 (PUBACK, redelivery to persistent
 * sessions after a reconnect), retained messages, last will, keep-alive. Packets travel over the
 * network model's TCP connections as objects; their sizes are the real MQTT encodings, so timing
 * and the packet inspector match a real broker.
 */

export const MQTT_PORT = 1883
export const BROKER_HOST = 'broker.cirku.local'
export const BROKER_IP = '10.77.0.2'

export type MqttQos = 0 | 1

export type MqttPacket =
  | {
      type: 'CONNECT'
      clientId: string
      cleanSession: boolean
      keepAliveS: number
      username?: string
      password?: string
      will?: { topic: string; payload: Uint8Array; qos: MqttQos; retain: boolean }
    }
  | { type: 'CONNACK'; returnCode: number; sessionPresent: boolean }
  | {
      type: 'PUBLISH'
      topic: string
      payload: Uint8Array
      qos: MqttQos
      retain: boolean
      packetId?: number
      dup?: boolean
    }
  | { type: 'PUBACK'; packetId: number }
  | { type: 'SUBSCRIBE'; packetId: number; filters: { filter: string; qos: MqttQos }[] }
  | { type: 'SUBACK'; packetId: number; granted: number[] }
  | { type: 'UNSUBSCRIBE'; packetId: number; filters: string[] }
  | { type: 'UNSUBACK'; packetId: number }
  | { type: 'PINGREQ' }
  | { type: 'PINGRESP' }
  | { type: 'DISCONNECT' }

const utf8Len = utf8Length

function remainingLengthBytes(n: number): number {
  return n < 128 ? 1 : n < 16384 ? 2 : n < 2097152 ? 3 : 4
}

/** Size of a packet in its MQTT 3.1.1 wire encoding (fixed header included). */
export function mqttPacketSize(p: MqttPacket): number {
  let body: number
  switch (p.type) {
    case 'CONNECT':
      body = 10 + 2 + utf8Len(p.clientId)
      if (p.will) body += 2 + utf8Len(p.will.topic) + 2 + p.will.payload.byteLength
      if (p.username !== undefined) body += 2 + utf8Len(p.username)
      if (p.password !== undefined) body += 2 + utf8Len(p.password)
      break
    case 'PUBLISH':
      body = 2 + utf8Len(p.topic) + (p.qos > 0 ? 2 : 0) + p.payload.byteLength
      break
    case 'SUBSCRIBE':
      body = 2 + p.filters.reduce((n, f) => n + 2 + utf8Len(f.filter) + 1, 0)
      break
    case 'SUBACK':
      body = 2 + p.granted.length
      break
    case 'UNSUBSCRIBE':
      body = 2 + p.filters.reduce((n, f) => n + 2 + utf8Len(f), 0)
      break
    case 'CONNACK':
    case 'PUBACK':
    case 'UNSUBACK':
      body = 2
      break
    default:
      body = 0
  }
  return 1 + remainingLengthBytes(body) + body
}

function summary(p: MqttPacket): string {
  switch (p.type) {
    case 'PUBLISH':
      return `PUBLISH ${p.topic}${p.qos ? ' (QoS 1)' : ''}${p.retain ? ' retained' : ''}`
    case 'SUBSCRIBE':
      return `SUBSCRIBE ${p.filters.map((f) => f.filter).join(', ')}`
    case 'CONNECT':
      return `CONNECT ${p.clientId}`
    default:
      return p.type
  }
}

function detail(p: MqttPacket): PacketDetail | undefined {
  if (p.type !== 'PUBLISH') return undefined
  return {
    topic: p.topic,
    payload: Array.from(p.payload.subarray(0, 1024)),
    qos: p.qos,
    retained: p.retain,
  }
}

export function sendPacket(conn: TcpConnection, p: MqttPacket): void {
  conn.send(p, mqttPacketSize(p), { app: 'MQTT', summary: summary(p), detail: detail(p) })
}

/** Is `filter` (with `+` / `#`) valid per MQTT 3.1.1 §4.7? */
export function isValidTopicFilter(filter: string): boolean {
  if (filter.length === 0) return false
  const levels = filter.split('/')
  for (let i = 0; i < levels.length; i++) {
    const l = levels[i]!
    if (l.includes('#') && (l !== '#' || i !== levels.length - 1)) return false
    if (l.includes('+') && l !== '+') return false
  }
  return true
}

export function isValidTopicName(topic: string): boolean {
  return topic.length > 0 && !topic.includes('+') && !topic.includes('#')
}

/** MQTT topic matching; wildcards at the first level do not match `$` topics. */
export function topicMatches(filter: string, topic: string): boolean {
  const f = filter.split('/')
  const t = topic.split('/')
  if (topic.startsWith('$') && (f[0] === '+' || f[0] === '#')) return false
  for (let i = 0; i < f.length; i++) {
    const fl = f[i]!
    if (fl === '#') return true
    if (i >= t.length) return false
    if (fl !== '+' && fl !== t[i]) return false
  }
  return f.length === t.length
}

export interface RetainedMessage {
  readonly topic: string
  readonly payload: Uint8Array
  readonly qos: MqttQos
  readonly atNs: bigint
}

/** One row of the broker's topic tree (NETWORK panel, 5.4 UI later). */
export interface BrokerTopicInfo {
  readonly topic: string
  readonly payload: Uint8Array
  readonly retained: boolean
  readonly atNs: bigint
  readonly count: number
}

interface Session {
  clientId: string
  conn: TcpConnection | null
  cleanSession: boolean
  keepAliveS: number
  lastSeenNs: bigint
  subscriptions: Map<string, MqttQos>
  will: { topic: string; payload: Uint8Array; qos: MqttQos; retain: boolean } | null
  nextPacketId: number
  /** QoS 1 messages sent and not acknowledged yet (redelivered with DUP on reconnect). */
  inflight: Map<number, { topic: string; payload: Uint8Array; retain: boolean }>
  /** QoS 1 messages queued while a persistent session was offline. */
  queued: { topic: string; payload: Uint8Array; retain: boolean }[]
}

export interface MqttBrokerOptions {
  readonly host?: string
  readonly ip?: string
  readonly port?: number
  /** Limit for messages queued per offline persistent session (default 1000). */
  readonly maxQueued?: number
}

export class MqttBroker implements SimDevice {
  readonly id = 'mqtt-broker'
  readonly priority = -900
  readonly host: string
  readonly port: number
  readonly #net: NetworkModel
  readonly #sessions = new Map<string, Session>()
  readonly #retained = new Map<string, RetainedMessage>()
  readonly #topics = new Map<string, BrokerTopicInfo>()
  readonly #maxQueued: number
  readonly #listeners = new Set<(info: BrokerTopicInfo) => void>()
  #nowNs = 0n

  constructor(net: NetworkModel, options: MqttBrokerOptions = {}) {
    this.#net = net
    this.host = options.host ?? BROKER_HOST
    this.port = options.port ?? MQTT_PORT
    this.#maxQueued = options.maxQueued ?? 1000
    net.addHost(this.host, options.ip ?? BROKER_IP)
    net.listenTcp(this.host, this.port, { onConnection: (conn) => this.#accept(conn) })
  }

  /** Topics seen so far with their last payload, sorted. */
  topics(): BrokerTopicInfo[] {
    return [...this.#topics.values()].sort((a, b) => (a.topic < b.topic ? -1 : 1))
  }

  retained(topic: string): RetainedMessage | undefined {
    return this.#retained.get(topic)
  }

  connectedClients(): string[] {
    return [...this.#sessions.values()]
      .filter((s) => s.conn?.open)
      .map((s) => s.clientId)
      .sort()
  }

  onTopic(listener: (info: BrokerTopicInfo) => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /** Publish from the app itself (the NETWORK panel's "Publish…" form). */
  publish(topic: string, payload: Uint8Array | string, qos: MqttQos = 0, retain = false): void {
    const bytes = typeof payload === 'string' ? utf8Encode(payload) : payload
    this.#route(topic, bytes, qos, retain)
  }

  stepSlice(ctx: SimSliceContext): void {
    this.#nowNs = ctx.startNs
    // Keep-alive: a client silent for 1.5 × its keep-alive is disconnected (will published).
    for (const s of [...this.#sessions.values()].sort((a, b) =>
      a.clientId < b.clientId ? -1 : 1,
    )) {
      if (!s.conn?.open || s.keepAliveS === 0) continue
      const limitNs = BigInt(Math.round(s.keepAliveS * 1.5 * 1e9))
      if (ctx.startNs - s.lastSeenNs > limitNs) {
        const conn = s.conn
        this.#dropConnection(s, true)
        conn.close()
      }
    }
  }

  reset(): void {
    this.#sessions.clear()
    this.#retained.clear()
    this.#topics.clear()
    this.#nowNs = 0n
  }

  #accept(conn: TcpConnection): TcpCallbacks {
    let session: Session | null = null
    return {
      onData: (data) => {
        const p = data as MqttPacket
        this.#nowNs = this.#net.nowNs
        if (!session) {
          if (p.type !== 'CONNECT') {
            conn.close()
            return
          }
          session = this.#connect(conn, p)
          return
        }
        session.lastSeenNs = this.#nowNs
        this.#handle(session, p)
      },
      onClose: () => {
        if (session && session.conn === conn) this.#dropConnection(session, true)
      },
    }
  }

  #connect(conn: TcpConnection, p: Extract<MqttPacket, { type: 'CONNECT' }>): Session | null {
    if (!p.clientId && !p.cleanSession) {
      sendPacket(conn, { type: 'CONNACK', returnCode: 2, sessionPresent: false })
      conn.close()
      return null
    }
    const clientId = p.clientId || `auto-${conn.id}`
    let s = this.#sessions.get(clientId)
    // A second connection with the same client id takes over the session (old one is closed).
    if (s?.conn?.open) {
      const old = s.conn
      s.conn = null
      old.close()
    }
    const sessionPresent = !!s && !p.cleanSession
    if (!s || p.cleanSession) {
      s = {
        clientId,
        conn: null,
        cleanSession: p.cleanSession,
        keepAliveS: p.keepAliveS,
        lastSeenNs: this.#nowNs,
        subscriptions: new Map(),
        will: null,
        nextPacketId: 1,
        inflight: new Map(),
        queued: [],
      }
      this.#sessions.set(clientId, s)
    }
    s.conn = conn
    s.cleanSession = p.cleanSession
    s.keepAliveS = p.keepAliveS
    s.lastSeenNs = this.#nowNs
    s.will = p.will ?? null
    sendPacket(conn, { type: 'CONNACK', returnCode: 0, sessionPresent })
    // Redeliver unacknowledged QoS 1 messages, then what was queued while offline.
    for (const [packetId, m] of [...s.inflight].sort((a, b) => a[0] - b[0])) {
      sendPacket(conn, { type: 'PUBLISH', ...m, qos: 1, packetId, dup: true })
    }
    const queued = s.queued
    s.queued = []
    for (const m of queued) this.#deliver(s, m.topic, m.payload, 1, m.retain)
    return s
  }

  #handle(s: Session, p: MqttPacket): void {
    const conn = s.conn!
    switch (p.type) {
      case 'PUBLISH':
        if (!isValidTopicName(p.topic)) {
          this.#dropConnection(s, true)
          conn.close()
          return
        }
        if (p.qos === 1 && p.packetId !== undefined) {
          sendPacket(conn, { type: 'PUBACK', packetId: p.packetId })
        }
        this.#route(p.topic, p.payload, p.qos, p.retain)
        return
      case 'PUBACK':
        s.inflight.delete(p.packetId)
        return
      case 'SUBSCRIBE': {
        const granted: number[] = []
        const newFilters: { filter: string; qos: MqttQos }[] = []
        for (const f of p.filters) {
          if (!isValidTopicFilter(f.filter)) {
            granted.push(0x80)
            continue
          }
          const qos = (Math.min(f.qos, 1) as MqttQos) ?? 0
          s.subscriptions.set(f.filter, qos)
          granted.push(qos)
          newFilters.push({ filter: f.filter, qos })
        }
        sendPacket(conn, { type: 'SUBACK', packetId: p.packetId, granted })
        // Retained messages matching the new filters, in topic order.
        for (const f of newFilters) {
          for (const r of [...this.#retained.values()].sort((a, b) =>
            a.topic < b.topic ? -1 : 1,
          )) {
            if (topicMatches(f.filter, r.topic)) {
              this.#deliver(s, r.topic, r.payload, Math.min(r.qos, f.qos) as MqttQos, true)
            }
          }
        }
        return
      }
      case 'UNSUBSCRIBE':
        for (const f of p.filters) s.subscriptions.delete(f)
        sendPacket(conn, { type: 'UNSUBACK', packetId: p.packetId })
        return
      case 'PINGREQ':
        sendPacket(conn, { type: 'PINGRESP' })
        return
      case 'DISCONNECT':
        s.will = null // a clean disconnect does not publish the will
        this.#dropConnection(s, false)
        conn.close()
        return
      default:
        return
    }
  }

  #dropConnection(s: Session, publishWill: boolean): void {
    s.conn = null
    const will = s.will
    s.will = null
    if (s.cleanSession) this.#sessions.delete(s.clientId)
    if (publishWill && will) this.#route(will.topic, will.payload, will.qos, will.retain)
  }

  #route(topic: string, payload: Uint8Array, qos: MqttQos, retain: boolean): void {
    if (retain) {
      if (payload.byteLength === 0) this.#retained.delete(topic)
      else this.#retained.set(topic, { topic, payload, qos, atNs: this.#nowNs })
    }
    const prev = this.#topics.get(topic)
    const info: BrokerTopicInfo = {
      topic,
      payload,
      retained: this.#retained.has(topic),
      atNs: this.#nowNs,
      count: (prev?.count ?? 0) + 1,
    }
    this.#topics.set(topic, info)
    for (const l of this.#listeners) l(info)
    const sessions = [...this.#sessions.values()].sort((a, b) => (a.clientId < b.clientId ? -1 : 1))
    for (const s of sessions) {
      let best = -1
      for (const [filter, q] of s.subscriptions)
        if (topicMatches(filter, topic)) best = Math.max(best, q)
      if (best < 0) continue
      // Retain flag is cleared for normal forwarding (only set for retained-on-subscribe).
      this.#deliver(s, topic, payload, Math.min(best, qos) as MqttQos, false)
    }
  }

  #deliver(s: Session, topic: string, payload: Uint8Array, qos: MqttQos, retain: boolean): void {
    if (!s.conn?.open) {
      if (qos === 1 && !s.cleanSession && s.queued.length < this.#maxQueued) {
        s.queued.push({ topic, payload, retain })
      }
      return
    }
    if (qos === 0) {
      sendPacket(s.conn, { type: 'PUBLISH', topic, payload, qos: 0, retain })
      return
    }
    const packetId = s.nextPacketId
    s.nextPacketId = (s.nextPacketId % 65535) + 1
    s.inflight.set(packetId, { topic, payload, retain })
    sendPacket(s.conn, { type: 'PUBLISH', topic, payload, qos: 1, retain, packetId })
  }
}

// ------------------------------------------------------------------------------------- client

export interface MqttMessage {
  readonly topic: string
  readonly payload: Uint8Array
  readonly qos: MqttQos
  readonly retain: boolean
}

export interface MqttConnectOptions {
  readonly clientId: string
  readonly host?: string
  readonly port?: number
  readonly cleanSession?: boolean
  readonly keepAliveS?: number
  readonly username?: string
  readonly password?: string
  readonly will?: { topic: string; payload: Uint8Array | string; qos?: MqttQos; retain?: boolean }
}

export type MqttClientState = 'disconnected' | 'connecting' | 'connected'

/**
 * MQTT client used by the ESP32 HAL (PubSubClient-style) and the Pi `paho-mqtt` shim. Event
 * driven: callbacks fire when the network delivers packets. `poll(nowNs)` sends keep-alive pings,
 * like `PubSubClient.loop()`.
 */
export class MqttClient {
  state: MqttClientState = 'disconnected'
  /** CONNACK return code of the last attempt (0 = accepted), -1 before any. */
  lastReturnCode = -1
  /** Why the last connection ended, e.g. 'refused', 'link_lost', 'closed'. */
  lastCloseReason = ''
  onMessage: ((m: MqttMessage) => void) | null = null
  onConnect: ((sessionPresent: boolean) => void) | null = null
  onDisconnect: ((reason: string) => void) | null = null
  onPublishAck: ((packetId: number) => void) | null = null
  onSubscribeAck: ((packetId: number, granted: number[]) => void) | null = null

  readonly #net: NetworkModel
  readonly #node: string
  #conn: TcpConnection | null = null
  #opts: MqttConnectOptions | null = null
  #nextPacketId = 1
  #lastSentNs = 0n
  /** Outgoing QoS 1 publishes not acknowledged yet (re-sent with DUP after a reconnect). */
  readonly #inflight = new Map<number, Extract<MqttPacket, { type: 'PUBLISH' }>>()

  constructor(net: NetworkModel, node: string) {
    this.#net = net
    this.#node = node
  }

  get connected(): boolean {
    return this.state === 'connected'
  }

  connect(opts: MqttConnectOptions): void {
    if (this.#conn?.open) this.#conn.close()
    this.#opts = opts
    this.state = 'connecting'
    this.lastReturnCode = -1
    const willPayload = opts.will
      ? typeof opts.will.payload === 'string'
        ? utf8Encode(opts.will.payload)
        : opts.will.payload
      : undefined
    const conn = this.#net.connectTcp(
      this.#node,
      opts.host ?? BROKER_HOST,
      opts.port ?? MQTT_PORT,
      {
        onOpen: (c) => {
          this.#send(c, {
            type: 'CONNECT',
            clientId: opts.clientId,
            cleanSession: opts.cleanSession ?? true,
            keepAliveS: opts.keepAliveS ?? 15,
            username: opts.username,
            password: opts.password,
            will:
              opts.will && willPayload
                ? {
                    topic: opts.will.topic,
                    payload: willPayload,
                    qos: opts.will.qos ?? 0,
                    retain: opts.will.retain ?? false,
                  }
                : undefined,
          })
        },
        onData: (data, _size, c) => this.#onPacket(c, data as MqttPacket),
        onClose: (reason, c) => {
          if (this.#conn !== c) return
          this.#conn = null
          this.lastCloseReason = reason
          const was = this.state
          this.state = 'disconnected'
          if (was !== 'disconnected') this.onDisconnect?.(reason)
        },
      },
    )
    this.#conn = conn
  }

  disconnect(): void {
    const c = this.#conn
    if (!c) return
    if (c.open) this.#send(c, { type: 'DISCONNECT' })
    this.#conn = null
    this.state = 'disconnected'
    this.lastCloseReason = 'local'
    c.close()
  }

  /** Returns the packet id for QoS 1 (0 for QoS 0), or -1 when not connected. */
  publish(topic: string, payload: Uint8Array | string, qos: MqttQos = 0, retain = false): number {
    if (!this.connected || !this.#conn) return -1
    const bytes = typeof payload === 'string' ? utf8Encode(payload) : payload
    const packetId = qos === 1 ? this.#takePacketId() : undefined
    const p: Extract<MqttPacket, { type: 'PUBLISH' }> = {
      type: 'PUBLISH',
      topic,
      payload: bytes,
      qos,
      retain,
      packetId,
    }
    if (packetId !== undefined) this.#inflight.set(packetId, p)
    this.#send(this.#conn, p)
    return packetId ?? 0
  }

  subscribe(filter: string | { filter: string; qos: MqttQos }[], qos: MqttQos = 0): number {
    if (!this.connected || !this.#conn) return -1
    const filters = typeof filter === 'string' ? [{ filter, qos }] : filter
    const packetId = this.#takePacketId()
    this.#send(this.#conn, { type: 'SUBSCRIBE', packetId, filters })
    return packetId
  }

  unsubscribe(filter: string): number {
    if (!this.connected || !this.#conn) return -1
    const packetId = this.#takePacketId()
    this.#send(this.#conn, { type: 'UNSUBSCRIBE', packetId, filters: [filter] })
    return packetId
  }

  /** Keep-alive (PubSubClient.loop / paho loop): PINGREQ when idle for the keep-alive time. */
  poll(nowNs: bigint): void {
    if (!this.connected || !this.#conn || !this.#opts) return
    const keepAlive = this.#opts.keepAliveS ?? 15
    if (keepAlive > 0 && nowNs - this.#lastSentNs >= BigInt(keepAlive) * 1_000_000_000n) {
      this.#send(this.#conn, { type: 'PINGREQ' })
    }
  }

  #takePacketId(): number {
    const id = this.#nextPacketId
    this.#nextPacketId = (this.#nextPacketId % 65535) + 1
    return id
  }

  #send(c: TcpConnection, p: MqttPacket): void {
    this.#lastSentNs = this.#net.nowNs
    sendPacket(c, p)
  }

  #onPacket(c: TcpConnection, p: MqttPacket): void {
    switch (p.type) {
      case 'CONNACK':
        this.lastReturnCode = p.returnCode
        if (p.returnCode !== 0) {
          this.state = 'disconnected'
          c.close()
          return
        }
        this.state = 'connected'
        for (const [packetId, pub] of [...this.#inflight].sort((a, b) => a[0] - b[0])) {
          this.#send(c, { ...pub, packetId, dup: true })
        }
        this.onConnect?.(p.sessionPresent)
        return
      case 'PUBLISH':
        if (p.qos === 1 && p.packetId !== undefined) {
          this.#send(c, { type: 'PUBACK', packetId: p.packetId })
        }
        this.onMessage?.({ topic: p.topic, payload: p.payload, qos: p.qos, retain: p.retain })
        return
      case 'PUBACK':
        this.#inflight.delete(p.packetId)
        this.onPublishAck?.(p.packetId)
        return
      case 'SUBACK':
        this.onSubscribeAck?.(p.packetId, p.granted)
        return
      default:
        return
    }
  }
}
