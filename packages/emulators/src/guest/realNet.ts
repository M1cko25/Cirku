import type {
  MqttConnectOptions,
  MqttMessage,
  MqttQos,
  NetworkModel,
  RateLimiter,
  RealNetPolicy,
} from '@cirku/sim-core'

/**
 * Real-internet bridge seen from a guest's network stack (Phase 8, 8.1–8.2, ADR-077). The
 * transport is whatever carries calls out of the simulation: in the app, the main thread and the
 * Rust bridge (`commands/realnet.rs`); in tests, a local HTTP server or MQTT broker.
 *
 * Payloads are plain number arrays so the transport can cross worker boundaries (Comlink).
 */

export interface RealHttpRequest {
  readonly method: string
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
  readonly body: string
  readonly timeoutMs: number
}

export type RealHttpResult =
  | {
      readonly ok: true
      readonly status: number
      readonly headers: Readonly<Record<string, string>>
      readonly body: string
      readonly elapsedMs: number
    }
  | { readonly ok: false; readonly error: string; readonly elapsedMs: number }

export interface RealMqttOptions {
  readonly host: string
  readonly port: number
  /** TLS (`mqtts`); the bridge does it on the sim's behalf, since the ESP32 HAL has none. */
  readonly tls: boolean
  readonly clientId: string
  readonly keepAliveS: number
  readonly cleanSession: boolean
  readonly username?: string
  readonly password?: string
  readonly will?: {
    readonly topic: string
    readonly payload: number[]
    readonly qos: MqttQos
    readonly retain: boolean
  }
}

export interface RealMqttEvents {
  onConnect(): void
  /** The broker refused (`rc` = CONNACK code) or the connection failed (`rc` -1, `reason`). */
  onConnectFailed(rc: number, reason: string): void
  onMessage(topic: string, payload: number[], qos: number, retain: boolean): void
  /** An open session ended (broker closed, network error, keep-alive timeout). */
  onClosed(reason: string): void
}

export interface RealMqttSession {
  publish(topic: string, payload: number[], qos: MqttQos, retain: boolean): void
  subscribe(filter: string, qos: MqttQos): void
  unsubscribe(filter: string): void
  close(): void
}

export interface RealNetTransport {
  http(stationId: string, req: RealHttpRequest): Promise<RealHttpResult>
  mqttOpen(stationId: string, opts: RealMqttOptions, events: RealMqttEvents): RealMqttSession
}

export interface RealNetLink {
  readonly policy: RealNetPolicy
  readonly transport: RealNetTransport
  /** Shared by every board of a session; keyed by station id. */
  readonly limiter: RateLimiter
}

/** What a guest's MQTT handle needs from a client: sim-core's `MqttClient` or `RealMqttClient`. */
export interface GuestMqttClient {
  readonly connected: boolean
  readonly lastReturnCode: number
  onMessage: ((m: MqttMessage) => void) | null
  onConnect: ((sessionPresent: boolean) => void) | null
  onDisconnect: ((reason: string) => void) | null
  connect(opts: MqttConnectOptions): void
  disconnect(): void
  publish(topic: string, payload: Uint8Array | string, qos?: MqttQos, retain?: boolean): number
  subscribe(filter: string, qos?: MqttQos): number
  unsubscribe(filter: string): number
  poll(nowNs: bigint): void
}

/** Secure MQTT ports: the bridge opens TLS for these. */
export const MQTT_TLS_PORTS: ReadonlySet<number> = new Set([8883, 8884])

function toBytes(v: Uint8Array | string): Uint8Array {
  return typeof v === 'string' ? new TextEncoder().encode(v) : v
}

/**
 * PubSubClient / paho-mqtt client whose broker is on the real internet. Callbacks fire when the
 * transport reports events; the guest stack stamps them with the simulated time they arrive.
 */
export class RealMqttClient implements GuestMqttClient {
  onMessage: ((m: MqttMessage) => void) | null = null
  onConnect: ((sessionPresent: boolean) => void) | null = null
  onDisconnect: ((reason: string) => void) | null = null
  lastReturnCode = 0

  readonly #link: RealNetLink
  readonly #net: NetworkModel
  readonly #station: string
  #session: RealMqttSession | null = null
  #state: 'disconnected' | 'connecting' | 'connected' = 'disconnected'
  #target = ''
  #port = 1883
  #nextId = 1
  /** Bumped on every connect/disconnect so late events of an old session are ignored. */
  #epoch = 0

  constructor(link: RealNetLink, net: NetworkModel, station: string) {
    this.#link = link
    this.#net = net
    this.#station = station
  }

  get connected(): boolean {
    return this.#state === 'connected'
  }

  connect(opts: MqttConnectOptions): void {
    this.#close()
    const epoch = ++this.#epoch
    const host = opts.host ?? ''
    const port = opts.port ?? 1883
    this.#target = host
    this.#port = port
    this.#state = 'connecting'
    this.lastReturnCode = 0
    const live = () => epoch === this.#epoch
    this.#log(`CONNECT ${host}:${port}`, {}, true)
    this.#session = this.#link.transport.mqttOpen(
      this.#station,
      {
        host,
        port,
        tls: MQTT_TLS_PORTS.has(port),
        clientId: opts.clientId,
        keepAliveS: opts.keepAliveS ?? 15,
        cleanSession: opts.cleanSession !== false,
        username: opts.username,
        password: opts.password,
        will: opts.will
          ? {
              topic: opts.will.topic,
              payload: Array.from(toBytes(opts.will.payload)),
              qos: opts.will.qos ?? 0,
              retain: opts.will.retain === true,
            }
          : undefined,
      },
      {
        onConnect: () => {
          if (!live()) return
          this.#state = 'connected'
          this.#log(`CONNACK ${host}`, {}, true, true)
          this.onConnect?.(false)
        },
        onConnectFailed: (rc, reason) => {
          if (!live()) return
          this.#state = 'disconnected'
          this.#session = null
          this.lastReturnCode = rc
          this.#log(`CONNECT failed ${host}`, { error: reason }, false, true)
          this.onDisconnect?.(reason)
        },
        onMessage: (topic, payload, qos, retain) => {
          if (!live()) return
          const bytes = Uint8Array.from(payload)
          this.#log(
            `PUBLISH ${topic}`,
            { topic, qos, retained: retain, payload: payload.slice(0, 1024) },
            true,
            true,
            bytes.length + topic.length + 4,
          )
          this.onMessage?.({ topic, payload: bytes, qos: qos === 1 ? 1 : 0, retain })
        },
        onClosed: (reason) => {
          if (!live()) return
          const was = this.#state
          this.#state = 'disconnected'
          this.#session = null
          if (was !== 'disconnected') {
            this.#log(`closed ${host}`, { error: reason }, false, true)
            this.onDisconnect?.(reason)
          }
        },
      },
    )
  }

  disconnect(): void {
    this.#epoch++
    this.#close()
  }

  publish(topic: string, payload: Uint8Array | string, qos: MqttQos = 0, retain = false): number {
    if (!this.#session || this.#state !== 'connected') return 0
    const bytes = toBytes(payload)
    if (!this.#link.limiter.take(this.#station, this.#net.nowNs)) {
      this.#log(`PUBLISH ${topic}`, { topic, error: 'rate_limited' }, false)
      return 0
    }
    this.#session.publish(topic, Array.from(bytes), qos, retain)
    this.#log(
      `PUBLISH ${topic}`,
      { topic, qos, retained: retain, payload: Array.from(bytes.subarray(0, 1024)) },
      true,
      false,
      bytes.length + topic.length + 4,
    )
    return this.#nextId++
  }

  subscribe(filter: string, qos: MqttQos = 0): number {
    if (!this.#session || this.#state !== 'connected') return 0
    this.#session.subscribe(filter, qos)
    this.#log(`SUBSCRIBE ${filter}`, { topic: filter, qos }, true)
    return this.#nextId++
  }

  unsubscribe(filter: string): number {
    if (!this.#session || this.#state !== 'connected') return 0
    this.#session.unsubscribe(filter)
    return this.#nextId++
  }

  /** Keep-alive pings are the bridge's job. */
  poll(): void {}

  #close(): void {
    const s = this.#session
    this.#session = null
    this.#state = 'disconnected'
    s?.close()
  }

  #log(
    summary: string,
    detail: {
      topic?: string
      qos?: number
      retained?: boolean
      payload?: number[]
      error?: string
    },
    delivered: boolean,
    incoming = false,
    size = 32,
  ): void {
    const remote = `${this.#target}:${this.#port}`
    this.#net.logExternal(
      incoming ? remote : this.#station,
      incoming ? this.#station : remote,
      this.#port,
      size,
      {
        app: 'MQTT',
        summary,
        detail: { ...detail, real: true, ...(incoming ? { incoming: true } : {}) },
      },
      delivered,
    )
  }
}
