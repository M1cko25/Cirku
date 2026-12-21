import type { SimVec3 } from '@cirku/parts/sdk'
import { createRng, deriveSeed, type Rng } from '../rng'
import type { SimDevice, SimSliceContext } from '../scheduler'
import { intersectRayAabb } from '../world/walkingPerson'
import type { WorldObstacleBox } from '../world/worldSimulation'

/**
 * Deterministic network model (step 5.3, ADR-042). Message-level, not byte-level: every packet is a
 * structured payload with a realistic size in bytes, delivered after a latency that depends on the
 * hops it crosses (Wi-Fi station <-> access point, router <-> wired host), its size and the link
 * bandwidth. Wi-Fi links lose packets as the signal weakens; TCP turns a loss into a retransmission
 * (later, still in order), UDP drops it.
 *
 * RSSI uses a log-distance path loss model at 2.4 GHz plus a fixed attenuation for every wall the
 * straight line between the antennas crosses (line of sight against the world's obstacle boxes).
 * All randomness comes from a seeded RNG; time is the scheduler's virtual nanoseconds.
 */

export type WallMaterial = 'glass' | 'wood' | 'drywall' | 'brick' | 'concrete' | 'metal'

/** Attenuation in dB for one wall crossed at 2.4 GHz (typical published figures, rounded). */
export const WALL_ATTENUATION_DB: Readonly<Record<WallMaterial, number>> = {
  glass: 2,
  wood: 4,
  drywall: 5,
  brick: 10,
  concrete: 15,
  metal: 30,
}

/** A world obstacle as the radio sees it. Walls default to drywall, doors to wood. */
export interface NetworkObstacle extends WorldObstacleBox {
  readonly material?: WallMaterial
}

export function obstacleMaterial(o: NetworkObstacle): WallMaterial | null {
  if (o.material) return o.material
  switch (o.kind) {
    case 'wall':
      return 'drywall'
    case 'door':
      return 'wood'
    case 'window':
      return 'glass'
    default:
      return null // furniture, people: ignored by the radio model
  }
}

/** Loss at 1 m for 2.4 GHz: 40 dB free space plus ~15 dB typical antenna, body and housing losses. */
export const PATH_LOSS_AT_1M_DB = 55
/** Indoor path loss exponent (2 = free space; ~3 in furnished rooms). Calibrated: -44 dBm at 2 m, -65 dBm at 10 m. */
export const PATH_LOSS_EXPONENT = 3.0
/** Below this a station cannot associate; a connected one drops off. */
export const MIN_ASSOCIATE_RSSI_DBM = -88
export const DISCONNECT_RSSI_DBM = -92
/** Default Wi-Fi throughput between a station and its AP (bits / s). */
export const DEFAULT_WIFI_BANDWIDTH_BPS = 20_000_000
/** Default one-way latency of the radio hop and of the router <-> wired host hop. */
export const DEFAULT_WIFI_LATENCY_NS = 2_000_000n
export const DEFAULT_WIRED_LATENCY_NS = 500_000n
/** TCP retransmission timeout used when a segment is lost. */
export const TCP_RTO_NS = 200_000_000n
/** A segment lost this many times in a row closes the connection (link_lost). */
export const TCP_MAX_RETRANSMITS = 10
/** How often RSSI is re-evaluated for connected stations. */
export const RSSI_UPDATE_NS = 100_000_000n

export interface AccessPointConfig {
  readonly id: string
  readonly ssid: string
  /** Empty or missing = open network. */
  readonly password?: string
  readonly position: SimVec3
  readonly channel?: number
  readonly txPowerDbm?: number
  readonly enabled?: boolean
  /** Third octet of the AP's 192.168.x.0/24 LAN (default: assigned in order, from 1). */
  readonly subnet?: number
  readonly bandwidthBps?: number
  readonly latencyNs?: bigint
  /** Extra packet loss on this AP's radio hop, 0..1 (fault injection, 5.7). */
  readonly extraLoss?: number
}

export interface StationConfig {
  readonly id: string
  readonly position: SimVec3
  /** DNS name `<hostname>.local` (default: the id). */
  readonly hostname?: string
  /**
   * A wired device (an Ethernet shield, 9.12): plugged into a router's LAN port instead of
   * associating over radio. No RSSI, no radio loss, wired latency; `attachWired` joins it.
   */
  readonly wired?: boolean
}

export type StationStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'no_ap'
  | 'wrong_password'
  | 'connection_lost'
  | 'disconnected'

export interface StationInfo {
  readonly id: string
  readonly wired: boolean
  readonly status: StationStatus
  readonly ssid: string | null
  readonly apId: string | null
  readonly ip: string | null
  readonly gateway: string | null
  readonly rssiDbm: number | null
  readonly packetsIn: number
  readonly packetsOut: number
  readonly bytesIn: number
  readonly bytesOut: number
}

export type NetworkProtocol = 'tcp' | 'udp'

/** What the packet inspector shows (5.5). Filled by whoever sends the packet. */
export interface PacketMeta {
  readonly app?: 'MQTT' | 'HTTP' | 'TCP' | 'UDP' | 'WIFI'
  /** e.g. "PUBLISH home/temp" or "GET /api/time". */
  readonly summary?: string
  /** Message details for the packet inspector's detail pane. */
  readonly detail?: PacketDetail
}

/** What the packet inspector shows when a row is opened (5.5). */
export interface PacketDetail {
  readonly topic?: string
  /** Payload bytes (first 1 KiB). */
  readonly payload?: readonly number[]
  readonly qos?: number
  readonly retained?: boolean
  readonly method?: string
  readonly url?: string
  readonly status?: number
  readonly headers?: Readonly<Record<string, string>>
  /** Sent to or received from the real internet through the bridge (8.5), not the simulation. */
  readonly real?: boolean
  /** Why a real call failed, as the firmware sees it ("dns", "timeout", "tls", "refused", ...). */
  readonly error?: string
  /** Wall-clock time of a real call, request to response. */
  readonly elapsedMs?: number
  /** A real-internet row coming back to the board (response, MQTT message), not a call it made. */
  readonly incoming?: boolean
}

export interface PacketLogEntry {
  readonly seq: number
  readonly sentNs: bigint
  /** Delivery time; null when the packet was dropped. */
  readonly deliveredNs: bigint | null
  readonly from: string
  readonly to: string
  /** `wifi` rows are association events (connected, disconnected, failed), not packets. */
  readonly protocol: NetworkProtocol | 'wifi'
  readonly port: number
  readonly size: number
  readonly app: string
  readonly summary: string
  /** Lost on the radio and re-sent (TCP) this many times. */
  readonly retransmits: number
  readonly detail?: PacketDetail
}

export interface Datagram {
  readonly fromIp: string
  readonly fromPort: number
  readonly data: unknown
  readonly size: number
}

export interface TcpCallbacks {
  onOpen?(conn: TcpConnection): void
  onData?(data: unknown, size: number, conn: TcpConnection): void
  /** `reason`: 'closed' (peer closed), 'refused', 'unreachable', 'link_lost', 'local'. */
  onClose?(reason: string, conn: TcpConnection): void
}

export interface TcpListener {
  /** A new incoming connection; return the callbacks for it. */
  onConnection(conn: TcpConnection): TcpCallbacks
}

export interface UdpListener {
  onDatagram(d: Datagram, reply: (data: unknown, size: number, meta?: PacketMeta) => void): void
}

export interface TcpConnection {
  readonly id: number
  readonly localNode: string
  readonly remoteIp: string
  readonly remotePort: number
  readonly open: boolean
  send(data: unknown, size: number, meta?: PacketMeta): void
  close(): void
}

interface AccessPointState {
  cfg: AccessPointConfig
  subnet: number
  nextHostOctet: number
  leases: Map<string, string>
}

interface StationState {
  cfg: StationConfig
  status: StationStatus
  ssid: string | null
  password: string
  apId: string | null
  ip: string | null
  rssiDbm: number | null
  /** When a pending association completes. */
  connectAtNs: bigint | null
  packetsIn: number
  packetsOut: number
  bytesIn: number
  bytesOut: number
  /** Re-join after a lost link, like ESP32 auto-reconnect and Raspberry Pi OS (until wifiDisconnect). */
  autoReconnect: boolean
  /** The app's Disconnect switch: the radio link is cut until restored (fault, 5.7). */
  linkCut: boolean
  /** Wired device: wants a LAN port on a router (re-joins when the router is back). */
  wiredWant: { readonly apId: string | null; readonly ip: string | null } | null
}

/** Delay between re-join attempts of a station that lost its network. */
export const RECONNECT_INTERVAL_NS = 1_000_000_000n

interface ScheduledOutage {
  readonly apId: string
  readonly startNs: bigint
  readonly endNs: bigint
  started: boolean
}

interface HostState {
  name: string
  ip: string
}

interface Endpoint {
  /** Node id (station id or host name) that owns the endpoint. */
  node: string
  ip: string
}

interface PendingDelivery {
  atNs: bigint
  seq: number
  run: () => void
}

interface ConnectionSide {
  conn: TcpConnectionImpl
  callbacks: TcpCallbacks
  /** Latest delivery time scheduled towards this side, so segments stay in order. */
  lastArrivalNs: bigint
}

class TcpConnectionImpl implements TcpConnection {
  open = false
  peer: TcpConnectionImpl | null = null
  side: ConnectionSide | null = null
  constructor(
    readonly model: NetworkModel,
    readonly id: number,
    readonly localNode: string,
    readonly localIp: string,
    readonly localPort: number,
    readonly remoteIp: string,
    readonly remotePort: number,
  ) {}
  send(data: unknown, size: number, meta?: PacketMeta): void {
    if (!this.open || !this.peer) return
    this.model._sendSegment(this, data, size, meta)
  }
  close(): void {
    if (!this.open) return
    this.model._closeConnection(this, 'local')
  }
}

export interface NetworkModelOptions {
  readonly seed?: number
  readonly obstacles?: readonly NetworkObstacle[]
  /** Keep at most this many packet log entries (default 2000). */
  readonly logLimit?: number
}

const TCP_HEADER_BYTES = 40
const UDP_HEADER_BYTES = 28

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** Loss probability of one radio hop for a given signal (plus the AP's extra loss). */
export function radioLossProbability(rssiDbm: number, extra = 0): number {
  let p: number
  if (rssiDbm >= -67) p = 0
  else if (rssiDbm <= DISCONNECT_RSSI_DBM) p = 1
  else {
    // Smoothly from 0 at -67 dBm to 0.5 at -88 dBm and 1 at -92 dBm.
    const x = (-67 - rssiDbm) / (-67 - DISCONNECT_RSSI_DBM)
    p = Math.min(1, x * x * 0.9)
  }
  return Math.min(1, p + extra)
}

export class NetworkModel implements SimDevice {
  readonly id = 'network'
  /** Deliveries happen before any device runs in a slice. */
  readonly priority = -1000

  #rng: Rng
  readonly #seed: number
  #obstacles: NetworkObstacle[]
  readonly #aps = new Map<string, AccessPointState>()
  readonly #stations = new Map<string, StationState>()
  readonly #hosts = new Map<string, HostState>()
  readonly #tcpListeners = new Map<string, TcpListener>()
  readonly #udpListeners = new Map<string, UdpListener>()
  readonly #queue: PendingDelivery[] = []
  #seq = 0
  #nowNs = 0n
  #nextRssiUpdateNs = 0n
  #nextConnId = 1
  #nextEphemeralPort = 49152
  readonly #connections = new Set<TcpConnectionImpl>()
  readonly #log: PacketLogEntry[] = []
  readonly #logLimit: number
  #logSeq = 0
  readonly #packetListeners = new Set<(entry: PacketLogEntry) => void>()
  readonly #outages: ScheduledOutage[] = []
  #nextSubnet = 1

  constructor(options: NetworkModelOptions = {}) {
    this.#seed = options.seed ?? 1
    this.#rng = createRng(deriveSeed(this.#seed, 'network'))
    this.#obstacles = [...(options.obstacles ?? [])]
    this.#logLimit = options.logLimit ?? 2000
  }

  get nowNs(): bigint {
    return this.#nowNs
  }

  // ---------------------------------------------------------------- topology

  setObstacles(obstacles: readonly NetworkObstacle[]): void {
    this.#obstacles = [...obstacles]
  }

  upsertAccessPoint(cfg: AccessPointConfig): void {
    const existing = this.#aps.get(cfg.id)
    if (existing) {
      const wasEnabled = existing.cfg.enabled !== false
      existing.cfg = cfg
      if (wasEnabled && cfg.enabled === false) this.#dropStationsOf(cfg.id, 'connection_lost')
      return
    }
    const subnet = cfg.subnet ?? this.#nextSubnet++
    this.#aps.set(cfg.id, { cfg, subnet, nextHostOctet: 100, leases: new Map() })
  }

  removeAccessPoint(id: string): void {
    this.#dropStationsOf(id, 'connection_lost')
    this.#aps.delete(id)
  }

  setAccessPointEnabled(id: string, enabled: boolean): void {
    const ap = this.#aps.get(id)
    if (ap) this.upsertAccessPoint({ ...ap.cfg, enabled })
  }

  accessPoints(): readonly AccessPointConfig[] {
    return [...this.#aps.values()].map((a) => a.cfg)
  }

  addStation(cfg: StationConfig): void {
    if (this.#stations.has(cfg.id)) throw new Error(`Station "${cfg.id}" already exists`)
    this.#stations.set(cfg.id, {
      cfg,
      status: 'idle',
      ssid: null,
      password: '',
      apId: null,
      ip: null,
      rssiDbm: null,
      connectAtNs: null,
      packetsIn: 0,
      packetsOut: 0,
      bytesIn: 0,
      bytesOut: 0,
      autoReconnect: false,
      linkCut: false,
      wiredWant: null,
    })
  }

  /**
   * Plugs a wired station into a router's LAN port (`apId`, default the first enabled router in
   * id order): it gets that router's DHCP lease, or `ip` when the device has a static address.
   * Returns false when there is no router to plug into (the device stays offline and keeps
   * trying while the project runs).
   */
  attachWired(stationId: string, options: { apId?: string; ip?: string } = {}): boolean {
    const st = this.#mustStation(stationId)
    st.wiredWant = { apId: options.apId ?? null, ip: options.ip ?? null }
    return this.#tryAttachWired(st)
  }

  /** Unplugs the cable (the device keeps no want, so it is not re-attached by itself). */
  detachWired(stationId: string): void {
    const st = this.#mustStation(stationId)
    st.wiredWant = null
    if (st.apId) this.#disassociate(st, 'disconnected')
  }

  #tryAttachWired(st: StationState): boolean {
    const want = st.wiredWant
    if (!want || st.linkCut) return false
    const ap = want.apId
      ? this.#aps.get(want.apId)
      : this.#sortedAps().find((a) => a.cfg.enabled !== false)
    if (!ap || ap.cfg.enabled === false) return false
    let ip = want.ip
    if (!ip) {
      ip = ap.leases.get(st.cfg.id) ?? null
      if (!ip) {
        ip = `192.168.${ap.subnet}.${ap.nextHostOctet++}`
        ap.leases.set(st.cfg.id, ip)
      }
    }
    if (st.apId === ap.cfg.id && st.ip === ip && st.status === 'connected') return true
    st.apId = ap.cfg.id
    st.ssid = null
    st.ip = ip
    st.rssiDbm = null
    st.status = 'connected'
    this.#logWifi(st.cfg.id, ap.cfg.id, `cable connected to ${ap.cfg.ssid} router (${ip})`, true)
    return true
  }

  /** Cuts (or restores) a station's radio link while running: the Disconnect switch (5.7). */
  setStationLinkCut(id: string, cut: boolean): void {
    const st = this.#mustStation(id)
    if (st.linkCut === cut) return
    st.linkCut = cut
    if (cut) {
      if (st.apId) this.#disassociate(st, 'connection_lost')
      else if (st.connectAtNs !== null) st.status = 'connection_lost'
    } else if (st.cfg.wired) {
      // Plugged back in: advanceTo re-attaches it.
    } else if (st.autoReconnect && !st.apId) {
      st.status = 'connecting'
      st.connectAtNs = this.#nowNs + 300_000_000n
    }
  }

  isStationLinkCut(id: string): boolean {
    return this.#mustStation(id).linkCut
  }

  /**
   * Router outage (5.7): the access point is off from `startNs` for `durationNs` (simulated time);
   * `startNs` at or before now means "turn off now". Stations re-join when it is back.
   */
  scheduleOutage(apId: string, startNs: bigint, durationNs: bigint): void {
    const start = startNs < this.#nowNs ? this.#nowNs : startNs
    this.#outages.push({ apId, startNs: start, endNs: start + durationNs, started: false })
    this.#outages.sort((a, b) => (a.startNs < b.startNs ? -1 : a.startNs > b.startNs ? 1 : 0))
    if (start <= this.#nowNs) this.#runOutages(this.#nowNs)
  }

  /** Drops the router's scheduled and running outages (it stays as it is now). */
  cancelOutages(apId: string): void {
    for (let i = this.#outages.length - 1; i >= 0; i--) {
      if (this.#outages[i]!.apId === apId) this.#outages.splice(i, 1)
    }
  }

  /** Outages not finished yet (NETWORK panel). */
  outages(): { apId: string; startNs: bigint; endNs: bigint; active: boolean }[] {
    return this.#outages.map((o) => ({
      apId: o.apId,
      startNs: o.startNs,
      endNs: o.endNs,
      active: o.started,
    }))
  }

  #runOutages(nowNs: bigint): void {
    for (const o of [...this.#outages]) {
      if (!o.started && o.startNs <= nowNs) {
        o.started = true
        this.setAccessPointEnabled(o.apId, false)
      }
      if (o.started && o.endNs <= nowNs) {
        this.#outages.splice(this.#outages.indexOf(o), 1)
        // Back on unless another outage of the same router is still running.
        if (!this.#outages.some((x) => x.apId === o.apId && x.started)) {
          this.setAccessPointEnabled(o.apId, true)
        }
      }
    }
  }

  setStationPosition(id: string, position: SimVec3): void {
    const st = this.#stations.get(id)
    if (st) st.cfg = { ...st.cfg, position }
  }

  /** A wired host on the routers' network (e.g. `broker.cirku.local`), reachable from every AP. */
  addHost(name: string, ip: string): void {
    this.#hosts.set(name, { name, ip })
  }

  // ---------------------------------------------------------------- radio

  /** Received signal at `position` from an AP (dBm), with walls on the line of sight. */
  rssiAt(position: SimVec3, apId: string): number | null {
    const ap = this.#aps.get(apId)
    if (!ap || ap.cfg.enabled === false) return null
    const from = ap.cfg.position
    const dx = position[0] - from[0]
    const dy = position[1] - from[1]
    const dz = position[2] - from[2]
    const dist = Math.max(0.1, Math.hypot(dx, dy, dz))
    let loss = PATH_LOSS_AT_1M_DB + 10 * PATH_LOSS_EXPONENT * Math.log10(Math.max(1, dist))
    const dir: SimVec3 = [dx / dist, dy / dist, dz / dist]
    for (const o of this.#obstacles) {
      if (o.enabled === false) continue
      const material = obstacleMaterial(o)
      if (!material) continue
      // A wall that contains one of the antennas does not count (devices mounted on it).
      if (inside(from, o) || inside(position, o)) continue
      if (intersectRayAabb(from, dir, o.min, o.max, dist) !== null) {
        loss += WALL_ATTENUATION_DB[material]
      }
    }
    const tx = ap.cfg.txPowerDbm ?? 20
    return Math.round((tx - loss) * 10) / 10
  }

  /** Visible networks from a station, strongest first (WiFi.scanNetworks). */
  scan(stationId: string): { ssid: string; apId: string; rssiDbm: number; open: boolean }[] {
    const st = this.#mustStation(stationId)
    const out: { ssid: string; apId: string; rssiDbm: number; open: boolean }[] = []
    for (const ap of this.#sortedAps()) {
      const rssi = this.rssiAt(st.cfg.position, ap.cfg.id)
      if (rssi === null || rssi < DISCONNECT_RSSI_DBM) continue
      out.push({ ssid: ap.cfg.ssid, apId: ap.cfg.id, rssiDbm: rssi, open: !ap.cfg.password })
    }
    return out.sort((a, b) => b.rssiDbm - a.rssiDbm || compareAscii(a.apId, b.apId))
  }

  /** WiFi.begin: association completes (or fails) a few hundred ms later. */
  wifiBegin(stationId: string, ssid: string, password = ''): void {
    const st = this.#mustStation(stationId)
    if (st.apId) this.#disassociate(st, 'disconnected')
    st.ssid = ssid
    st.password = password
    st.autoReconnect = true
    st.status = 'connecting'
    // Scan + authentication + DHCP: 300–500 ms.
    const jitterMs = Math.floor(this.#rng.next() * 200)
    st.connectAtNs = this.#nowNs + BigInt(300 + jitterMs) * 1_000_000n
  }

  wifiDisconnect(stationId: string): void {
    const st = this.#mustStation(stationId)
    st.autoReconnect = false
    this.#disassociate(st, 'disconnected')
    st.connectAtNs = null
  }

  station(id: string): StationInfo {
    const st = this.#mustStation(id)
    const ap = st.apId ? this.#aps.get(st.apId) : null
    return {
      id,
      wired: st.cfg.wired === true,
      status: st.status,
      ssid: st.status === 'connected' ? st.ssid : null,
      apId: st.apId,
      ip: st.ip,
      gateway: ap ? `192.168.${ap.subnet}.1` : null,
      rssiDbm: st.rssiDbm,
      packetsIn: st.packetsIn,
      packetsOut: st.packetsOut,
      bytesIn: st.bytesIn,
      bytesOut: st.bytesOut,
    }
  }

  stations(): StationInfo[] {
    return [...this.#stations.keys()].sort(compareAscii).map((id) => this.station(id))
  }

  /**
   * True if `name` is a node of the simulated network: a named host, a station's hostname or the
   * IP of a host, station or AP gateway. The real-network bridge (8.1) never takes those.
   */
  knowsHost(name: string): boolean {
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(name)) return this.resolve(name) !== null
    for (const h of this.#hosts.values()) if (h.ip === name) return true
    for (const st of this.#stations.values()) if (st.ip === name) return true
    for (const ap of this.#aps.values()) if (`192.168.${ap.subnet}.1` === name) return true
    return false
  }

  /** DNS: hosts, `<hostname>.local` for stations, or a dotted IP as is. */
  resolve(name: string): string | null {
    if (/^\d+\.\d+\.\d+\.\d+$/.test(name)) return name
    const host = this.#hosts.get(name)
    if (host) return host.ip
    for (const st of this.#stations.values()) {
      const hn = st.cfg.hostname ?? st.cfg.id
      if (st.ip && (name === `${hn}.local` || name === hn)) return st.ip
    }
    return null
  }

  // ---------------------------------------------------------------- transport

  listenTcp(node: string, port: number, listener: TcpListener): () => void {
    const key = `${node}:${port}`
    this.#tcpListeners.set(key, listener)
    return () => {
      if (this.#tcpListeners.get(key) === listener) this.#tcpListeners.delete(key)
    }
  }

  listenUdp(node: string, port: number, listener: UdpListener): () => void {
    const key = `${node}:${port}`
    this.#udpListeners.set(key, listener)
    return () => {
      if (this.#udpListeners.get(key) === listener) this.#udpListeners.delete(key)
    }
  }

  /** Opens a TCP connection from a node to `host:port` (SYN / SYN-ACK take one round trip). */
  connectTcp(fromNode: string, host: string, port: number, callbacks: TcpCallbacks): TcpConnection {
    const from = this.#endpointOf(fromNode)
    const remoteIp = this.resolve(host) ?? '0.0.0.0'
    const conn = new TcpConnectionImpl(
      this,
      this.#nextConnId++,
      fromNode,
      from?.ip ?? '0.0.0.0',
      this.#nextEphemeralPort++,
      remoteIp,
      port,
    )
    conn.side = { conn, callbacks, lastArrivalNs: 0n }
    const target = this.#nodeByIp(remoteIp)
    const fail = (reason: string) =>
      this.#schedule(this.#nowNs + 1_000_000n, () => callbacks.onClose?.(reason, conn))
    if (!from || !target) {
      fail(from ? 'unreachable' : 'no_network')
      return conn
    }
    const rtt = this.#oneWay(from.node, target.node, TCP_HEADER_BYTES)
    const back = this.#oneWay(target.node, from.node, TCP_HEADER_BYTES)
    if (rtt === null || back === null) {
      fail('unreachable')
      return conn
    }
    this.#schedule(this.#nowNs + rtt.delayNs, () => {
      const listener = this.#tcpListeners.get(`${target.node}:${port}`)
      if (!listener) {
        this.#schedule(this.#nowNs + back.delayNs, () => callbacks.onClose?.('refused', conn))
        return
      }
      const server = new TcpConnectionImpl(
        this,
        this.#nextConnId++,
        target.node,
        remoteIp,
        port,
        from.ip,
        conn.localPort,
      )
      server.peer = conn
      conn.peer = server
      server.open = true
      server.side = { conn: server, callbacks: {}, lastArrivalNs: 0n }
      this.#connections.add(server)
      server.side.callbacks = listener.onConnection(server)
      this.#schedule(this.#nowNs + back.delayNs, () => {
        if (!server.open) return
        conn.open = true
        this.#connections.add(conn)
        callbacks.onOpen?.(conn)
      })
    })
    return conn
  }

  sendUdp(
    fromNode: string,
    fromPort: number,
    host: string,
    port: number,
    data: unknown,
    size: number,
    meta?: PacketMeta,
  ): void {
    const from = this.#endpointOf(fromNode)
    const ip = this.resolve(host)
    const target = ip ? this.#nodeByIp(ip) : null
    const total = size + UDP_HEADER_BYTES
    if (!from || !target) return
    const hop = this.#oneWay(from.node, target.node, total)
    this.#count(from.node, target.node, total)
    const seq = this.#logSeq
    if (!hop || this.#lost(from.node, target.node)) {
      this.#logPacket(from.node, target.node, 'udp', port, total, meta, null, 0, seq)
      return
    }
    const atNs = this.#nowNs + hop.delayNs
    this.#logPacket(from.node, target.node, 'udp', port, total, meta, atNs, 0, seq)
    this.#schedule(atNs, () => {
      const listener = this.#udpListeners.get(`${target.node}:${port}`)
      listener?.onDatagram({ fromIp: from.ip, fromPort, data, size }, (d, s, m) =>
        this.sendUdp(target.node, port, from.ip, fromPort, d, s, m),
      )
    })
  }

  /** @internal */
  _sendSegment(conn: TcpConnectionImpl, data: unknown, size: number, meta?: PacketMeta): void {
    const peer = conn.peer!
    const total = size + TCP_HEADER_BYTES
    const hop = this.#oneWay(conn.localNode, peer.localNode, total)
    if (!hop) {
      this._closeConnection(conn, 'link_lost')
      return
    }
    this.#count(conn.localNode, peer.localNode, total)
    // A lost segment is re-sent after the RTO; TCP keeps the stream in order.
    let delay = hop.delayNs
    let retransmits = 0
    while (this.#lost(conn.localNode, peer.localNode) && retransmits < TCP_MAX_RETRANSMITS) {
      retransmits++
      // Exponential backoff, capped at 3.2 s.
      delay += TCP_RTO_NS << BigInt(Math.min(retransmits - 1, 4))
    }
    if (retransmits === TCP_MAX_RETRANSMITS) {
      this.#logPacket(
        conn.localNode,
        peer.localNode,
        'tcp',
        conn.remotePort,
        total,
        meta,
        null,
        retransmits,
      )
      this._closeConnection(conn, 'link_lost')
      return
    }
    const peerSide = peer.side!
    let atNs = this.#nowNs + delay
    if (atNs <= peerSide.lastArrivalNs) atNs = peerSide.lastArrivalNs + 1n
    peerSide.lastArrivalNs = atNs
    this.#logPacket(
      conn.localNode,
      peer.localNode,
      'tcp',
      conn.remotePort,
      total,
      meta,
      atNs,
      retransmits,
    )
    this.#schedule(atNs, () => {
      if (!peer.open) return
      peerSide.callbacks.onData?.(data, size, peer)
    })
  }

  /** @internal */
  _closeConnection(conn: TcpConnectionImpl, reason: string): void {
    if (!conn.open) return
    conn.open = false
    this.#connections.delete(conn)
    const peer = conn.peer
    if (reason !== 'local') conn.side?.callbacks.onClose?.(reason, conn)
    else conn.side?.callbacks.onClose?.('local', conn)
    if (peer && peer.open) {
      const hop = this.#oneWay(conn.localNode, peer.localNode, TCP_HEADER_BYTES)
      const peerSide = peer.side!
      let atNs = this.#nowNs + (hop?.delayNs ?? 1_000_000n)
      if (atNs <= peerSide.lastArrivalNs) atNs = peerSide.lastArrivalNs + 1n
      this.#schedule(atNs, () => {
        if (!peer.open) return
        peer.open = false
        this.#connections.delete(peer)
        peerSide.callbacks.onClose?.(reason === 'local' ? 'closed' : reason, peer)
      })
    }
  }

  /** Runs `fn` after `delayNs` of sim time (timers for services and clients). */
  after(delayNs: bigint, fn: () => void): void {
    this.#schedule(this.#nowNs + delayNs, fn)
  }

  // ---------------------------------------------------------------- packet log

  /**
   * Logs a packet that did not travel through the model, such as a real-internet call (8.5), so
   * the packet inspector shows it with the simulated ones. `delivered` false = it failed.
   */
  logExternal(
    from: string,
    to: string,
    port: number,
    size: number,
    meta: PacketMeta,
    delivered: boolean,
  ): void {
    this.#logPacket(from, to, 'tcp', port, size, meta, delivered ? this.#nowNs : null, 0)
  }

  packetLog(): readonly PacketLogEntry[] {
    return this.#log
  }

  onPacket(listener: (entry: PacketLogEntry) => void): () => void {
    this.#packetListeners.add(listener)
    return () => this.#packetListeners.delete(listener)
  }

  // ---------------------------------------------------------------- SimDevice

  stepSlice(ctx: SimSliceContext): void {
    this.advanceTo(ctx.startNs)
    // Everything due before the end of this slice is delivered now, so devices see it this slice.
    this.#deliverUntil(ctx.endNs)
    this.#nowNs = ctx.startNs
  }

  /** Moves the model's clock (associations, RSSI) without delivering future packets. */
  advanceTo(nowNs: bigint): void {
    this.#nowNs = nowNs
    if (this.#outages.length > 0) this.#runOutages(nowNs)
    for (const st of this.#sortedStations()) {
      if (st.connectAtNs !== null && st.connectAtNs <= nowNs) {
        st.connectAtNs = null
        this.#completeAssociation(st)
      }
      if (st.wiredWant && !st.apId) this.#tryAttachWired(st)
    }
    if (nowNs >= this.#nextRssiUpdateNs) {
      this.#nextRssiUpdateNs = nowNs + RSSI_UPDATE_NS
      for (const st of this.#sortedStations()) {
        if (st.status !== 'connected' || !st.apId || st.cfg.wired) continue
        const rssi = this.rssiAt(st.cfg.position, st.apId)
        st.rssiDbm = rssi
        if (rssi === null || rssi < DISCONNECT_RSSI_DBM) this.#disassociate(st, 'connection_lost')
      }
    }
  }

  /** Runs every delivery due strictly before `endNs` (also for headless use without a scheduler). */
  #deliverUntil(endNs: bigint): void {
    while (this.#queue.length > 0 && this.#queue[0]!.atNs < endNs) {
      const item = this.#queue.shift()!
      this.#nowNs = item.atNs
      item.run()
    }
  }

  reset(): void {
    this.#rng = createRng(deriveSeed(this.#seed, 'network'))
    this.#queue.length = 0
    this.#log.length = 0
    this.#nowNs = 0n
    this.#nextRssiUpdateNs = 0n
    this.#outages.length = 0
    for (const c of this.#connections) c.open = false
    this.#connections.clear()
    for (const st of this.#stations.values()) {
      st.status = 'idle'
      st.apId = null
      st.ip = null
      st.rssiDbm = null
      st.connectAtNs = null
      st.autoReconnect = false
      st.linkCut = false
      st.wiredWant = null
      st.packetsIn = st.packetsOut = st.bytesIn = st.bytesOut = 0
    }
    for (const ap of this.#aps.values()) {
      ap.leases.clear()
      ap.nextHostOctet = 100
    }
  }

  // ---------------------------------------------------------------- internals

  #mustStation(id: string): StationState {
    const st = this.#stations.get(id)
    if (!st) throw new Error(`Unknown network station "${id}"`)
    return st
  }

  #sortedStations(): StationState[] {
    return [...this.#stations.values()].sort((a, b) => compareAscii(a.cfg.id, b.cfg.id))
  }

  #sortedAps(): AccessPointState[] {
    return [...this.#aps.values()].sort((a, b) => compareAscii(a.cfg.id, b.cfg.id))
  }

  #completeAssociation(st: StationState): void {
    const candidates = this.#sortedAps().filter(
      (ap) => ap.cfg.enabled !== false && ap.cfg.ssid === st.ssid,
    )
    let best: AccessPointState | null = null
    let bestRssi = -Infinity
    for (const ap of candidates) {
      const rssi = this.rssiAt(st.cfg.position, ap.cfg.id)
      if (rssi !== null && rssi > bestRssi) {
        best = ap
        bestRssi = rssi
      }
    }
    if (st.linkCut) {
      st.status = 'connection_lost'
      return
    }
    if (!best || bestRssi < MIN_ASSOCIATE_RSSI_DBM) {
      this.#joinFailed(st, 'no_ap')
      return
    }
    if ((best.cfg.password ?? '') !== st.password) {
      this.#joinFailed(st, 'wrong_password')
      return
    }
    let ip = best.leases.get(st.cfg.id)
    if (!ip) {
      ip = `192.168.${best.subnet}.${best.nextHostOctet++}`
      best.leases.set(st.cfg.id, ip)
    }
    st.apId = best.cfg.id
    st.ip = ip
    st.rssiDbm = bestRssi
    st.status = 'connected'
    this.#logWifi(
      st.cfg.id,
      best.cfg.id,
      `connected to ${best.cfg.ssid} (${ip}, ${Math.round(bestRssi)} dBm)`,
      true,
    )
  }

  #joinFailed(st: StationState, status: StationStatus): void {
    // Log the first failure of a run of retries only.
    if (st.status !== status)
      this.#logWifi(st.cfg.id, st.ssid ?? '', `join failed: ${status}`, false)
    st.status = status
    if (st.autoReconnect) st.connectAtNs = this.#nowNs + RECONNECT_INTERVAL_NS
  }

  #logWifi(station: string, ap: string, summary: string, ok: boolean): void {
    this.#logPacket(station, ap, 'wifi', 0, 0, { app: 'WIFI', summary }, ok ? this.#nowNs : null, 0)
  }

  #disassociate(st: StationState, status: StationStatus): void {
    const node = st.cfg.id
    if (st.apId) this.#logWifi(node, st.apId, `disconnected (${status})`, false)
    if (status === 'connection_lost' && st.autoReconnect && !st.linkCut) {
      st.connectAtNs = this.#nowNs + RECONNECT_INTERVAL_NS
    }
    st.apId = null
    st.ip = null
    st.rssiDbm = null
    st.status = status
    for (const c of [...this.#connections]) {
      if (c.localNode === node || c.peer?.localNode === node) {
        const mine = c.localNode === node ? c : c.peer!
        if (mine.open) {
          mine.open = false
          this.#connections.delete(mine)
          mine.side?.callbacks.onClose?.('link_lost', mine)
        }
        const other = mine.peer
        if (other && other.open) this._closeConnection(other, 'link_lost')
      }
    }
  }

  #dropStationsOf(apId: string, status: StationStatus): void {
    for (const st of this.#sortedStations()) if (st.apId === apId) this.#disassociate(st, status)
  }

  #endpointOf(node: string): Endpoint | null {
    const host = this.#hosts.get(node)
    if (host) return { node, ip: host.ip }
    const st = this.#stations.get(node)
    if (st && st.status === 'connected' && st.ip) return { node, ip: st.ip }
    return null
  }

  #nodeByIp(ip: string): Endpoint | null {
    for (const h of this.#hosts.values()) if (h.ip === ip) return { node: h.name, ip }
    for (const st of this.#stations.values()) {
      if (st.ip === ip && st.status === 'connected') return { node: st.cfg.id, ip }
    }
    return null
  }

  /** One-way delay between two nodes for a packet of `size` bytes, or null if unreachable. */
  #oneWay(fromNode: string, toNode: string, size: number): { delayNs: bigint } | null {
    let delay = 0n
    for (const node of [fromNode, toNode]) {
      const st = this.#stations.get(node)
      if (st) {
        if (st.status !== 'connected' || !st.apId) return null
        if (st.cfg.wired) {
          delay += DEFAULT_WIRED_LATENCY_NS
          continue
        }
        const ap = this.#aps.get(st.apId)!
        const bw = ap.cfg.bandwidthBps ?? DEFAULT_WIFI_BANDWIDTH_BPS
        delay +=
          (ap.cfg.latencyNs ?? DEFAULT_WIFI_LATENCY_NS) + BigInt(Math.ceil((size * 8 * 1e9) / bw))
        // Up to 1 ms of radio jitter (contention, retries below TCP).
        delay += BigInt(Math.floor(this.#rng.next() * 1_000_000))
      } else if (this.#hosts.has(node)) {
        delay += DEFAULT_WIRED_LATENCY_NS
      } else {
        return null
      }
    }
    return { delayNs: delay }
  }

  #lost(fromNode: string, toNode: string): boolean {
    for (const node of [fromNode, toNode]) {
      const st = this.#stations.get(node)
      if (!st || !st.apId || st.cfg.wired) continue
      const ap = this.#aps.get(st.apId)!
      const p = radioLossProbability(st.rssiDbm ?? -100, ap.cfg.extraLoss ?? 0)
      if (p > 0 && this.#rng.next() < p) return true
    }
    return false
  }

  #count(fromNode: string, toNode: string, size: number): void {
    const a = this.#stations.get(fromNode)
    if (a) {
      a.packetsOut++
      a.bytesOut += size
    }
    const b = this.#stations.get(toNode)
    if (b) {
      b.packetsIn++
      b.bytesIn += size
    }
  }

  #logPacket(
    from: string,
    to: string,
    protocol: NetworkProtocol | 'wifi',
    port: number,
    size: number,
    meta: PacketMeta | undefined,
    deliveredNs: bigint | null,
    retransmits: number,
    seq = this.#logSeq,
  ): void {
    const entry: PacketLogEntry = {
      seq,
      sentNs: this.#nowNs,
      deliveredNs,
      from,
      to,
      protocol,
      port,
      size,
      app: meta?.app ?? (protocol === 'tcp' ? 'TCP' : 'UDP'),
      summary: meta?.summary ?? '',
      retransmits,
      ...(meta?.detail ? { detail: meta.detail } : {}),
    }
    this.#logSeq = Math.max(this.#logSeq, seq) + 1
    this.#log.push(entry)
    if (this.#log.length > this.#logLimit) this.#log.shift()
    for (const l of this.#packetListeners) l(entry)
  }

  #schedule(atNs: bigint, run: () => void): void {
    const item: PendingDelivery = { atNs, seq: this.#seq++, run }
    // Sorted insert by (atNs, seq); the queue is short.
    let i = this.#queue.length
    while (i > 0 && this.#queue[i - 1]!.atNs > atNs) i--
    this.#queue.splice(i, 0, item)
  }
}

function inside(p: SimVec3, o: WorldObstacleBox): boolean {
  for (let a = 0; a < 3; a++) {
    const lo = Math.min(o.min[a]!, o.max[a]!)
    const hi = Math.max(o.min[a]!, o.max[a]!)
    if (p[a]! < lo || p[a]! > hi) return false
  }
  return true
}
