import { GuestChannelClient, type GuestMessage } from '../guest/channel'
import type { GuestInit } from '../guest/GuestEmulator'

/**
 * Guest side of an ESP32 running a sketch compiled against the Cirku HAL (ADR-046): instantiates
 * the WebAssembly module in the board's own worker, answers its `cirku.*` imports with system
 * calls to the simulation (ADR-045), then runs `setup()` once and `loop()` forever.
 *
 * Time: every system call costs simulated time on the host. Reading the clock (`millis`,
 * `micros`) and returning from `loop()` cost a little local time instead, and the guest only
 * syncs with the host once it reaches the end of the current slice (`horizon`), so a sketch that
 * polls `millis()` costs one round trip per slice, not one per call.
 */

/**
 * Local cost of a clock read and of one `loop()` round (ns). Coarser than real silicon on purpose
 * (behavioural fidelity): each one is a JS↔WASM call, so 10 µs per round keeps a busy sketch at
 * ~100k rounds per simulated second, which leaves room for several ESP32s in real time.
 */
const CLOCK_READ_NS = 1000
const LOOP_ROUND_NS = 10_000

const WL = { idle: 0, no_ap: 1, connected: 3, wrong_password: 4, connection_lost: 5 } as const

const ENOSYS = 52
const EBADF = 8

class ExitError extends Error {
  constructor(readonly code: number) {
    super(`exit ${code}`)
  }
}

/** ESP8266 `A0` in Arduino code (the sketch's `A0` constant is 17). */
const ESP8266_A0 = 17

/** Canonical pin id the host knows for a GPIO number: `D<n>` (ESP32), `GPIO<n>`/`A0` (ESP8266). */
function pinNameFor(kind: GuestInit['kind']): (pin: number) => string {
  if (kind === 'esp8266-hal') return (pin) => (pin === ESP8266_A0 ? 'A0' : `GPIO${pin}`)
  return (pin) => `D${pin}`
}

function packIp(ip: unknown): number {
  if (typeof ip !== 'string') return 0
  const parts = ip.split('.').map((p) => Number(p) & 0xff)
  if (parts.length !== 4) return 0
  return (parts[0]! | (parts[1]! << 8) | (parts[2]! << 16) | (parts[3]! << 24)) >>> 0
}

function statusCode(status: unknown): number {
  return typeof status === 'string' && status in WL ? WL[status as keyof typeof WL] : 6 // WL_DISCONNECTED
}

function mqttFailure(rc: number, reason: string): number {
  if (rc > 0) return rc
  return reason === 'timeout' ? -4 : -2 // MQTT_CONNECTION_TIMEOUT / MQTT_CONNECT_FAILED
}

function httpError(error: string): number {
  return error === 'timeout' ? -11 : -1 // HTTPC_ERROR_READ_TIMEOUT / CONNECTION_REFUSED
}

export async function runHalGuest(init: GuestInit): Promise<void> {
  const client = new GuestChannelClient(init.sab)
  const pinName = pinNameFor(init.kind)
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  let nowNs = 0
  let horizonNs = 0
  let localNs = 0
  let memory: WebAssembly.Memory | null = null

  const call = (request: GuestMessage): GuestMessage => {
    if (localNs > 0) request.adv = localNs
    const reply = client.call(request)
    localNs = 0
    if (typeof reply.now === 'number') nowNs = reply.now
    if (typeof reply.horizon === 'number') horizonNs = reply.horizon
    return reply
  }
  /** Spends local time; syncs with the host at the end of the slice. */
  const spend = (ns: number) => {
    localNs += ns
    if (nowNs + localNs >= horizonNs) call({ op: 'sleep', ns: 0 })
  }

  const mem = () => new Uint8Array(memory!.buffer)
  const view = () => new DataView(memory!.buffer)
  const cstr = (ptr: number): string | undefined => {
    if (!ptr) return undefined
    const m = mem()
    let end = ptr
    while (m[end] !== 0) end++
    return decoder.decode(m.slice(ptr, end))
  }
  const bytes = (ptr: number, len: number): number[] =>
    ptr && len > 0 ? Array.from(mem().slice(ptr, ptr + len)) : []
  const put = (ptr: number, data: ArrayLike<number>, cap: number): number => {
    const n = Math.min(cap, data.length)
    if (ptr && n > 0) mem().set(Array.from(data).slice(0, n), ptr)
    return n
  }

  // Answers that cannot change before a known time are reused until then (see the host's
  // `until`/`nextAt` hints); a sketch polling in a tight loop then costs one call per slice.
  const now = () => nowNs + localNs
  const pinCache = new Map<number, { value: number; until: number }>()
  const adcCache = new Map<number, { value: number; until: number }>()
  const mqttCache = new Map<number, { connected: boolean; until: number }>()
  const uartCache = new Map<number, { n: number; horizon: number }>()

  const mqttInbox = new Map<number, { topic: string; payload: number[] }[]>()
  const mqttLost = new Set<number>()
  const pollMqtt = (h: number): boolean => {
    const cached = mqttCache.get(h)
    if (cached && now() < cached.until) {
      spend(CLOCK_READ_NS)
      return cached.connected
    }
    const r = call({ op: 'mqtt_poll', h })
    const nextAt = typeof r.nextAt === 'number' ? r.nextAt : Infinity
    mqttCache.set(h, { connected: r.connected === true, until: Math.min(nextAt, horizonNs) })
    const box = mqttInbox.get(h) ?? []
    for (const m of (r.messages as { topic: string; payload: number[] }[] | undefined) ?? []) {
      box.push({ topic: m.topic, payload: m.payload })
    }
    mqttInbox.set(h, box)
    if (r.lost) mqttLost.add(h)
    return r.connected === true
  }
  let httpBody = new Uint8Array(0)
  const tcp = new Map<number, { buf: number[]; closed: boolean }>()
  const fillTcp = (h: number) => {
    const s = tcp.get(h)
    if (!s || s.closed) return
    const r = call({ op: 'tcp_recv', h, max: 4096, timeoutMs: 0 })
    s.buf.push(...((r.data as number[] | undefined) ?? []))
    if (r.closed) s.closed = true
  }

  const cirku = {
    pin_mode(pin: number, mode: number) {
      pinCache.delete(pin)
      const output = (mode & 0x02) !== 0
      const pull = mode & 0x04 ? 'up' : mode & 0x08 ? 'down' : 'none'
      call({ op: 'gpio_mode', pin: pinName(pin), mode: output ? 'output' : 'input', pull })
    },
    digital_write(pin: number, value: number) {
      pinCache.delete(pin)
      call({ op: 'gpio_write', pin: pinName(pin), value: value ? 1 : 0 })
    },
    digital_read(pin: number): number {
      const cached = pinCache.get(pin)
      if (cached && now() < cached.until) {
        spend(CLOCK_READ_NS)
        return cached.value
      }
      const r = call({ op: 'gpio_read', pin: pinName(pin) })
      const value = Number(r.value ?? 0)
      const until = typeof r.until === 'number' ? Math.min(r.until, horizonNs) : horizonNs
      pinCache.set(pin, { value, until })
      return value
    },
    analog_read(pin: number): number {
      const cached = adcCache.get(pin)
      if (cached && now() < cached.until) {
        spend(CLOCK_READ_NS)
        return cached.value
      }
      const r = call({ op: 'adc_read', pin: pinName(pin) })
      const value = Math.round(Math.min(Math.max(Number(r.value ?? 0), 0), 1) * 4095)
      adcCache.set(pin, { value, until: horizonNs })
      return value
    },
    sleep_us(us: bigint) {
      const ns = Number(us) * 1000
      if (ns <= 0) {
        spend(0)
        return
      }
      call({ op: 'sleep', ns })
    },
    micros(): bigint {
      spend(CLOCK_READ_NS)
      return BigInt(Math.floor((nowNs + localNs) / 1000))
    },
    seed(): number {
      return init.seed >>> 0
    },
    serial_write(port: number, ptr: number, len: number) {
      call({ op: 'uart_write', port, data: bytes(ptr, len) })
    },
    serial_available(port: number): number {
      // Received bytes only arrive between slices, so the count holds until the end of this one
      // (the guest's own reads are subtracted below): a busy loop polling Serial2.available()
      // costs one call per slice.
      const cached = uartCache.get(port)
      if (cached && cached.horizon === horizonNs && now() < horizonNs) {
        spend(CLOCK_READ_NS)
        return cached.n
      }
      const n = Number(call({ op: 'uart_available', port }).n ?? 0)
      uartCache.set(port, { n, horizon: horizonNs })
      return n
    },
    serial_read(port: number): number {
      const cached = uartCache.get(port)
      if (cached && cached.n === 0 && cached.horizon === horizonNs && now() < horizonNs) {
        spend(CLOCK_READ_NS)
        return -1
      }
      const data = call({ op: 'uart_read', port, max: 1 }).data as number[] | undefined
      const c = uartCache.get(port)
      if (c) {
        if (data && data.length > 0 && c.n > 0) c.n--
        else if (!data || data.length === 0) c.n = 0
      }
      return data && data.length > 0 ? data[0]! : -1
    },
    i2c(addr: number, wptr: number, wlen: number, rptr: number, rlen: number): number {
      if (wlen > 0 || rlen === 0) {
        const r = call({ op: 'i2c', addr, write: bytes(wptr, wlen), read: 0 })
        if (!r.ack) return 2
      }
      if (rlen > 0) {
        const r = call({ op: 'i2c', addr, write: [], read: rlen })
        if (!r.ack) return 2
        put(rptr, (r.data as number[] | undefined) ?? [], rlen)
      }
      return 0
    },
    wifi_begin(ssidPtr: number, ssidLen: number, passPtr: number, passLen: number) {
      call({
        op: 'wifi_begin',
        ssid: decoder.decode(new Uint8Array(bytes(ssidPtr, ssidLen))),
        password: decoder.decode(new Uint8Array(bytes(passPtr, passLen))),
      })
    },
    wifi_disconnect() {
      call({ op: 'wifi_disconnect' })
    },
    wifi_status(): number {
      return statusCode(call({ op: 'wifi_status' }).status)
    },
    wifi_ip(): number {
      return packIp(call({ op: 'wifi_status' }).ip)
    },
    wifi_rssi(): number {
      return Number(call({ op: 'wifi_status' }).rssi ?? 0)
    },
    mqtt_new(): number {
      return Number(call({ op: 'mqtt_new' }).h ?? -1)
    },
    mqtt_connect(
      h: number,
      idPtr: number,
      hostPtr: number,
      port: number,
      userPtr: number,
      passPtr: number,
      willTopicPtr: number,
      willMsgPtr: number,
      willLen: number,
      willQos: number,
      willRetain: number,
      keepAlive: number,
      clean: number,
    ): number {
      mqttCache.delete(h)
      mqttLost.delete(h)
      mqttInbox.set(h, [])
      const willTopic = cstr(willTopicPtr)
      const r = call({
        op: 'mqtt_connect',
        h,
        clientId: cstr(idPtr),
        host: cstr(hostPtr),
        port,
        username: cstr(userPtr),
        password: cstr(passPtr),
        keepAlive,
        cleanSession: clean !== 0,
        ...(willTopic
          ? {
              willTopic,
              willPayload: bytes(willMsgPtr, willLen),
              willQos,
              willRetain: willRetain !== 0,
            }
          : {}),
      })
      const rc = Number(r.rc ?? -1)
      return rc === 0 ? 0 : mqttFailure(rc, String(r.reason ?? ''))
    },
    mqtt_connected(h: number): number {
      return pollMqtt(h) ? 1 : 0
    },
    mqtt_publish(
      h: number,
      topicPtr: number,
      payloadPtr: number,
      len: number,
      retain: number,
      qos: number,
    ) {
      mqttCache.delete(h)
      const r = call({
        op: 'mqtt_publish',
        h,
        topic: cstr(topicPtr),
        payload: bytes(payloadPtr, len),
        retain: retain !== 0,
        qos,
      })
      return r.ok ? 1 : 0
    },
    mqtt_subscribe(h: number, topicPtr: number, qos: number): number {
      mqttCache.delete(h)
      return call({ op: 'mqtt_subscribe', h, filter: cstr(topicPtr), qos }).ok ? 1 : 0
    },
    mqtt_unsubscribe(h: number, topicPtr: number): number {
      mqttCache.delete(h)
      return call({ op: 'mqtt_unsubscribe', h, filter: cstr(topicPtr) }).ok ? 1 : 0
    },
    mqtt_next(
      h: number,
      topicPtr: number,
      topicCap: number,
      payloadPtr: number,
      payloadCap: number,
      lensPtr: number,
    ): number {
      let box = mqttInbox.get(h) ?? []
      if (box.length === 0) {
        pollMqtt(h)
        box = mqttInbox.get(h) ?? []
      }
      const m = box.shift()
      if (!m) return mqttLost.has(h) ? -1 : 0
      const topic = encoder.encode(m.topic)
      const n = put(topicPtr, topic, Math.max(0, topicCap - 1))
      mem()[topicPtr + n] = 0
      put(payloadPtr, m.payload, payloadCap)
      const dv = view()
      dv.setInt32(lensPtr, topic.length, true)
      dv.setInt32(lensPtr + 4, m.payload.length, true)
      return 1
    },
    mqtt_disconnect(h: number) {
      mqttCache.delete(h)
      call({ op: 'mqtt_disconnect', h })
    },
    http_request(
      methodPtr: number,
      urlPtr: number,
      headersPtr: number,
      bodyPtr: number,
      bodyLen: number,
      timeoutMs: number,
    ): number {
      const headers: Record<string, string> = {}
      for (const line of (cstr(headersPtr) ?? '').split('\n')) {
        const i = line.indexOf(':')
        if (i > 0) headers[line.slice(0, i).trim()] = line.slice(i + 1).trim()
      }
      const r = call({
        op: 'http',
        method: cstr(methodPtr) ?? 'GET',
        url: cstr(urlPtr) ?? '',
        headers,
        body: decoder.decode(new Uint8Array(bytes(bodyPtr, bodyLen))),
        timeoutMs,
      })
      if (typeof r.error === 'string') {
        httpBody = new Uint8Array(0)
        return httpError(r.error)
      }
      httpBody = encoder.encode(String(r.body ?? ''))
      return Number(r.status ?? -1)
    },
    http_body(ptr: number, cap: number): number {
      put(ptr, httpBody, cap)
      return httpBody.length
    },
    tcp_connect(hostPtr: number, port: number): number {
      const r = call({ op: 'tcp_connect', host: cstr(hostPtr), port })
      if (typeof r.h !== 'number') return -1
      tcp.set(r.h, { buf: [], closed: false })
      return r.h
    },
    tcp_write(h: number, ptr: number, len: number): number {
      const r = call({ op: 'tcp_send', h, data: bytes(ptr, len) })
      return r.ok ? len : -1
    },
    tcp_available(h: number): number {
      const s = tcp.get(h)
      if (!s) return 0
      if (s.buf.length === 0) fillTcp(h)
      return s.buf.length
    },
    tcp_read(h: number, ptr: number, cap: number): number {
      const s = tcp.get(h)
      if (!s) return -1
      if (s.buf.length === 0) fillTcp(h)
      if (s.buf.length === 0) return -1
      const chunk = s.buf.splice(0, cap)
      return put(ptr, chunk, cap)
    },
    tcp_connected(h: number): number {
      const s = tcp.get(h)
      return s && !s.closed ? 1 : 0
    },
    tcp_stop(h: number) {
      call({ op: 'tcp_close', h })
      tcp.delete(h)
    },
  }

  // Minimal WASI: stdout/stderr go to the Serial Monitor, the clock is simulated, randomness
  // is seeded. Anything else answers ENOSYS.
  let rng = (init.seed >>> 0) | 1
  const wasi: Record<string, (...args: number[]) => number | void> = {
    fd_write(fd: number, iovs: number, iovsLen: number, nwritten: number) {
      if (fd !== 1 && fd !== 2) return EBADF
      const dv = view()
      const out: number[] = []
      for (let i = 0; i < iovsLen; i++) {
        const ptr = dv.getUint32(iovs + i * 8, true)
        const len = dv.getUint32(iovs + i * 8 + 4, true)
        out.push(...bytes(ptr, len))
      }
      if (out.length > 0) call({ op: 'uart_write', port: 0, data: out })
      dv.setUint32(nwritten, out.length, true)
      return 0
    },
    proc_exit(code: number) {
      throw new ExitError(code)
    },
    environ_sizes_get(count: number, size: number) {
      view().setUint32(count, 0, true)
      view().setUint32(size, 0, true)
      return 0
    },
    environ_get() {
      return 0
    },
    args_sizes_get(count: number, size: number) {
      view().setUint32(count, 0, true)
      view().setUint32(size, 0, true)
      return 0
    },
    args_get() {
      return 0
    },
    random_get(ptr: number, len: number) {
      const m = mem()
      for (let i = 0; i < len; i++) {
        rng ^= rng << 13
        rng ^= rng >>> 17
        rng ^= rng << 5
        m[ptr + i] = rng & 0xff
      }
      return 0
    },
    fd_close() {
      return 0
    },
    fd_fdstat_get() {
      return EBADF
    },
    fd_seek() {
      return EBADF
    },
    sched_yield() {
      return 0
    },
  }

  const program = init.program
  if (typeof program === 'string') {
    client.call({ op: 'ready' })
    client.post({ op: 'exit', code: 1, error: 'The ESP32 program is not a WebAssembly module.' })
    return
  }
  let instance: WebAssembly.Instance
  try {
    const module = await WebAssembly.compile(program as Uint8Array<ArrayBuffer>)
    const imports: Record<string, Record<string, unknown>> = {}
    for (const imp of WebAssembly.Module.imports(module)) {
      const provided =
        imp.module === 'cirku'
          ? (cirku as Record<string, unknown>)[imp.name]
          : imp.module === 'wasi_snapshot_preview1'
            ? wasi[imp.name]
            : undefined
      const fn =
        provided ??
        (imp.module === 'cirku'
          ? () => {
              throw new Error(`HAL function cirku.${imp.name} is not available`)
            }
          : () => ENOSYS)
      ;(imports[imp.module] ??= {})[imp.name] = fn
    }
    instance = await WebAssembly.instantiate(module, imports as WebAssembly.Imports)
  } catch (err) {
    client.call({ op: 'ready' })
    client.post({ op: 'exit', code: 1, error: `The sketch could not be loaded: ${String(err)}` })
    return
  }
  const exports = instance.exports as {
    memory: WebAssembly.Memory
    _initialize?: () => void
    cirku_setup: () => void
    cirku_loop: () => void
  }
  memory = exports.memory
  call({ op: 'ready' })

  let code = 0
  let error: string | undefined
  try {
    exports._initialize?.()
    exports.cirku_setup()
    for (;;) {
      exports.cirku_loop()
      spend(LOOP_ROUND_NS)
    }
  } catch (err) {
    if (err instanceof ExitError) code = err.code
    else {
      code = 1
      // An ESP32 prints a "Guru Meditation Error" and reboots; Cirku stops the board instead.
      error = `Guru Meditation Error: ${err instanceof Error ? err.message : String(err)}`
    }
  }
  client.post({ op: 'exit', code, error })
}
