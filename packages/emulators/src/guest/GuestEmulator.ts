import type { I2cTransaction } from '@cirku/parts/sdk'
import type { NetworkModel, PinDriverMode, SimEvent, VirtualSdCard } from '@cirku/sim-core'
import {
  onSpiBus,
  type McuEmulator,
  type McuI2cSlaveHandler,
  type McuPinCycleListener,
  type McuSpiBus,
  type McuSpiSlave,
} from '../mcu'
import { createGuestChannelBuffer, GuestChannelHost, type GuestMessage } from './channel'
import { ESP_ERR_NOT_FOUND, GuestCamera, GuestSd, type GuestCameraBinding } from './guestCamera'
import { PiCamera } from './piCamera'
import { GuestNetStack, type GuestOpResult } from './guestNet'
import type { RealNetLink } from './realNet'

/**
 * A board whose firmware is not emulated instruction by instruction but runs as a guest program
 * against Cirku's HAL: an ESP32 sketch compiled to WebAssembly, or a Raspberry Pi Python script
 * on Pyodide (ADR-045). The guest runs in its own worker in lockstep with the simulation: every
 * HAL call is a system call the host answers at a definite simulated time.
 *
 * Time: the guest has its own clock. A HAL call costs `syscallCostNs`, `sleep` moves the clock,
 * and pure computation is free (behavioural fidelity). A guest never runs ahead of the slice
 * being simulated, and never sees an event before the simulated time it happens.
 */

/** Starts a guest runtime in a worker; `terminate` stops it. */
export interface GuestProcess {
  terminate(): void
}

export interface GuestInit {
  readonly kind: 'pi' | 'esp32-hal' | 'esp8266-hal'
  readonly sab: SharedArrayBuffer
  readonly deviceId: string
  readonly seed: number
  /** Python source (Pi) or a WASM module (ESP32 / ESP8266 HAL). */
  readonly program: string | Uint8Array
  /** Extra files for the guest (Pi: `{ '/home/pi/config.json': '...' }`). */
  readonly files?: Readonly<Record<string, string>>
}

export type GuestLauncher = (init: GuestInit) => GuestProcess

export interface GuestBoardProfile {
  /** Canonical pin ids (`GPIO17`, `D2`, ...). */
  readonly pins: readonly string[]
  /** Alias → canonical pin id (`LED_BUILTIN` → `D2`, `SDA` → `GPIO2`). */
  readonly aliases?: Readonly<Record<string, string>>
  readonly logicVoltage: number
  /** Canonical pin → ADC channel. */
  readonly adcPins?: Readonly<Record<string, number>>
  readonly i2cBusPins: readonly string[]
  /**
   * Hardware SPI buses by number, with the chip selects the controller drives itself (a Pi's CE0
   * and CE1). Boards whose sketch names its SPI pins (ESP32 / ESP8266 HAL) send them instead.
   */
  readonly spiBuses?: readonly (McuSpiBus & { readonly cs: readonly string[] })[]
  /** Simulated cost of one HAL call (keeps polling loops advancing time). */
  readonly syscallCostNs: bigint
  /** Simulated time before the program starts (OS boot). */
  readonly bootNs?: bigint
}

export interface GuestNetworkBinding {
  readonly net: NetworkModel
  /** Station id in the network model (added by the caller). */
  readonly stationId: string
  /**
   * Join this Wi-Fi network when the guest boots (a Pi's OS does; an ESP32 sketch calls
   * `WiFi.begin` itself).
   */
  readonly autoConnect?: { readonly ssid: string; readonly password?: string }
  /** Real-internet bridge (Phase 8, ADR-077); absent = every call stays simulated. */
  readonly real?: RealNetLink
}

export interface GuestEmulatorOptions {
  readonly deviceId: string
  readonly kind: GuestInit['kind']
  readonly profile: GuestBoardProfile
  readonly program: string | Uint8Array
  readonly launcher: GuestLauncher
  readonly seed?: number
  readonly files?: Readonly<Record<string, string>>
  readonly network?: GuestNetworkBinding
  /** The board's camera module (ESP32-CAM, 9.3): where its pictures come from. */
  readonly camera?: GuestCameraBinding
  /** The run's virtual SD card (`SD_MMC`, 9.3), shared by every board with a slot. */
  readonly sdCard?: VirtualSdCard
  /** Wall-clock ms to wait for the guest to boot (Pyodide takes seconds). */
  readonly bootTimeoutMs?: number
  /** Wall-clock ms one HAL call may take before the guest counts as hung. */
  readonly callTimeoutMs?: number
}

type Pull = 'none' | 'up' | 'down'

interface PinRecord {
  mode: PinDriverMode
  pull: Pull
  /** Level driven from outside (circuit), `null` = nothing drives it. */
  external: boolean | null
}

interface Pending {
  poll(limitNs: bigint): { atNs: bigint; reply: GuestMessage } | null
}

/** Longest simulated time one SPI poll may skip. */
const MAX_SPI_POLL_NS = 1_000_000n
const DEFAULT_BOOT_TIMEOUT_MS = 120_000
const DEFAULT_CALL_TIMEOUT_MS = 30_000
const NS_PER_CYCLE_NOMINAL = 4n // nominal 250 MHz "cycle" for cycle-stamped listeners
/** Guest channel of a Pi with a camera: raw frames (up to 4 MP, base64) cross it. */
const PI_CAMERA_CHANNEL_BYTES = 32 << 20

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

export class GuestEmulator implements McuEmulator {
  readonly deviceId: string
  readonly logicVoltage: number
  readonly i2cBusPins: readonly string[]
  readonly #opts: GuestEmulatorOptions
  readonly #profile: GuestBoardProfile
  readonly #pinSet: ReadonlySet<string>
  #pins = new Map<string, PinRecord>()
  #channel: GuestChannelHost | null = null
  #process: GuestProcess | null = null
  #net: GuestNetStack | null = null
  readonly #camera: GuestCamera | PiCamera | null
  readonly #sd: GuestSd | null
  #booted = false
  #exited: { code: number; error?: string } | null = null
  #pending: Pending | null = null
  #timeNs = 0n
  #guestNs = 0n
  #events: SimEvent[] = []
  #pinStateVersion = 0
  readonly #pinListeners = new Set<McuPinCycleListener>()
  readonly #i2cSlaves = new Map<number, McuI2cSlaveHandler>()
  readonly #spiSlaves = new Set<McuSpiSlave>()
  #i2cTransactions: I2cTransaction[] = []
  #adc: number[] = []
  #uartRx: number[][] = [[], [], []]
  /** External edges `(pin, time)` that can wake a sleeping guest early. */
  #edges: { pin: string; atNs: bigint }[] = []
  #scheduled: { pin: string; atNs: bigint; high: boolean }[] = []
  /** Pins with PWM on, and when it ends by itself (`tone()` with a duration). */
  #pwm = new Map<string, { hz: number; duty: number; endNs: bigint | null }>()
  /** Lines the guest printed to stdout or stderr (tests, Pi terminal). */
  readonly stdout: string[] = []

  constructor(options: GuestEmulatorOptions) {
    this.#opts = options
    this.#profile = options.profile
    this.deviceId = options.deviceId
    this.logicVoltage = options.profile.logicVoltage
    this.i2cBusPins = options.profile.i2cBusPins
    this.#pinSet = new Set(options.profile.pins)
    this.#camera = options.camera
      ? options.kind === 'pi'
        ? new PiCamera(options.camera)
        : new GuestCamera(options.camera)
      : null
    this.#sd = options.sdCard ? new GuestSd(options.sdCard) : null
    this.#resetState()
  }

  /** The camera module of this board, if it has one (frame log for the Camera panel and tests). */
  get camera(): GuestCamera | PiCamera | null {
    return this.#camera
  }

  get timeNs(): bigint {
    return this.#timeNs
  }

  /** The guest's own clock (it lags `timeNs` while the guest waits for a reply). */
  get guestTimeNs(): bigint {
    return this.#guestNs
  }

  get pinStateVersion(): number {
    return this.#pinStateVersion
  }

  get exited(): { code: number; error?: string } | null {
    return this.#exited
  }

  resolvePinAlias(pinId: string): string {
    return this.#profile.aliases?.[pinId] ?? pinId
  }

  /**
   * Starts the guest worker and waits, without blocking the thread, for its first request. The
   * sim worker calls this before the first `runSlice`: a browser may need the creating thread's
   * event loop while a new worker starts, so it must not sit in `Atomics.wait` meanwhile.
   * (`runSlice` also starts a guest that was not booted, as headless tests do.)
   */
  async boot(): Promise<void> {
    this.#start()
    const channel = this.#channel
    if (!channel || this.#booted) return
    const ok = await channel.waitRequestAsync(this.#opts.bootTimeoutMs ?? DEFAULT_BOOT_TIMEOUT_MS)
    if (!ok && this.#channel === channel) this.#exit(1, 'The guest did not start.')
  }

  runSlice(durationNs: bigint): SimEvent[] {
    const endNs = this.#timeNs + durationNs
    // Keep events from before the slice (a failed boot prints why).
    this.#start()
    while (this.#exited === null && this.#channel) {
      if (this.#pending) {
        const done = this.#pending.poll(endNs)
        if (!done || done.atNs >= endNs) break
        this.#pending = null
        this.#endPwm(done.atNs)
        if (done.atNs > this.#guestNs) this.#guestNs = done.atNs
        this.#applyScheduled(this.#guestNs)
        this.#channel.reply({ ...done.reply, now: Number(this.#guestNs), horizon: Number(endNs) })
      }
      const timeout = this.#booted
        ? (this.#opts.callTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS)
        : (this.#opts.bootTimeoutMs ?? DEFAULT_BOOT_TIMEOUT_MS)
      const request = this.#channel.waitRequest(timeout)
      if (!request) {
        this.#exit(1, this.#booted ? 'The program stopped responding.' : 'The guest did not start.')
        break
      }
      this.#dispatch(request)
    }
    this.#endPwm(endNs)
    this.#timeNs = endNs
    const out = this.#events
    this.#events = []
    return out
  }

  reset(): void {
    this.dispose()
    this.#resetState()
  }

  /** Stops the guest worker and closes its network connections. */
  dispose(): void {
    this.#process?.terminate()
    this.#process = null
    this.#channel = null
    this.#net?.dispose()
    this.#net = null
    this.#camera?.dispose()
    this.#sd?.dispose()
  }

  setPin(pinId: string, high: boolean): void {
    const pin = this.#pin(pinId)
    if (pin.external === high) return
    pin.external = high
    this.#edges.push({ pin: this.resolvePinAlias(pinId), atNs: this.#timeNs })
  }

  schedulePinChange(pinId: string, atNs: bigint, high: boolean): void {
    this.#scheduled.push({ pin: this.resolvePinAlias(pinId), atNs, high })
    this.#scheduled.sort((a, b) => (a.atNs < b.atNs ? -1 : a.atNs > b.atNs ? 1 : 0))
  }

  addPinCycleListener(listener: McuPinCycleListener): () => void {
    this.#pinListeners.add(listener)
    return () => this.#pinListeners.delete(listener)
  }

  registerI2cDevice(address: number, handler: McuI2cSlaveHandler): () => void {
    const addr = address & 0x7f
    this.#i2cSlaves.set(addr, handler)
    return () => {
      if (this.#i2cSlaves.get(addr) === handler) this.#i2cSlaves.delete(addr)
    }
  }

  registerSpiSlave(slave: McuSpiSlave): () => void {
    this.#spiSlaves.add(slave)
    const cs = this.resolvePinAlias(slave.csPin)
    const off = this.addPinCycleListener((e) => {
      if (e.pinId !== cs) return
      if (e.level === false) slave.select()
      else slave.deselect()
    })
    if (this.getPinState(cs) === 'output_low') slave.select()
    return () => {
      off()
      this.#spiSlaves.delete(slave)
    }
  }

  drainI2cTransactions(): I2cTransaction[] {
    if (this.#i2cTransactions.length === 0) return []
    const out = this.#i2cTransactions
    this.#i2cTransactions = []
    return out
  }

  getAdcChannelForPin(pinId: string): number | null {
    return this.#profile.adcPins?.[this.resolvePinAlias(pinId)] ?? null
  }

  setAdc(channel: number, voltage: number): void {
    this.#adc[channel] = Math.min(Math.max(voltage, 0), this.logicVoltage)
  }

  sendUart(byte: number, port = 0): void {
    const q = this.#uartRx[port]
    if (!q) throw new RangeError(`UART port ${port} does not exist on ${this.deviceId}`)
    q.push(byte & 0xff)
  }

  getPinState(pinId: string): PinDriverMode {
    return this.#pins.get(this.resolvePinAlias(pinId))?.mode ?? 'input'
  }

  getAllPinStates(): Record<string, PinDriverMode> {
    const out: Record<string, PinDriverMode> = {}
    for (const [id, p] of this.#pins) out[id] = p.mode
    return out
  }

  // ------------------------------------------------------------------ internals

  #resetState(): void {
    this.#pins = new Map(
      this.#profile.pins.map((id) => [
        id,
        { mode: 'input' as PinDriverMode, pull: 'none' as Pull, external: null },
      ]),
    )
    this.#booted = false
    this.#exited = null
    this.#pending = null
    this.#timeNs = 0n
    this.#guestNs = 0n
    this.#events = []
    this.#pinStateVersion++
    this.#i2cTransactions = []
    this.#adc = []
    this.#uartRx = [[], [], []]
    this.#edges = []
    this.#scheduled = []
    this.#pwm.clear()
    this.stdout.length = 0
  }

  #start(): void {
    if (this.#channel || this.#exited) return
    // A Pi with a camera gets a bigger channel: raw frames cross it (9.4).
    const sab = createGuestChannelBuffer(
      this.#opts.kind === 'pi' && this.#opts.camera ? PI_CAMERA_CHANNEL_BYTES : undefined,
    )
    this.#channel = new GuestChannelHost(sab)
    if (this.#opts.network) {
      const { net, stationId, autoConnect, real } = this.#opts.network
      this.#net = new GuestNetStack(net, stationId, real ?? null)
      if (autoConnect) net.wifiBegin(stationId, autoConnect.ssid, autoConnect.password ?? '')
    }
    this.#process = this.#opts.launcher({
      kind: this.#opts.kind,
      sab,
      deviceId: this.deviceId,
      seed: this.#opts.seed ?? 1,
      program: this.#opts.program,
      files: this.#opts.files,
    })
  }

  #exit(code: number, error?: string): void {
    this.#exited = { code, error }
    // PWM ends with the program, as on a Pi; a finished script must not leave a buzzer on.
    for (const id of [...this.#pwm.keys()]) this.#stopPwm(id, this.#guestNs)
    if (error) this.#print(`\n${error}\n`)
    this.#pending = null
    this.dispose()
  }

  #dispatch(request: GuestMessage): void {
    const op = typeof request.op === 'string' ? request.op : ''
    // Local time the guest spent since its last call (clock reads, loop rounds; ADR-046).
    if (typeof request.adv === 'number' && request.adv > 0) {
      this.#guestNs += BigInt(Math.round(request.adv))
    }
    let result: GuestOpResult
    try {
      result = this.#handle(op, request)
    } catch (err) {
      result = { kind: 'reply', reply: { error: err instanceof Error ? err.message : String(err) } }
    }
    if (result.kind === 'exit') {
      this.#exit(result.code, result.error)
      return
    }
    if (result.kind === 'block') {
      this.#pending = { poll: result.poll }
      return
    }
    const atNs = this.#guestNs + (result.costNs ?? this.#profile.syscallCostNs)
    const reply = result.reply
    this.#pending = { poll: () => ({ atNs, reply }) }
  }

  #handle(op: string, req: GuestMessage): GuestOpResult {
    const cost = this.#profile.syscallCostNs
    switch (op) {
      case 'ready':
        this.#booted = true
        this.#guestNs = this.#profile.bootNs ?? 0n
        return { kind: 'reply', reply: { seed: this.#opts.seed ?? 1 }, costNs: 0n }
      case 'exit':
        return {
          kind: 'exit',
          code: num(req.code),
          error: typeof req.error === 'string' ? req.error : undefined,
        }
      case 'now':
        return { kind: 'reply', reply: { ns: Number(this.#guestNs) } }
      case 'sleep':
        return this.#sleep(req)
      case 'print':
        this.#print(typeof req.text === 'string' ? req.text : '')
        return { kind: 'reply', reply: {}, costNs: 0n }
      case 'gpio_mode':
        this.#gpioMode(String(req.pin), String(req.mode), String(req.pull ?? 'none'))
        return { kind: 'reply', reply: {} }
      case 'gpio_write':
        this.#drive(String(req.pin), req.value === true || req.value === 1)
        return { kind: 'reply', reply: {} }
      case 'gpio_pwm':
        this.#startPwm(String(req.pin), num(req.hz), num(req.duty), num(req.ms))
        return { kind: 'reply', reply: {} }
      case 'gpio_read': {
        // The level cannot change before the next scheduled edge or the end of the slice, so
        // the guest may reuse it until then (`until`, null = end of slice).
        const pin = this.resolvePinAlias(String(req.pin))
        const next = this.#scheduled.find((s) => s.pin === pin && s.atNs > this.#guestNs)
        return {
          kind: 'reply',
          reply: { value: this.#read(pin) ? 1 : 0, until: next ? Number(next.atNs) : null },
        }
      }
      case 'adc_read': {
        const ch = this.getAdcChannelForPin(String(req.pin))
        const v = ch === null ? 0 : (this.#adc[ch] ?? 0)
        return { kind: 'reply', reply: { value: v / this.logicVoltage, volts: v } }
      }
      case 'uart_write': {
        const data = Array.isArray(req.data) ? req.data : []
        const port = num(req.port)
        const bytes = data.map((b) => num(b) & 0xff)
        this.#uartTx(port, bytes)
        if (port === 0) this.#appendStdout(new TextDecoder().decode(Uint8Array.from(bytes)))
        return { kind: 'reply', reply: {} }
      }
      case 'uart_read': {
        const q = this.#uartRx[num(req.port)] ?? []
        const data = q.splice(0, Math.max(0, num(req.max, q.length)))
        return { kind: 'reply', reply: { data } }
      }
      case 'uart_available':
        return { kind: 'reply', reply: { n: this.#uartRx[num(req.port)]?.length ?? 0 } }
      case 'i2c':
        return { kind: 'reply', reply: this.#i2c(req), costNs: cost * 4n }
      case 'spi':
        return this.#spi(req, cost)
      default: {
        if (op.startsWith('picam_')) {
          const cam =
            this.#camera instanceof PiCamera
              ? this.#camera.handle(op, req, this.#guestNs)
              : undefined
          return cam ?? { kind: 'reply', reply: { ok: false, error: 'no camera' } }
        }
        if (op.startsWith('cam_')) {
          const cam =
            this.#camera instanceof GuestCamera
              ? this.#camera.handle(op, req, this.#guestNs)
              : undefined
          // A board without a camera module cannot find the sensor.
          return cam ?? { kind: 'reply', reply: { err: ESP_ERR_NOT_FOUND, len: -1 } }
        }
        if (op.startsWith('sd_')) {
          return this.#sd?.handle(op, req) ?? { kind: 'reply', reply: { ok: false, h: -1 } }
        }
        const net = this.#net?.handle(op, req, this.#guestNs)
        if (net) return net
        if (
          op.startsWith('wifi_') ||
          op.startsWith('mqtt_') ||
          op.startsWith('tcp_') ||
          op === 'http'
        ) {
          return { kind: 'reply', reply: { error: 'no_network' } }
        }
        return { kind: 'reply', reply: { error: `unknown system call "${op}"` } }
      }
    }
  }

  #sleep(req: GuestMessage): GuestOpResult {
    const startNs = this.#guestNs
    const wakeNs = startNs + BigInt(Math.max(0, Math.round(num(req.ns))))
    const watch = Array.isArray(req.watch)
      ? new Set(req.watch.map((p) => this.resolvePinAlias(String(p))))
      : null
    const mqtt = Array.isArray(req.mqtt) ? req.mqtt.map((h) => num(h)) : []
    return {
      kind: 'block',
      poll: (limitNs) => {
        const until = wakeNs < limitNs ? wakeNs : limitNs
        let wake: { atNs: bigint; reply: GuestMessage } | null = null
        if (watch && watch.size > 0) {
          const edge = this.#firstEdge(watch, startNs, until)
          if (edge) wake = { atNs: edge.atNs, reply: { woke: 'pin', pin: edge.pin } }
        }
        if (mqtt.length > 0 && this.#net) {
          const at = this.#net.nextMqttEvent(mqtt, startNs)
          if (at !== null && at <= until && (!wake || at < wake.atNs)) {
            wake = { atNs: at, reply: { woke: 'mqtt' } }
          }
        }
        if (wake) return wake
        return wakeNs < limitNs ? { atNs: wakeNs, reply: { woke: 'time' } } : null
      },
    }
  }

  #firstEdge(
    watch: ReadonlySet<string>,
    afterNs: bigint,
    untilNs: bigint,
  ): { pin: string; atNs: bigint } | null {
    let best: { pin: string; atNs: bigint } | null = null
    for (const e of this.#edges) {
      if (!watch.has(e.pin) || e.atNs < afterNs || e.atNs > untilNs) continue
      if (!best || e.atNs < best.atNs) best = e
    }
    for (const s of this.#scheduled) {
      if (!watch.has(s.pin) || s.atNs < afterNs || s.atNs > untilNs) continue
      if (!best || s.atNs < best.atNs) best = { pin: s.pin, atNs: s.atNs }
    }
    if (best && best.atNs < afterNs) best = { pin: best.pin, atNs: afterNs }
    // Edges the guest has now seen are dropped so the log stays short.
    this.#edges = this.#edges.filter((e) => e.atNs >= afterNs)
    return best
  }

  #applyScheduled(nowNs: bigint): void {
    while (this.#scheduled.length > 0 && this.#scheduled[0]!.atNs <= nowNs) {
      const s = this.#scheduled.shift()!
      const pin = this.#pins.get(s.pin)
      if (!pin) continue
      if (pin.external !== s.high) this.#edges.push({ pin: s.pin, atNs: s.atNs })
      pin.external = s.high
    }
  }

  #pin(pinId: string): PinRecord {
    const id = this.resolvePinAlias(pinId)
    const pin = this.#pins.get(id)
    if (!pin || !this.#pinSet.has(id)) throw new Error(`Unknown pin "${pinId}" on ${this.deviceId}`)
    return pin
  }

  #gpioMode(pinId: string, mode: string, pull: string): void {
    this.#stopPwm(this.resolvePinAlias(pinId), this.#guestNs)
    const pin = this.#pin(pinId)
    pin.pull = pull === 'up' ? 'up' : pull === 'down' ? 'down' : 'none'
    if (mode === 'output') {
      const high = pin.mode === 'output_high'
      this.#setMode(pinId, high ? 'output_high' : 'output_low')
    } else {
      this.#setMode(pinId, pin.pull === 'up' ? 'input_pullup' : 'input')
    }
  }

  #drive(pinId: string, high: boolean): void {
    this.#stopPwm(this.resolvePinAlias(pinId), this.#guestNs)
    const pin = this.#pin(pinId)
    if (pin.mode !== 'output_high' && pin.mode !== 'output_low') {
      // Arduino: digitalWrite on an input toggles the pull-up; RPi.GPIO refuses. Both shims set
      // the mode first, so this only happens for sloppy guest code: treat it as an output.
    }
    this.#setMode(pinId, high ? 'output_high' : 'output_low')
  }

  /** PWM on an output, for `ms` when that is above 0. A duty of 0 or 1 is a steady level. */
  #startPwm(pinId: string, hz: number, duty: number, ms: number): void {
    if (hz <= 0 || duty <= 0 || duty >= 1) {
      this.#drive(pinId, duty >= 1)
      return
    }
    const id = this.resolvePinAlias(pinId)
    // The level under the PWM, which the pin falls back to when it ends.
    this.#setMode(id, 'output_low')
    const prev = this.#pwm.get(id)
    const endNs = ms > 0 ? this.#guestNs + BigInt(Math.round(ms * 1e6)) : null
    this.#pwm.set(id, { hz, duty, endNs })
    if (prev?.hz !== hz || prev.duty !== duty) this.#emitPwm(id, duty, hz, this.#guestNs)
  }

  #stopPwm(id: string, atNs: bigint): void {
    if (this.#pwm.delete(id)) this.#emitPwm(id, 0, 0, atNs)
  }

  /** Ends the tones whose duration is over by `nowNs`. */
  #endPwm(nowNs: bigint): void {
    for (const [id, { endNs }] of this.#pwm) {
      if (endNs !== null && endNs <= nowNs) this.#stopPwm(id, endNs)
    }
  }

  #emitPwm(pinId: string, duty: number, frequencyHz: number, timeNs: bigint): void {
    this.#pinStateVersion++
    this.#events.push({
      type: 'pwm:change',
      timeNs,
      deviceId: this.deviceId,
      pinId,
      duty,
      frequencyHz,
    })
  }

  #setMode(pinId: string, mode: PinDriverMode): void {
    const id = this.resolvePinAlias(pinId)
    const pin = this.#pin(id)
    if (pin.mode === mode) return
    pin.mode = mode
    this.#pinStateVersion++
    const level = mode === 'output_high' ? true : mode === 'output_low' ? false : null
    const timeNs = this.#guestNs
    this.#events.push({
      type: 'pin:change',
      timeNs,
      deviceId: this.deviceId,
      pinId: id,
      mode,
      level,
    })
    if (this.#pinListeners.size > 0) {
      const event = {
        pinId: id,
        cycles: Number(timeNs / NS_PER_CYCLE_NOMINAL),
        timeNs,
        mode,
        level,
      }
      for (const l of this.#pinListeners) l(event)
    }
  }

  #read(pinId: string): boolean {
    this.#applyScheduled(this.#guestNs)
    const pin = this.#pin(pinId)
    if (pin.mode === 'output_high') return true
    if (pin.mode === 'output_low') return false
    if (pin.external !== null) return pin.external
    return pin.pull === 'up'
  }

  #i2c(req: GuestMessage): GuestMessage {
    const address = num(req.addr) & 0x7f
    const write = Array.isArray(req.write) ? req.write.map((b) => num(b) & 0xff) : []
    const readLen = Math.max(0, num(req.read))
    const slave = this.#i2cSlaves.get(address)
    const timeNs = this.#guestNs
    if (!slave) return { ack: false, data: [] }
    if (write.length > 0) {
      const data = Uint8Array.from(write)
      slave.onWrite?.(data, timeNs)
      this.#i2cTransactions.push({ address, direction: 'write', data, timeNs })
    }
    const data: number[] = []
    for (let i = 0; i < readLen; i++) data.push((slave.onRead?.(timeNs) ?? 0xff) & 0xff)
    if (readLen > 0) {
      this.#i2cTransactions.push({
        address,
        direction: 'read',
        data: Uint8Array.from(data),
        timeNs,
      })
    }
    return { ack: true, data }
  }

  /**
   * One SPI transfer. The HAL sends its pins (`sck`, `mosi`, `miso`) and drives the chip select as
   * a GPIO; a Pi sends `bus` and `cs`, and the controller drives that chip select. MISO reads high
   * when nothing answers.
   */
  #spi(req: GuestMessage, cost: bigint): GuestOpResult {
    const data = (Array.isArray(req.data) ? req.data : []).map((b) => num(b) & 0xff)
    const own = this.#profile.spiBuses?.[num(req.bus)]
    const pin = (v: unknown, fallback?: string) =>
      typeof v === 'string' ? this.resolvePinAlias(v) : (fallback ?? '')
    const bus: McuSpiBus = {
      sck: pin(req.sck, own?.sck),
      mosi: pin(req.mosi, own?.mosi),
      miso: pin(req.miso, own?.miso),
    }
    const hwCs = req.cs === undefined || req.cs === null ? null : own?.cs[num(req.cs)]
    const slave = [...this.#spiSlaves].find(
      (s) =>
        onSpiBus(s, bus) &&
        (this.resolvePinAlias(s.csPin) === hwCs || this.getPinState(s.csPin) === 'output_low'),
    )
    // 8 bits at about 4 MHz.
    const costNs = cost + BigInt(data.length) * 2_000n
    if (!slave) return { kind: 'reply', reply: { data: data.map(() => 0xff) }, costNs }
    const hardware = this.resolvePinAlias(slave.csPin) === hwCs
    if (hardware) slave.select()
    const reply = data.map((b) => slave.transfer(b, this.#guestNs) & 0xff)
    if (hardware) slave.deselect()
    // A program polling a flag that cannot change yet: let up to 1 ms pass per poll.
    const idle = slave.idleNs?.(this.#guestNs) ?? 0n
    const skip = idle > MAX_SPI_POLL_NS ? MAX_SPI_POLL_NS : idle
    return { kind: 'reply', reply: { data: reply }, costNs: costNs > skip ? costNs : skip }
  }

  #uartTx(port: number, bytes: readonly number[]): void {
    for (const byte of bytes) {
      this.#events.push({
        type: 'uart:tx',
        timeNs: this.#guestNs,
        deviceId: this.deviceId,
        port,
        byte,
      })
    }
  }

  #print(text: string): void {
    if (!text) return
    this.#appendStdout(text)
    this.#uartTx(0, Array.from(new TextEncoder().encode(text)))
  }

  #appendStdout(text: string): void {
    const last = this.stdout.length > 0 ? this.stdout.pop()! : ''
    this.stdout.push(...(last + text.replace(/\r\n/g, '\n')).split('\n'))
  }
}
