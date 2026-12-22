import { GPIOPinState, I2CMode, Simulator, type RP2040 } from 'rp2040js'
import type { I2cTransaction } from '@cirku/parts/sdk'
import type { PinDriverMode, SimEvent } from '@cirku/sim-core'
import type { McuEmulator, McuI2cSlaveHandler, McuPinCycleListener, McuSpiSlave } from '../mcu'
import { CIRKU_RP2040_BOOTROM } from './bootrom.generated'
import { loadUf2Into, type Uf2Image } from './uf2'

/**
 * RP2040 (Raspberry Pi Pico) emulator on rp2040js (step 5.1, ADR-044), behind the same
 * `McuEmulator` interface as the AVR boards, so the part bridge, circuit solver and sim worker
 * treat it like any other board. Board pins are `GP0`–`GP29` (GP25 is the on-board LED).
 *
 * Time: rp2040js's own simulation clock (125 MHz, 8 ns per cycle). While the core sleeps in
 * WFI/WFE (pico-sdk's `sleep_ms`, Arduino `delay`) the clock jumps to the next timer alarm, so an
 * idle Pico costs almost nothing. Everything is deterministic: no wall clock, no randomness.
 */

export const RP2040_CLOCK_HZ = 125_000_000
const NS_PER_CYCLE = 1e9 / RP2040_CLOCK_HZ
export const RP2040_GPIO_COUNT = 30
/** Arduino-pico defaults: Wire on GP4/GP5, Wire1 on GP26/GP27. */
const I2C_BUS_PINS = ['GP4', 'GP5', 'GP26', 'GP27'] as const

export interface Rp2040EmulatorOptions {
  /** Logical device id attached to emitted SimEvents (default `rp2040-0`). */
  deviceId?: string
  /**
   * Boot ROM image. Defaults to Cirku's clean-room ROM (`CIRKU_RP2040_BOOTROM`). Up to 64 KB:
   * rp2040js serves reads below `bootrom.length * 4` from it.
   */
  bootrom?: Uint32Array
}

function stateToMode(state: GPIOPinState): PinDriverMode {
  switch (state) {
    case GPIOPinState.High:
      return 'output_high'
    case GPIOPinState.Low:
      return 'output_low'
    case GPIOPinState.InputPullUp:
      return 'input_pullup'
    default:
      return 'input'
  }
}

function modeToLevel(mode: PinDriverMode): boolean | null {
  return mode === 'output_high' ? true : mode === 'output_low' ? false : null
}

/** GPIO function number of the SPI controllers. */
const FUNCTION_SPI = 1

/** Which SPI controller and signal a GPIO carries when its function is SPI (RP2040 table 2). */
function spiRole(gpio: number): { index: number; role: 'miso' | 'cs' | 'sck' | 'mosi' } {
  return {
    index: (gpio >> 3) & 1,
    role: (['miso', 'cs', 'sck', 'mosi'] as const)[gpio & 3]!,
  }
}

interface I2cActive {
  address: number
  read: boolean
  slave: McuI2cSlaveHandler | undefined
  written: number[]
  readBytes: number[]
}

export class Rp2040Emulator implements McuEmulator {
  readonly deviceId: string
  readonly logicVoltage = 3.3
  readonly i2cBusPins: readonly string[] = I2C_BUS_PINS
  readonly #bootrom: Uint32Array | null
  #clock!: Simulator['clock']
  #mcu!: RP2040
  #flashImage: Uint8Array | null = null
  #timeNs = 0n
  /** Clock nanos at the start of the current slice and the matching sim time. */
  #sliceStartNanos = 0
  #sliceStartNs = 0n
  #events: SimEvent[] = []
  #pinStateVersion = 0
  readonly #pinListeners = new Set<McuPinCycleListener>()
  readonly #i2cSlaves = new Map<number, McuI2cSlaveHandler>()
  readonly #spiSlaves = new Set<McuSpiSlave>()
  #i2cTransactions: I2cTransaction[] = []
  readonly #i2cActive: (I2cActive | null)[] = [null, null]
  #uartRx: number[][] = [[], []]

  constructor(options: Rp2040EmulatorOptions = {}) {
    this.deviceId = options.deviceId ?? 'rp2040-0'
    this.#bootrom = options.bootrom ?? null
    this.#init()
  }

  /** Underlying rp2040js instance (tests, debugging). */
  get rp2040(): RP2040 {
    return this.#mcu
  }

  get timeNs(): bigint {
    return this.#timeNs
  }

  get cycles(): number {
    return Math.floor(this.#clock.nanos / NS_PER_CYCLE)
  }

  get pinStateVersion(): number {
    return this.#pinStateVersion
  }

  /** Loads a `.uf2` image into flash and resets the chip. */
  loadUf2(uf2: Uint8Array): Uf2Image {
    const flash = new Uint8Array(this.#mcu.flash.byteLength).fill(0xff)
    const image = loadUf2Into(uf2, flash)
    this.#flashImage = flash
    this.reset()
    return image
  }

  /** Loads a raw flash image (`.bin`, starting at 0x10000000) and resets the chip. */
  loadBin(bin: Uint8Array): void {
    const flash = new Uint8Array(this.#mcu.flash.byteLength).fill(0xff)
    flash.set(bin.subarray(0, flash.byteLength))
    this.#flashImage = flash
    this.reset()
  }

  reset(): void {
    this.#init()
  }

  resolvePinAlias(pinId: string): string {
    if (pinId === 'LED' || pinId === 'LED_BUILTIN') return 'GP25'
    const m = /^(?:GPIO|D)(\d+)$/.exec(pinId)
    return m ? `GP${m[1]}` : pinId
  }

  runSlice(durationNs: bigint): SimEvent[] {
    this.#events = []
    this.#sliceStartNs = this.#timeNs
    this.#sliceStartNanos = this.#clock.nanos
    const target = this.#sliceStartNanos + Number(durationNs)
    const mcu = this.#mcu
    const core = mcu.core
    const clock = this.#clock
    while (clock.nanos < target) {
      if (core.waiting) {
        const next = clock.nanosToNextAlarm
        const step = Math.min(
          Number.isFinite(next) && next > 0 ? next : target,
          target - clock.nanos,
        )
        clock.tick(Math.max(step, NS_PER_CYCLE))
        // A timer alarm raises its interrupt, which clears `core.waiting` (rp2040js).
      } else {
        const cycles = core.executeInstruction()
        clock.tick(cycles * NS_PER_CYCLE)
      }
    }
    this.#timeNs += durationNs
    this.#drainUartRx()
    const out = this.#events
    this.#events = []
    return out
  }

  setPin(pinId: string, high: boolean): void {
    this.#gpio(pinId).setInputValue(high)
  }

  schedulePinChange(pinId: string, atNs: bigint, high: boolean): void {
    const pin = this.#gpio(pinId)
    const delta = Number(atNs - this.#currentNs())
    if (delta <= 0) {
      pin.setInputValue(high)
      return
    }
    const alarm = this.#clock.createAlarm(() => pin.setInputValue(high))
    alarm.schedule(delta)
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
    const off = this.addPinCycleListener((e) => {
      if (e.pinId !== slave.csPin) return
      if (e.level === false) slave.select()
      else slave.deselect()
    })
    if (this.getPinState(slave.csPin) === 'output_low') slave.select()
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

  /** GP26–GP29 are ADC channels 0–3. */
  getAdcChannelForPin(pinId: string): number | null {
    const m = /^GP(\d+)$/.exec(this.resolvePinAlias(pinId))
    if (!m) return null
    const n = Number(m[1])
    return n >= 26 && n <= 29 ? n - 26 : null
  }

  setAdc(channel: number, voltage: number): void {
    if (channel < 0 || channel > 4)
      throw new RangeError(`ADC channel ${channel} out of range (0..4)`)
    const v = Math.min(Math.max(voltage, 0), this.logicVoltage)
    this.#mcu.adc.channelValues[channel] = Math.round((v / this.logicVoltage) * 4095)
  }

  sendUart(byte: number, port = 0): void {
    const q = this.#uartRx[port]
    if (!q) throw new RangeError(`UART port ${port} does not exist on the RP2040`)
    q.push(byte & 0xff)
    this.#drainUartRx()
  }

  getPinState(pinId: string): PinDriverMode {
    return stateToMode(this.#gpio(pinId).value)
  }

  getAllPinStates(): Record<string, PinDriverMode> {
    const out: Record<string, PinDriverMode> = {}
    for (let i = 0; i < RP2040_GPIO_COUNT; i++)
      out[`GP${i}`] = stateToMode(this.#mcu.gpio[i]!.value)
    return out
  }

  // ------------------------------------------------------------------ internals

  #init(): void {
    // `Simulator` wires an RP2040 to rp2040js's SimulationClock; we step it ourselves (never `execute()`).
    const sim = new Simulator()
    this.#clock = sim.clock
    const mcu = sim.rp2040
    mcu.logger = { debug() {}, info() {}, warn() {}, error() {} } as unknown as RP2040['logger']
    const rom = this.#bootrom ?? CIRKU_RP2040_BOOTROM
    if (rom.length > mcu.bootrom.length) {
      Object.defineProperty(mcu, 'bootrom', { value: new Uint32Array(rom.length) })
    }
    mcu.bootrom.set(rom)
    mcu.reset() // also erases flash (0xff), so the image goes in afterwards
    if (this.#flashImage) mcu.flash.set(this.#flashImage)
    // Start at boot2 in flash (it sets up XIP and jumps to the app), as rp2040js's own runner
    // does; the ROM is used for its function and float tables, not for the boot sequence.
    // boot2 returns to LR unless LR is 0 ("called from the ROM"), then vectors into the app.
    if (this.#flashImage) {
      mcu.core.SP = 0x20041f00 // as the ROM leaves it, below boot2's copy
      mcu.core.LR = 0
      mcu.core.PC = 0x10000000
    }
    this.#mcu = mcu
    this.#timeNs = 0n
    this.#sliceStartNanos = 0
    this.#sliceStartNs = 0n
    this.#events = []
    this.#pinStateVersion++
    this.#i2cTransactions = []
    this.#i2cActive[0] = this.#i2cActive[1] = null
    this.#uartRx = [[], []]

    for (let i = 0; i < RP2040_GPIO_COUNT; i++) {
      const pinId = `GP${i}`
      mcu.gpio[i]!.addListener((state) => this.#onPin(pinId, state))
    }
    mcu.uart.forEach((uart, port) => {
      uart.onByte = (byte) =>
        this.#events.push({
          type: 'uart:tx',
          timeNs: this.#currentNs(),
          deviceId: this.deviceId,
          port,
          byte,
        })
    })
    mcu.spi.forEach((spi, index) => {
      spi.onTransmit = (value) => {
        let reply = 0
        for (const slave of this.#spiSlaves) {
          if (!this.#onSpi(slave, index) || this.getPinState(slave.csPin) !== 'output_low') continue
          reply = slave.transfer(value & 0xff, this.#currentNs())
          break
        }
        const hz = spi.clockFrequency
        const ns = hz > 0 ? (spi.dataBits * 1e9) / hz : 0
        this.#clock.createAlarm(() => spi.completeTransmit(reply)).schedule(ns)
      }
    })
    for (const slave of this.#spiSlaves) slave.reset?.()
    mcu.i2c.forEach((i2c, bus) => {
      i2c.onStart = () => i2c.completeStart()
      i2c.onConnect = (address, mode) => {
        const slave = this.#i2cSlaves.get(address)
        this.#i2cActive[bus] = {
          address,
          read: mode === I2CMode.Read,
          slave,
          written: [],
          readBytes: [],
        }
        i2c.completeConnect(slave !== undefined)
      }
      i2c.onWriteByte = (value) => {
        this.#i2cActive[bus]?.written.push(value)
        i2c.completeWrite(true)
      }
      i2c.onReadByte = () => {
        const active = this.#i2cActive[bus]
        const value = (active?.slave?.onRead?.(this.#currentNs()) ?? 0xff) & 0xff
        active?.readBytes.push(value)
        i2c.completeRead(value)
      }
      i2c.onStop = () => {
        this.#finishI2c(bus)
        i2c.completeStop()
      }
    })
  }

  /** The slave's bus wires sit on pins the sketch routed to SPI controller `index`. */
  #onSpi(slave: McuSpiSlave, index: number): boolean {
    if (!slave.bus) return true
    return (['sck', 'mosi', 'miso'] as const).every((role) => {
      const m = /^GP(\d+)$/.exec(slave.bus![role])
      if (!m) return false
      const n = Number(m[1])
      const own = spiRole(n)
      return (
        own.index === index &&
        own.role === role &&
        this.#mcu.gpio[n]!.functionSelect === FUNCTION_SPI
      )
    })
  }

  #finishI2c(bus: number): void {
    const active = this.#i2cActive[bus]
    this.#i2cActive[bus] = null
    if (!active) return
    const timeNs = this.#currentNs()
    if (!active.read && active.written.length > 0) {
      const data = Uint8Array.from(active.written)
      active.slave?.onWrite?.(data, timeNs)
      this.#i2cTransactions.push({ address: active.address, direction: 'write', data, timeNs })
    } else if (active.read) {
      this.#i2cTransactions.push({
        address: active.address,
        direction: 'read',
        data: Uint8Array.from(active.readBytes),
        timeNs,
      })
    }
  }

  #currentNs(): bigint {
    return this.#sliceStartNs + BigInt(Math.round(this.#clock.nanos - this.#sliceStartNanos))
  }

  #onPin(pinId: string, state: GPIOPinState): void {
    this.#pinStateVersion++
    const mode = stateToMode(state)
    const level = modeToLevel(mode)
    const timeNs = this.#currentNs()
    this.#events.push({ type: 'pin:change', timeNs, deviceId: this.deviceId, pinId, mode, level })
    if (this.#pinListeners.size > 0) {
      const event = { pinId, cycles: this.cycles, timeNs, mode, level }
      for (const l of this.#pinListeners) l(event)
    }
  }

  #drainUartRx(): void {
    this.#uartRx.forEach((q, port) => {
      while (q.length > 0) this.#mcu.uart[port]!.feedByte(q.shift()!)
    })
  }

  #gpio(pinId: string) {
    const canonical = this.resolvePinAlias(pinId)
    const m = /^GP(\d+)$/.exec(canonical)
    const pin = m ? this.#mcu.gpio[Number(m[1])] : undefined
    if (!pin) throw new Error(`Unknown pin "${pinId}" on the RP2040`)
    return pin
  }
}
