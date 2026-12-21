/**
 * The network side of an Ethernet shield (step 9.12, ADR-092): a `W5100Host` that joins a W5100
 * chip to the simulated network (ADR-042/043/050) as a wired station behind the virtual router.
 *
 * - DHCP (`Ethernet.begin(mac)`) and DNS are answered here, as the router would: the lease is the
 *   router's lease for this station, a static IP is taken as it is.
 * - TCP and UDP sockets use the network model. The model carries structured messages, so MQTT
 *   (port 1883 or the built-in broker) and HTTP (the built-in mock, a browser/HTTP client talking
 *   to a sketch's `EthernetServer`) are translated from and to bytes (`wireCodecs.ts`); anything
 *   else, for example another board's `WiFiServer`, is plain bytes.
 * - The real-internet bridge (ADR-082) takes calls to hosts the user routed to the real internet:
 *   HTTP and MQTT, like a Wi-Fi board (no TLS: the W5100 has none).
 */
import {
  BROKER_HOST,
  MQTT_PORT,
  httpRequestSize,
  httpResponseSize,
  routeFor,
  sendPacket,
  utf8Encode,
  utf8Length,
  type HttpRequest,
  type HttpResponse,
  type MqttPacket,
  type NetworkModel,
  type TcpCallbacks,
  type TcpConnection,
} from '@cirku/sim-core'
import { RealMqttClient, type RealNetLink } from '../guest/realNet'
import { SockIr, SockState, W5100_SOCKETS, type W5100, type W5100Host } from './w5100'
import {
  HttpMessageParser,
  MqttStreamDecoder,
  encodeHttpRequest,
  encodeHttpResponse,
  encodeMqttPacket,
  toHttpRequest,
  toHttpResponse,
} from './wireCodecs'

const MS = 1_000_000n
/** Fake addresses handed out for names that live on the real internet (TEST-NET-3, RFC 5737). */
const REAL_IP_PREFIX = '203.0.113.'

type Codec = 'raw' | 'mqtt' | 'http-client' | 'http-server' | 'real-http' | 'real-mqtt'

interface SocketNet {
  protocol: 'tcp' | 'udp'
  port: number
  conn: TcpConnection | null
  codec: Codec
  /** Bytes waiting for room in the chip's receive buffer. */
  inbound: Uint8Array[]
  /** Datagrams waiting for room (UDP keeps boundaries). */
  inboundUdp: { ip: string; port: number; data: Uint8Array }[]
  peerClosed: boolean
  mqttIn: MqttStreamDecoder
  http: HttpMessageParser
  /** Real-internet target of this connection (name, port). */
  real: { host: string; port: number } | null
  realMqtt: RealMqttClient | null
  unlistenUdp: (() => void) | null
  /** Set once an HTTP response was sent on a server connection. */
  responded: boolean
}

function freshSocket(protocol: 'tcp' | 'udp', port: number): SocketNet {
  return {
    protocol,
    port,
    conn: null,
    codec: 'raw',
    inbound: [],
    inboundUdp: [],
    peerClosed: false,
    mqttIn: new MqttStreamDecoder(),
    http: new HttpMessageParser(),
    real: null,
    realMqtt: null,
    unlistenUdp: null,
    responded: false,
  }
}

function ipBytes(ip: string): number[] {
  return ip.split('.').map((n) => Number(n) & 0xff)
}

function bytesOf(data: unknown): Uint8Array | null {
  if (data instanceof Uint8Array) return data
  if (typeof data === 'string') return utf8Encode(data)
  if (Array.isArray(data)) return Uint8Array.from(data.map((b) => Number(b) & 0xff))
  return null
}

function isHttpRequest(d: unknown): d is HttpRequest {
  return typeof d === 'object' && d !== null && 'method' in d && 'path' in d
}

function isHttpResponse(d: unknown): d is HttpResponse {
  return typeof d === 'object' && d !== null && 'status' in d && 'body' in d
}

function isMqttPacket(d: unknown): d is MqttPacket {
  return typeof d === 'object' && d !== null && 'type' in d && !('method' in d)
}

export interface EthernetShieldNetOptions {
  readonly net: NetworkModel
  readonly stationId: string
  readonly chip: W5100
  readonly real?: RealNetLink
}

export class EthernetShieldNet implements W5100Host {
  readonly #net: NetworkModel
  readonly #station: string
  readonly #chip: W5100
  readonly #real: RealNetLink | null
  readonly #sockets: (SocketNet | null)[] = new Array<SocketNet | null>(W5100_SOCKETS).fill(null)
  readonly #tcpListeners = new Map<number, () => void>()
  readonly #realNames = new Map<string, string>()
  #nextRealIp = 10

  constructor(options: EthernetShieldNetOptions) {
    this.#net = options.net
    this.#station = options.stationId
    this.#chip = options.chip
    this.#real = options.real ?? null
    options.chip.host = this
  }

  get stationId(): string {
    return this.#station
  }

  /** MAC the sketch set (`aa:bb:...`), for the Network panel. */
  get mac(): string {
    return this.#chip.macAddress
  }

  /** Closes everything (project stopped or board reset). */
  dispose(): void {
    for (let s = 0; s < W5100_SOCKETS; s++) this.#drop(s)
    for (const off of this.#tcpListeners.values()) off()
    this.#tcpListeners.clear()
  }

  // ---------------------------------------------------------------- W5100Host

  addressChanged(): void {
    const ip = this.#chip.ipAddress
    if (ip === '0.0.0.0') return
    this.#net.attachWired(this.#station, { ip })
  }

  open(s: number, protocol: 'tcp' | 'udp', port: number): void {
    this.#drop(s)
    const sock = freshSocket(protocol, port)
    this.#sockets[s] = sock
    if (protocol === 'udp' && port > 0) {
      sock.unlistenUdp = this.#net.listenUdp(this.#station, port, {
        onDatagram: (d) => {
          const data = bytesOf(d.data)
          if (!data) return
          this.#pushDatagram(s, d.fromIp, d.fromPort, data)
        },
      })
    }
  }

  tcpListen(s: number, port: number): void {
    if (this.#tcpListeners.has(port)) return
    const off = this.#net.listenTcp(this.#station, port, {
      onConnection: (conn) => this.#accept(port, conn),
    })
    this.#tcpListeners.set(port, off)
  }

  tcpConnect(s: number, ip: string, port: number): void {
    const sock = this.#sockets[s]
    if (!sock) return
    const failNow = () => {
      this.#chip.raise(s, SockIr.TIMEOUT)
      this.#chip.setState(s, SockState.CLOSED)
    }
    const realName = this.#realNames.get(ip)
    if (realName !== undefined) {
      this.#connectReal(s, sock, realName, port, failNow)
      return
    }
    const known = this.#net.knowsHost(ip)
    if (!known && this.#real && routeFor(this.#real.policy, ip, port, false) === 'real') {
      this.#connectReal(s, sock, ip, port, failNow)
      return
    }
    sock.codec = this.#codecFor(ip, port)
    sock.conn = this.#net.connectTcp(this.#station, ip, port, {
      onOpen: (conn) => {
        if (this.#sockets[s] !== sock) return
        sock.conn = conn
        this.#chip.setPeer(s, ip, port)
        this.#chip.setState(s, SockState.ESTABLISHED)
        this.#chip.raise(s, SockIr.CON)
      },
      onData: (data) => this.#fromPeer(s, sock, data),
      onClose: (reason) => {
        if (this.#sockets[s] !== sock) return
        if (reason === 'closed' || reason === 'local') this.#peerClosed(s, sock)
        else if (this.#chip.state(s) === SockState.SYNSENT) failNow()
        else this.#peerClosed(s, sock)
      },
    })
  }

  tcpSend(s: number, data: Uint8Array): void {
    const sock = this.#sockets[s]
    if (!sock) return
    switch (sock.codec) {
      case 'raw':
        sock.conn?.send(Uint8Array.from(data), data.length, {
          app: 'TCP',
          summary: `${data.length} bytes`,
        })
        return
      case 'mqtt':
        for (const p of sock.mqttIn.push(data)) {
          if (sock.conn) sendPacket(sock.conn, p)
        }
        return
      case 'real-mqtt':
        for (const p of sock.mqttIn.push(data)) this.#realMqttPacket(s, sock, p)
        return
      case 'http-client':
      case 'real-http': {
        sock.http.push(data)
        const parsed = sock.http.message()
        if (!parsed) return
        sock.http.reset()
        const req = toHttpRequest(parsed)
        if (!req) return
        if (sock.codec === 'real-http') this.#realHttp(s, sock, req)
        else this.#sendRequest(sock, req)
        return
      }
      case 'http-server':
        this.#serverBytes(sock, data)
    }
  }

  close(s: number, graceful: boolean): void {
    const sock = this.#sockets[s]
    if (!sock) return
    if (graceful || sock.codec === 'http-server') this.#finishServerResponse(sock)
    this.#drop(s)
  }

  udpSend(s: number, ip: string, port: number, data: Uint8Array): void {
    const sock = this.#sockets[s]
    if (!sock) return
    if (port === 67) {
      this.#dhcp(s, data)
      return
    }
    if (port === 53) {
      this.#dns(s, ip, port, data)
      return
    }
    this.#net.sendUdp(this.#station, sock.port, ip, port, Uint8Array.from(data), data.length, {
      app: 'UDP',
      summary: `${data.length} bytes`,
    })
  }

  rxConsumed(s: number): void {
    this.#flush(s)
  }

  // ---------------------------------------------------------------- sockets

  #drop(s: number): void {
    const sock = this.#sockets[s]
    if (!sock) return
    this.#sockets[s] = null
    sock.unlistenUdp?.()
    sock.realMqtt?.disconnect()
    if (sock.conn?.open) sock.conn.close()
  }

  /** What a connection to `ip:port` carries on the simulated network. */
  #codecFor(ip: string, port: number): Codec {
    if (port === MQTT_PORT || this.#net.resolve(BROKER_HOST) === ip) return 'mqtt'
    if (port === 80 && this.#net.resolve('api.cirku.local') === ip) return 'http-client'
    return 'raw'
  }

  /** Bytes (or a structured message) from the other end of a socket. */
  #fromPeer(s: number, sock: SocketNet, data: unknown): void {
    if (this.#sockets[s] !== sock) return
    let bytes: Uint8Array | null = null
    if (isHttpResponse(data)) bytes = encodeHttpResponse(data)
    else if (isHttpRequest(data)) bytes = encodeHttpRequest(data)
    else if (isMqttPacket(data)) bytes = encodeMqttPacket(data)
    else bytes = bytesOf(data)
    if (bytes) this.#queueInbound(s, bytes)
  }

  #queueInbound(s: number, bytes: Uint8Array): void {
    const sock = this.#sockets[s]
    if (!sock) return
    sock.inbound.push(bytes)
    this.#flush(s)
  }

  /** Moves queued data into the chip's receive buffer as far as it fits. */
  #flush(s: number): void {
    const sock = this.#sockets[s]
    if (!sock) return
    if (sock.protocol === 'udp') {
      while (sock.inboundUdp.length > 0) {
        const d = sock.inboundUdp[0]!
        if (this.#chip.rxFree(s) < 8 + d.data.length) break
        sock.inboundUdp.shift()
        const head = [
          ...ipBytes(d.ip),
          (d.port >> 8) & 0xff,
          d.port & 0xff,
          (d.data.length >> 8) & 0xff,
          d.data.length & 0xff,
        ]
        this.#chip.rxPush(s, Uint8Array.from([...head, ...d.data]))
      }
      return
    }
    while (sock.inbound.length > 0) {
      const free = this.#chip.rxFree(s)
      if (free === 0) break
      const chunk = sock.inbound[0]!
      if (chunk.length <= free) {
        sock.inbound.shift()
        this.#chip.rxPush(s, chunk)
      } else {
        this.#chip.rxPush(s, chunk.subarray(0, free))
        sock.inbound[0] = chunk.subarray(free)
        break
      }
    }
    if (sock.peerClosed && sock.inbound.length === 0) this.#enterCloseWait(s)
  }

  #peerClosed(s: number, sock: SocketNet): void {
    sock.peerClosed = true
    sock.conn = null
    this.#flush(s)
    if (sock.inbound.length === 0) this.#enterCloseWait(s)
  }

  #enterCloseWait(s: number): void {
    const state = this.#chip.state(s)
    if (state === SockState.ESTABLISHED || state === SockState.SYNSENT) {
      this.#chip.setState(s, SockState.CLOSE_WAIT)
      this.#chip.raise(s, SockIr.DISCON)
    }
  }

  #pushDatagram(s: number, ip: string, port: number, data: Uint8Array): void {
    const sock = this.#sockets[s]
    if (!sock) return
    sock.inboundUdp.push({ ip, port, data })
    this.#flush(s)
  }

  // ---------------------------------------------------------------- server side

  #accept(port: number, conn: TcpConnection): TcpCallbacks {
    for (let s = 0; s < W5100_SOCKETS; s++) {
      const sock = this.#sockets[s]
      if (!sock || sock.protocol !== 'tcp' || this.#chip.state(s) !== SockState.LISTEN) continue
      if (sock.port !== port) continue
      sock.conn = conn
      sock.codec = 'raw'
      this.#chip.setPeer(s, conn.remoteIp, conn.remotePort)
      this.#chip.setState(s, SockState.ESTABLISHED)
      this.#chip.raise(s, SockIr.CON)
      return {
        onData: (data) => {
          if (isHttpRequest(data)) sock.codec = 'http-server'
          this.#fromPeer(s, sock, data)
        },
        onClose: () => {
          if (this.#sockets[s] === sock) this.#peerClosed(s, sock)
        },
      }
    }
    // Nobody is listening on a free socket: the connection is refused.
    queueMicrotask(() => conn.close())
    return {}
  }

  /** Bytes the sketch writes on a server connection that a browser/HTTP client opened. */
  #serverBytes(sock: SocketNet, data: Uint8Array): void {
    sock.http.push(data)
    const parsed = sock.http.message()
    if (!parsed || sock.responded) return
    this.#sendResponse(sock, toHttpResponse(parsed))
  }

  #finishServerResponse(sock: SocketNet): void {
    if (sock.codec !== 'http-server' || sock.responded || sock.http.size === 0) return
    const parsed = sock.http.message() ?? sock.http.finish()
    this.#sendResponse(sock, parsed ? toHttpResponse(parsed) : null)
  }

  #sendResponse(sock: SocketNet, response: HttpResponse | null): void {
    const conn = sock.conn
    if (!conn?.open) return
    sock.responded = true
    const res = response ?? { status: 500, headers: {}, body: '' }
    conn.send(res, httpResponseSize(res), {
      app: 'HTTP',
      summary: `${res.status} response`,
      detail: {
        status: res.status,
        headers: res.headers,
        payload: Array.from(utf8Encode(res.body).subarray(0, 1024)),
      },
    })
  }

  #sendRequest(sock: SocketNet, req: HttpRequest): void {
    sock.conn?.send(req, httpRequestSize(req), {
      app: 'HTTP',
      summary: `${req.method} ${req.host}${req.path}`,
      detail: {
        method: req.method,
        url: `http://${req.host}${req.path}`,
        headers: req.headers,
        payload: Array.from(utf8Encode(req.body).subarray(0, 1024)),
      },
    })
  }

  // ---------------------------------------------------------------- real internet

  #isOnline(): boolean {
    return this.#net.station(this.#station).status === 'connected'
  }

  #connectReal(s: number, sock: SocketNet, host: string, port: number, fail: () => void): void {
    if (!this.#real || !this.#isOnline()) {
      fail()
      return
    }
    sock.real = { host, port }
    sock.codec = port === MQTT_PORT || port === 8883 ? 'real-mqtt' : 'real-http'
    if (sock.codec === 'real-mqtt')
      sock.realMqtt = new RealMqttClient(this.#real, this.#net, this.#station)
    this.#net.after(2n * MS, () => {
      if (this.#sockets[s] !== sock) return
      this.#chip.setPeer(s, '203.0.113.1', port)
      this.#chip.setState(s, SockState.ESTABLISHED)
      this.#chip.raise(s, SockIr.CON)
    })
  }

  #realHttp(s: number, sock: SocketNet, req: HttpRequest): void {
    const link = this.#real
    const target = sock.real
    if (!link || !target) return
    const station = this.#station
    const net = this.#net
    const host = req.host || target.host
    const portPart = target.port === 80 ? '' : `:${target.port}`
    const url = `http://${host.split(':')[0]}${portPart}${req.path}`
    const remote = `${target.host}:${target.port}`
    const finish = (response: HttpResponse) => {
      if (this.#sockets[s] !== sock) return
      this.#queueInbound(s, encodeHttpResponse(response))
      this.#peerClosed(s, sock)
    }
    const log = (
      summary: string,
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
          detail: {
            method: req.method,
            url,
            real: true,
            ...(incoming ? { incoming: true } : {}),
            ...detail,
          },
        },
        true,
      )
    if (!link.limiter.take(station, net.nowNs)) {
      log(`${req.method} ${host}${req.path} blocked`, false, 0, { error: 'rate_limited' })
      finish({ status: 429, headers: {}, body: 'rate limited by Cirku' })
      return
    }
    log(`${req.method} ${host}${req.path}`, false, utf8Length(req.body) + 64, {
      headers: req.headers,
      payload: Array.from(utf8Encode(req.body).subarray(0, 1024)),
    })
    link.transport
      .http(station, {
        method: req.method,
        url,
        headers: { ...req.headers },
        body: req.body,
        timeoutMs: 5000,
      })
      .then((r) => {
        if (r.ok) {
          log(`${r.status} ${req.method} ${host}${req.path}`, true, utf8Length(r.body) + 64, {
            status: r.status,
            headers: r.headers,
            elapsedMs: r.elapsedMs,
            payload: Array.from(utf8Encode(r.body).subarray(0, 1024)),
          })
          finish({ status: r.status, headers: { ...r.headers }, body: r.body })
        } else {
          log(`${req.method} ${host}${req.path} failed`, true, 0, { error: r.error })
          finish({ status: 502, headers: {}, body: r.error })
        }
      })
      .catch((err: unknown) => {
        const error = `bridge: ${err instanceof Error ? err.message : String(err)}`
        log(`${req.method} ${host}${req.path} failed`, true, 0, { error })
        finish({ status: 502, headers: {}, body: error })
      })
  }

  /** `PubSubClient` bytes on a real-internet MQTT connection, through the bridge's client. */
  #realMqttPacket(s: number, sock: SocketNet, p: MqttPacket): void {
    const client = sock.realMqtt
    const target = sock.real
    if (!client || !target) return
    const send = (packet: MqttPacket) => this.#queueInbound(s, encodeMqttPacket(packet))
    switch (p.type) {
      case 'CONNECT':
        client.onConnect = (sessionPresent) =>
          send({ type: 'CONNACK', returnCode: 0, sessionPresent })
        client.onDisconnect = () => {
          if (client.lastReturnCode > 0)
            send({ type: 'CONNACK', returnCode: client.lastReturnCode, sessionPresent: false })
          if (this.#sockets[s] === sock) this.#peerClosed(s, sock)
        }
        client.onMessage = (m) =>
          send({
            type: 'PUBLISH',
            topic: m.topic,
            payload: m.payload,
            qos: m.qos,
            retain: m.retain,
            packetId: m.qos > 0 ? 1 : undefined,
          })
        client.connect({
          host: target.host,
          port: target.port,
          clientId: p.clientId,
          keepAliveS: p.keepAliveS,
          cleanSession: p.cleanSession,
          username: p.username,
          password: p.password,
          will: p.will,
        })
        return
      case 'PUBLISH':
        client.publish(p.topic, p.payload, p.qos, p.retain)
        if (p.qos === 1 && p.packetId !== undefined) send({ type: 'PUBACK', packetId: p.packetId })
        return
      case 'SUBSCRIBE':
        for (const f of p.filters) client.subscribe(f.filter, f.qos)
        send({ type: 'SUBACK', packetId: p.packetId, granted: p.filters.map((f) => f.qos) })
        return
      case 'UNSUBSCRIBE':
        for (const f of p.filters) client.unsubscribe(f)
        send({ type: 'UNSUBACK', packetId: p.packetId })
        return
      case 'PINGREQ':
        send({ type: 'PINGRESP' })
        return
      case 'DISCONNECT':
        client.disconnect()
        return
      default:
    }
  }

  // ---------------------------------------------------------------- the router: DHCP and DNS

  #replyUdp(s: number, fromIp: string, fromPort: number, data: Uint8Array): void {
    this.#net.after(2n * MS, () => this.#pushDatagram(s, fromIp, fromPort, data))
  }

  #dhcp(s: number, data: Uint8Array): void {
    if (data.length < 241) return
    const type = dhcpOption(data, 53)?.[0]
    if (type !== 1 && type !== 3) return // DISCOVER or REQUEST; RELEASE etc. need no answer
    const requested = dhcpOption(data, 50)
    // Plug the cable in: the router leases an address to this station.
    if (!this.#net.attachWired(this.#station)) return
    const info = this.#net.station(this.#station)
    if (!info.ip || !info.gateway) return
    const wanted = requested ? Array.from(requested).join('.') : null
    if (type === 3 && wanted && wanted !== info.ip) {
      // The sketch asked for another address (an old lease): NAK is the router's answer.
      this.#replyUdp(s, info.gateway, 67, buildDhcp(data, 6, info.ip, info.gateway))
      return
    }
    this.#replyUdp(s, info.gateway, 67, buildDhcp(data, type === 1 ? 2 : 5, info.ip, info.gateway))
  }

  #dns(s: number, serverIp: string, port: number, data: Uint8Array): void {
    if (data.length < 13) return
    const labels: string[] = []
    let at = 12
    while (at < data.length && data[at] !== 0) {
      const len = data[at]!
      labels.push(new TextDecoder().decode(data.subarray(at + 1, at + 1 + len)))
      at += len + 1
    }
    const qEnd = at + 1 + 4
    if (qEnd > data.length) return
    const name = labels.join('.')
    let ip = this.#net.resolve(name)
    if (ip === null && this.#real && !this.#net.knowsHost(name)) {
      const real =
        routeFor(this.#real.policy, name, 80, false) === 'real' ||
        routeFor(this.#real.policy, name, MQTT_PORT, false) === 'real'
      if (real) {
        ip = [...this.#realNames].find(([, n]) => n === name)?.[0] ?? null
        if (ip === null) {
          ip = `${REAL_IP_PREFIX}${this.#nextRealIp++}`
          this.#realNames.set(ip, name)
        }
      }
    }
    const question = data.subarray(12, qEnd)
    const head = [data[0]!, data[1]!, 0x81, ip ? 0x80 : 0x83, 0, 1, 0, ip ? 1 : 0, 0, 0, 0, 0]
    const answer = ip ? [0xc0, 0x0c, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, ...ipBytes(ip)] : []
    this.#replyUdp(s, serverIp, port, Uint8Array.from([...head, ...question, ...answer]))
  }
}

/** Value of DHCP option `code` in a BOOTP message, or null. */
function dhcpOption(msg: Uint8Array, code: number): Uint8Array | null {
  let at = 240
  while (at < msg.length) {
    const c = msg[at]!
    if (c === 255) return null
    if (c === 0) {
      at++
      continue
    }
    const len = msg[at + 1] ?? 0
    if (c === code) return msg.subarray(at + 2, at + 2 + len)
    at += 2 + len
  }
  return null
}

/** A DHCP reply (`type`: 2 OFFER, 5 ACK, 6 NAK) to the request `req`. */
function buildDhcp(req: Uint8Array, type: number, yiaddr: string, router: string): Uint8Array {
  const out = new Uint8Array(240)
  out[0] = 2
  out[1] = 1
  out[2] = 6
  out.set(req.subarray(4, 8), 4) // xid
  out.set(req.subarray(10, 12), 10) // flags
  if (type !== 6) out.set(ipBytes(yiaddr), 16)
  out.set(ipBytes(router), 20) // siaddr
  out.set(req.subarray(28, 44), 28) // chaddr
  out.set([0x63, 0x82, 0x53, 0x63], 236)
  const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
  const opts: number[] = [53, 1, type, 54, 4, ...ipBytes(router)]
  if (type !== 6) {
    opts.push(51, 4, ...u32(86400), 58, 4, ...u32(43200), 59, 4, ...u32(75600))
    opts.push(1, 4, 255, 255, 255, 0, 3, 4, ...ipBytes(router), 6, 4, ...ipBytes(router))
  }
  opts.push(255)
  return Uint8Array.from([...out, ...opts])
}
