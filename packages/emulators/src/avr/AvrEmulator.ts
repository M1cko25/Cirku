import {
  ADCMuxInputType,
  AVRADC,
  AVRIOPort,
  AVRSPI,
  AVRTimer,
  AVRTWI,
  AVRUSART,
  CPU,
  PinState,
  avrInstruction,
  spiConfig,
  type ADCMuxInput,
  type AVRPortConfig,
  type AVRTimerConfig,
  type TWIEventHandler,
} from 'avr8js'
import type { I2cTransaction } from '@cirku/parts/sdk'
import type { McuEmulator, McuI2cSlaveHandler, McuPinCycleListener } from '../mcu'
import type { PinDriverMode, SimEvent } from '@cirku/sim-core'
import { parseIntelHexInto } from '../intelHex'
import { avrInstructionFast } from './fastInstruction.generated'
import {
  getAvrMcuProfile,
  type AvrMcuProfile,
  type AvrPortName,
  type AvrTimerChannelMapping,
  type SupportedMcu,
} from './profiles'

export interface AvrEmulatorOptions {
  /** Target AVR MCU (default: 'atmega328p'). */
  mcu?: SupportedMcu
  /** Logical device identifier attached to emitted SimEvents (default: 'avr-0'). */
  deviceId?: string
  /** Clock frequency in Hz (defaults to profile's defaultClockHz, 16 MHz). */
  clockHz?: number
  /** Logic HIGH voltage in volts (defaults to profile's defaultLogicVoltage, 5 V). */
  logicVoltage?: number
  /**
   * Instruction loop: `'fast'` (default) uses the table-decoded copy of avr8js's instruction set
   * and skips `cpu.tick()` when no clock event or interrupt is due; `'avr8js'` runs avr8js's
   * own `avrInstruction` + `tick` every instruction. Both give identical results (tests compare
   * them); the stock loop is kept as the reference.
   */
  core?: AvrCoreLoop
}

export type AvrCoreLoop = 'fast' | 'avr8js'

/**
 * A device on the hardware SPI bus (the W5100 of an Ethernet shield, 9.12). It is selected while
 * its chip-select pin is driven LOW by the sketch; every SPI byte the sketch sends while it is
 * selected goes to `transfer`, which returns the byte the device sends back.
 */
export interface AvrSpiSlave {
  /** Board pin id of the chip select (`D10`). */
  readonly csPin: string
  select(): void
  deselect(): void
  transfer(byte: number): number
  /** The MCU was reset. */
  reset?(): void
}

/** Run `cpu` until `cpu.cycles >= targetCycles` with avr8js's own decoder and tick. */
function runCyclesStock(cpu: CPU, targetCycles: number): void {
  while (cpu.cycles < targetCycles) {
    avrInstruction(cpu)
    cpu.tick()
  }
}

/**
 * Same as `runCyclesStock`, faster: table-decoded instructions, and `cpu.tick()` only when it
 * would do something (a clock event is due, or an interrupt is pending while SREG.I is set),
 * which are exactly the two checks `tick()` makes.
 */
function runCyclesFast(cpu: CPU, targetCycles: number): void {
  const data = cpu.data
  // `nextClockEvent` is private in avr8js's typings (a sorted linked list, head = next due).
  const events = cpu as unknown as { readonly nextClockEvent: { readonly cycles: number } | null }
  while (cpu.cycles < targetCycles) {
    avrInstructionFast(cpu)
    const event = events.nextClockEvent
    if (
      (event !== null && event.cycles <= cpu.cycles) ||
      (cpu.nextInterrupt >= 0 && (data[95]! & 0x80) !== 0)
    ) {
      cpu.tick()
    }
  }
}

/** Cycle-accurate callback invoked immediately when an AVR GPIO pin changes drive mode. */
export type AvrPinCycleListener = McuPinCycleListener

/** Synchronous I2C slave device handler attached to `AvrEmulator`'s hardware TWI peripheral. */
export type AvrI2cSlaveHandler = McuI2cSlaveHandler

interface PinBinding {
  readonly pinId: string
  readonly portName: AvrPortName
  readonly bit: number
  readonly port: AVRIOPort
}

interface PwmSnapshot {
  duty: number
  frequencyHz: number
}

function pinStateToDriverMode(state: PinState): PinDriverMode {
  switch (state) {
    case PinState.High:
      return 'output_high'
    case PinState.Low:
      return 'output_low'
    case PinState.InputPullUp:
      return 'input_pullup'
    case PinState.Input:
    default:
      return 'input'
  }
}

function driverModeToLevel(mode: PinDriverMode): boolean | null {
  if (mode === 'output_high') return true
  if (mode === 'output_low') return false
  return null
}

function isFastPwmWgm(bits: 8 | 16, wgm: number): boolean {
  if (bits === 8) return wgm === 3 || wgm === 7
  return wgm === 5 || wgm === 6 || wgm === 7 || wgm === 14 || wgm === 15
}

function isPhasePwmWgm(bits: 8 | 16, wgm: number): boolean {
  if (bits === 8) return wgm === 1 || wgm === 5
  return wgm === 1 || wgm === 2 || wgm === 3 || wgm === 8 || wgm === 9 || wgm === 10 || wgm === 11
}

/**
 * Pure, deterministic AVR microcontroller emulator built on avr8js.
 * Runs cleanly in Node.js (headless tests) and inside a Web Worker (via Comlink).
 */
export class AvrEmulator implements McuEmulator {
  readonly profile: AvrMcuProfile
  readonly mcu: SupportedMcu
  readonly deviceId: string
  readonly clockHz: number
  readonly logicVoltage: number
  readonly coreLoop: AvrCoreLoop

  #runCycles: (cpu: CPU, targetCycles: number) => void
  #progMem: Uint16Array
  #cpu!: CPU
  #ports = new Map<AvrPortName, AVRIOPort>()
  #portConfigs = new Map<AvrPortName, AVRPortConfig>()
  #timers: AVRTimer[] = []
  #timerConfigs: AVRTimerConfig[] = []
  #usarts: AVRUSART[] = []
  #adc!: AVRADC
  #twi!: AVRTWI
  #spi!: AVRSPI
  readonly #spiSlaves = new Set<AvrSpiSlave>()

  #pinsById = new Map<string, PinBinding>()
  #pinsByAlias = new Map<string, PinBinding>()
  #pinsByPortBit = new Map<string, PinBinding>()
  #lastPinModes = new Map<string, PinDriverMode>()
  #lastPwm = new Map<string, PwmSnapshot>()
  #adcVoltages: number[] = []
  #rxQueues: number[][] = []
  #pinCycleListeners = new Set<AvrPinCycleListener>()
  #i2cSlaves = new Map<number, AvrI2cSlaveHandler>()
  #i2cTransactions: I2cTransaction[] = []

  #pinStateVersion = 0
  #timeNs = 0n
  #sliceEvents: SimEvent[] = []
  #loadedHex: string | null = null

  constructor(options: AvrEmulatorOptions = {}) {
    this.mcu = options.mcu ?? 'atmega328p'
    this.profile = getAvrMcuProfile(this.mcu)
    this.deviceId = options.deviceId ?? 'avr-0'
    this.clockHz = options.clockHz ?? this.profile.defaultClockHz
    this.logicVoltage = options.logicVoltage ?? this.profile.defaultLogicVoltage
    this.coreLoop = options.core ?? 'fast'
    this.#runCycles = this.coreLoop === 'avr8js' ? runCyclesStock : runCyclesFast
    if (this.clockHz <= 0) {
      throw new RangeError('clockHz must be greater than 0')
    }

    this.#progMem = new Uint16Array(this.profile.flashBytes / 2)
    this.#adcVoltages = new Array<number>(this.profile.adc.numChannels).fill(0)
    this.#initMachine()
  }

  get cycles(): number {
    return this.#cpu.cycles
  }

  get timeNs(): bigint {
    return this.#timeNs
  }

  /**
   * Increases whenever a GPIO port's output or direction changes (avr8js `writeGpio` ran our
   * listener) or the machine is re-initialised. `getAllPinStates()` can only return something new
   * after this changed, so callers can skip re-reading the pins.
   */
  get pinStateVersion(): number {
    return this.#pinStateVersion
  }

  /** Expose the underlying avr8js CPU for advanced inspection/debugging in tests. */
  get cpu(): CPU {
    return this.#cpu
  }

  /** Parse and load an Intel HEX firmware image into Flash, resetting the MCU to t = 0. */
  loadHex(hexText: string): void {
    const flashBytes = new Uint8Array(this.profile.flashBytes)
    parseIntelHexInto(hexText, flashBytes)
    this.#progMem = new Uint16Array(flashBytes.buffer)
    this.#loadedHex = hexText
    this.#initMachine()
  }

  /** Reset CPU registers, SRAM, peripherals, timers, queues, and virtual clock while keeping loaded flash. */
  reset(): void {
    if (this.#loadedHex !== null) {
      const flashBytes = new Uint8Array(this.profile.flashBytes)
      parseIntelHexInto(this.#loadedHex, flashBytes)
      this.#progMem = new Uint16Array(flashBytes.buffer)
    }
    this.#initMachine()
  }

  /** Advance the MCU by `durationNs` of virtual time and return all emitted events in cycle order. */
  runSlice(durationNs: bigint): SimEvent[] {
    if (durationNs < 0n) {
      throw new RangeError('Slice duration must be non-negative')
    }
    if (durationNs === 0n) {
      return []
    }

    const nextTimeNs = this.#timeNs + durationNs
    const targetCycles = Number((nextTimeNs * BigInt(this.clockHz)) / 1_000_000_000n)
    this.#sliceEvents = []

    this.#drainUartRx()
    this.#runCycles(this.#cpu, targetCycles)
    this.#drainUartRx()

    this.#timeNs = nextTimeNs
    this.#samplePwmChannels()

    const events = this.#sliceEvents
    this.#sliceEvents = []
    return events
  }

  /** Advance the MCU by an exact number of CPU clock cycles and return emitted events. */
  runCycles(cycleCount: number): SimEvent[] {
    if (cycleCount < 0) {
      throw new RangeError('cycleCount must be non-negative')
    }
    if (cycleCount === 0) return []

    const targetCycles = this.#cpu.cycles + Math.floor(cycleCount)
    this.#sliceEvents = []

    this.#drainUartRx()
    this.#runCycles(this.#cpu, targetCycles)
    this.#drainUartRx()

    this.#timeNs = this.#cyclesToNs(this.#cpu.cycles)
    this.#samplePwmChannels()

    const events = this.#sliceEvents
    this.#sliceEvents = []
    return events
  }

  /** Set the external digital input level seen on a pin (`D2`, `PB5`, `A0`, etc.). */
  setPin(pinIdOrAlias: string, high: boolean): void {
    const binding = this.#resolvePin(pinIdOrAlias)
    if (!binding) {
      throw new Error(`Unknown pin "${pinIdOrAlias}" on ${this.mcu}`)
    }
    binding.port.setPin(binding.bit, high)
  }

  /**
   * Schedule an exact cycle-accurate external digital pin transition at virtual timestamp `atNs`
   * (used for one-wire DHT22 responses and HC-SR04 ECHO pulses).
   */
  schedulePinChange(pinIdOrAlias: string, atNs: bigint, high: boolean): void {
    const binding = this.#resolvePin(pinIdOrAlias)
    if (!binding) {
      throw new Error(`Unknown pin "${pinIdOrAlias}" on ${this.mcu}`)
    }
    const targetCycles = Number((atNs * BigInt(this.clockHz)) / 1_000_000_000n)
    const deltaCycles = Math.max(0, targetCycles - this.#cpu.cycles)
    this.#cpu.addClockEvent(() => {
      binding.port.setPin(binding.bit, high)
    }, deltaCycles)
  }

  get i2cBusPins(): readonly string[] {
    return this.mcu === 'atmega2560' ? ['SDA', 'SCL', 'D20', 'D21'] : ['SDA', 'SCL', 'A4', 'A5']
  }

  resolvePinAlias(pinId: string): string {
    if (pinId === 'SDA') return this.mcu === 'atmega2560' ? 'D20' : 'A4'
    if (pinId === 'SCL') return this.mcu === 'atmega2560' ? 'D21' : 'A5'
    return pinId
  }

  /** Register a cycle-accurate GPIO transition listener. Returns an unsubscribe function. */
  addPinCycleListener(listener: AvrPinCycleListener): () => void {
    this.#pinCycleListeners.add(listener)
    return () => {
      this.#pinCycleListeners.delete(listener)
    }
  }

  /** Attach a device to the hardware SPI bus. Returns an unsubscribe function. */
  registerSpiSlave(slave: AvrSpiSlave): () => void {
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

  /** Register a 7-bit I2C slave handler on the MCU's hardware TWI bus. Returns an unsubscribe function. */
  registerI2cDevice(address: number, handler: AvrI2cSlaveHandler): () => void {
    const addr = address & 0x7f
    this.#i2cSlaves.set(addr, handler)
    return () => {
      if (this.#i2cSlaves.get(addr) === handler) {
        this.#i2cSlaves.delete(addr)
      }
    }
  }

  /** Drain all completed I2C transactions recorded since the last drain. */
  drainI2cTransactions(): I2cTransaction[] {
    if (this.#i2cTransactions.length === 0) return []
    const out = this.#i2cTransactions
    this.#i2cTransactions = []
    return out
  }

  /** Resolve a board pin id (`A0`, `A5`, etc.) to its ADC channel index, or `null` if not an ADC pin. */
  getAdcChannelForPin(pinId: string): number | null {
    const m = /^A(\d+)$/.exec(pinId)
    if (!m) return null
    const ch = Number(m[1])
    if (!Number.isInteger(ch) || ch < 0 || ch >= this.profile.adc.numChannels) return null
    return ch
  }

  /** Set the analog input voltage (in volts) on an ADC channel (`0..numChannels-1`). */
  setAdc(channel: number, voltage: number): void {
    if (channel < 0 || channel >= this.profile.adc.numChannels) {
      throw new RangeError(
        `ADC channel ${channel} out of range (0..${this.profile.adc.numChannels - 1}) on ${this.mcu}`,
      )
    }
    const clamped = Math.min(Math.max(voltage, 0), this.#adc.avcc)
    this.#adcVoltages[channel] = clamped
    this.#adc.channelValues[channel] = clamped
  }

  /** Queue a byte (0..255) for UART RX delivery on the given hardware USART port (default 0). */
  sendUart(byte: number, port = 0): void {
    const queue = this.#rxQueues[port]
    if (!queue) {
      throw new RangeError(`UART port ${port} does not exist on ${this.mcu}`)
    }
    queue.push(byte & 0xff)
    this.#drainUartRxPort(port)
  }

  /** Read the current electrical drive mode of a pin (`D13`, `PB5`, etc.). */
  getPinState(pinIdOrAlias: string): PinDriverMode {
    const binding = this.#resolvePin(pinIdOrAlias)
    if (!binding) {
      throw new Error(`Unknown pin "${pinIdOrAlias}" on ${this.mcu}`)
    }
    return pinStateToDriverMode(binding.port.pinState(binding.bit))
  }

  /** Snapshot the current drive mode of every mapped board pin (keyed by canonical pinId). */
  getAllPinStates(): Record<string, PinDriverMode> {
    const result: Record<string, PinDriverMode> = {}
    for (const [pinId, binding] of this.#pinsById) {
      result[pinId] = pinStateToDriverMode(binding.port.pinState(binding.bit))
    }
    return result
  }

  #initMachine(): void {
    this.#pinStateVersion++
    this.#timeNs = 0n
    this.#sliceEvents = []
    this.#i2cTransactions = []
    this.#ports.clear()
    this.#portConfigs.clear()
    this.#timers = []
    this.#timerConfigs = []
    this.#usarts = []
    this.#pinsById.clear()
    this.#pinsByAlias.clear()
    this.#pinsByPortBit.clear()
    this.#lastPinModes.clear()
    this.#lastPwm.clear()

    // avr8js sizes the data space as 0x100 bytes of registers/IO + `sramBytes`. The ATmega2560
    // has 0x200 bytes of (extended) I/O, so its SRAM ends at 0x21FF: without the extra 0x100 the
    // stack (initialised to RAMEND by the firmware) fell outside the data array and the first
    // RET jumped to garbage, so every Mega sketch reset in a loop.
    this.#cpu = new CPU(this.#progMem, this.profile.sramBytes + this.profile.ioBytes - 0x100)

    const portNames = (Object.keys(this.profile.ports) as AvrPortName[]).sort()
    for (const portName of portNames) {
      const config = this.profile.ports[portName]
      if (!config) continue
      const port = new AVRIOPort(this.#cpu, config)
      this.#ports.set(portName, port)
      this.#portConfigs.set(portName, config)
    }

    for (const mapping of this.profile.pins) {
      const port = this.#ports.get(mapping.port)
      if (!port) continue
      const binding: PinBinding = {
        pinId: mapping.pinId,
        portName: mapping.port,
        bit: mapping.bit,
        port,
      }
      this.#pinsById.set(mapping.pinId, binding)
      this.#pinsByAlias.set(`P${mapping.port}${mapping.bit}`, binding)
      this.#pinsByPortBit.set(`${mapping.port}:${mapping.bit}`, binding)
      this.#lastPinModes.set(mapping.pinId, pinStateToDriverMode(port.pinState(mapping.bit)))
    }

    // Standard I2C pin aliases (Uno: SDA=A4, SCL=A5; Mega: SDA=D20, SCL=D21)
    if (this.mcu === 'atmega328p') {
      const sda = this.#pinsById.get('A4')
      const scl = this.#pinsById.get('A5')
      if (sda) this.#pinsByAlias.set('SDA', sda)
      if (scl) this.#pinsByAlias.set('SCL', scl)
    } else if (this.mcu === 'atmega2560') {
      const sda = this.#pinsById.get('D20')
      const scl = this.#pinsById.get('D21')
      if (sda) this.#pinsByAlias.set('SDA', sda)
      if (scl) this.#pinsByAlias.set('SCL', scl)
    }

    // Attach GPIO listeners in deterministic port order
    for (const portName of portNames) {
      const port = this.#ports.get(portName)
      if (!port) continue
      port.addListener(() => {
        this.#pinStateVersion++
        for (let bit = 0; bit < 8; bit++) {
          const binding = this.#pinsByPortBit.get(`${portName}:${bit}`)
          if (!binding) continue
          const mode = pinStateToDriverMode(port.pinState(bit))
          const prev = this.#lastPinModes.get(binding.pinId)
          if (mode !== prev) {
            this.#lastPinModes.set(binding.pinId, mode)
            const level = driverModeToLevel(mode)
            const timeNs = this.#cyclesToNs(this.#cpu.cycles)
            this.#emit({
              type: 'pin:change',
              timeNs,
              deviceId: this.deviceId,
              pinId: binding.pinId,
              mode,
              level,
              voltage: level === null ? undefined : level ? this.logicVoltage : 0,
            })
            if (this.#pinCycleListeners.size > 0) {
              const cycleEvent = {
                pinId: binding.pinId,
                cycles: this.#cpu.cycles,
                timeNs,
                mode,
                level,
              }
              for (const listener of [...this.#pinCycleListeners]) {
                listener(cycleEvent)
              }
            }
          }
        }
      })
    }

    // Timers (must be created after GPIO ports so timerOverridePin finds cpu.gpioByPort)
    for (const timerCfg of this.profile.timers) {
      this.#timers.push(new AVRTimer(this.#cpu, timerCfg))
      this.#timerConfigs.push(timerCfg)
    }
    for (const ch of this.profile.timerChannels) {
      this.#lastPwm.set(ch.pinId, { duty: 0, frequencyHz: 0 })
    }

    // USARTs
    this.#rxQueues = this.profile.usarts.map(() => [])
    this.profile.usarts.forEach((usartCfg, portIndex) => {
      const usart = new AVRUSART(this.#cpu, usartCfg, this.clockHz)
      usart.onByteTransmit = (byte: number) => {
        this.#emit({
          type: 'uart:tx',
          timeNs: this.#cyclesToNs(this.#cpu.cycles),
          deviceId: this.deviceId,
          port: portIndex,
          byte: byte & 0xff,
        })
      }
      usart.onRxComplete = () => {
        this.#drainUartRxPort(portIndex)
      }
      usart.onConfigurationChange = () => {
        this.#drainUartRxPort(portIndex)
      }
      this.#usarts.push(usart)
    })

    // ADC
    this.#adc = new AVRADC(this.#cpu, this.profile.adc)
    this.#adc.avcc = this.logicVoltage
    this.#adc.aref = this.logicVoltage
    for (let i = 0; i < this.#adcVoltages.length; i++) {
      this.#adc.channelValues[i] = this.#adcVoltages[i] ?? 0
    }
    this.#adc.onADCRead = (input: ADCMuxInput) => {
      let channel = -1
      let voltage = 0
      switch (input.type) {
        case ADCMuxInputType.SingleEnded:
          channel = input.channel
          voltage = Number(this.#adc.channelValues[input.channel] ?? 0)
          break
        case ADCMuxInputType.Constant:
          voltage = input.voltage
          break
        case ADCMuxInputType.Temperature:
          channel = 8
          voltage = 0.378125
          break
        case ADCMuxInputType.Differential:
          channel = input.positiveChannel
          voltage =
            input.gain *
            (Number(this.#adc.channelValues[input.positiveChannel] ?? 0) -
              Number(this.#adc.channelValues[input.negativeChannel] ?? 0))
          break
      }
      const ref = this.#adc.referenceVoltage
      const rawValue = ref > 0 ? (voltage / ref) * 1024 : 0
      const result = Math.min(Math.max(Math.floor(rawValue), 0), 1023)
      this.#cpu.addClockEvent(() => {
        this.#adc.completeADCRead(result)
        this.#emit({
          type: 'adc:read',
          timeNs: this.#cyclesToNs(this.#cpu.cycles),
          deviceId: this.deviceId,
          channel,
          voltage,
          value: result,
        })
      }, this.#adc.sampleCycles)
    }

    // Hardware TWI / I2C peripheral
    this.#twi = new AVRTWI(this.#cpu, this.profile.twi, this.clockHz)
    this.#twi.eventHandler = this.#createTwiEventHandler()

    // Hardware SPI master: the byte goes to the slave whose chip select is LOW (none: MISO reads 0).
    this.#spi = new AVRSPI(
      this.#cpu,
      { ...spiConfig, spiInterrupt: this.mcu === 'atmega2560' ? 0x30 : spiConfig.spiInterrupt },
      this.clockHz,
    )
    const spi = this.#spi
    spi.onByte = (value) => {
      let reply = 0
      for (const slave of this.#spiSlaves) {
        if (this.getPinState(slave.csPin) === 'output_low') {
          reply = slave.transfer(value)
          break
        }
      }
      this.#cpu.addClockEvent(() => spi.completeTransfer(reply), spi.transferCycles)
    }
    for (const slave of this.#spiSlaves) slave.reset?.()
  }

  #createTwiEventHandler(): TWIEventHandler {
    let activeAddr: number | null = null
    let activeWrite = true
    let txBytes: number[] = []
    let txStartNs = 0n

    const flushTransaction = () => {
      if (activeAddr === null) return
      const addr = activeAddr
      const isWrite = activeWrite
      const payload = new Uint8Array(txBytes)
      const timeNs = this.#cyclesToNs(this.#cpu.cycles)
      activeAddr = null
      txBytes = []

      if (isWrite && payload.length > 0) {
        const slave = this.#i2cSlaves.get(addr)
        slave?.onWrite?.(payload, timeNs)
        this.#i2cTransactions.push({
          address: addr,
          direction: 'write',
          data: payload,
          timeNs: txStartNs,
        })
      } else if (!isWrite && payload.length > 0) {
        this.#i2cTransactions.push({
          address: addr,
          direction: 'read',
          data: payload,
          timeNs: txStartNs,
        })
      }
    }

    return {
      start: (repeated: boolean) => {
        if (repeated) flushTransaction()
        this.#twi.completeStart()
      },
      stop: () => {
        flushTransaction()
        this.#twi.completeStop()
      },
      connectToSlave: (addr: number, write: boolean) => {
        const slave = this.#i2cSlaves.get(addr & 0x7f)
        if (slave) {
          activeAddr = addr & 0x7f
          activeWrite = write
          txBytes = []
          txStartNs = this.#cyclesToNs(this.#cpu.cycles)
          this.#twi.completeConnect(true)
        } else {
          activeAddr = null
          this.#twi.completeConnect(false)
        }
      },
      writeByte: (value: number) => {
        if (activeAddr !== null && activeWrite) {
          txBytes.push(value & 0xff)
          this.#twi.completeWrite(true)
        } else {
          this.#twi.completeWrite(false)
        }
      },
      readByte: () => {
        if (activeAddr !== null && !activeWrite) {
          const slave = this.#i2cSlaves.get(activeAddr)
          const byte = slave?.onRead
            ? slave.onRead(this.#cyclesToNs(this.#cpu.cycles)) & 0xff
            : 0xff
          txBytes.push(byte)
          this.#twi.completeRead(byte)
        } else {
          this.#twi.completeRead(0xff)
        }
      },
    }
  }

  #resolvePin(pinIdOrAlias: string): PinBinding | undefined {
    return this.#pinsById.get(pinIdOrAlias) ?? this.#pinsByAlias.get(pinIdOrAlias)
  }

  #cyclesToNs(cycles: number): bigint {
    return (BigInt(cycles) * 1_000_000_000n) / BigInt(this.clockHz)
  }

  #emit(event: SimEvent): void {
    this.#sliceEvents.push(event)
  }

  #drainUartRx(): void {
    for (let i = 0; i < this.#usarts.length; i++) {
      this.#drainUartRxPort(i)
    }
  }

  #drainUartRxPort(portIndex: number): void {
    const usart = this.#usarts[portIndex]
    const queue = this.#rxQueues[portIndex]
    if (!usart || !queue || queue.length === 0) return
    if (usart.rxBusy || !usart.rxEnable) return
    const byte = queue.shift()!
    const accepted = usart.writeByte(byte)
    if (accepted) {
      this.#emit({
        type: 'uart:rx',
        timeNs: this.#cyclesToNs(this.#cpu.cycles),
        deviceId: this.deviceId,
        port: portIndex,
        byte,
      })
    } else {
      // Put back if USART refused delivery
      queue.unshift(byte)
    }
  }

  #samplePwmChannels(): void {
    const activeByPin = new Map<string, PwmSnapshot>()

    for (const ch of this.profile.timerChannels) {
      const sample = this.#computeChannelPwm(ch)
      if (sample.frequencyHz > 0) {
        activeByPin.set(ch.pinId, sample)
      } else if (!activeByPin.has(ch.pinId)) {
        activeByPin.set(ch.pinId, sample)
      }
    }

    for (const [pinId, current] of activeByPin) {
      const prev = this.#lastPwm.get(pinId) ?? { duty: 0, frequencyHz: 0 }
      if (prev.duty !== current.duty || prev.frequencyHz !== current.frequencyHz) {
        this.#lastPwm.set(pinId, current)
        this.#emit({
          type: 'pwm:change',
          timeNs: this.#timeNs,
          deviceId: this.deviceId,
          pinId,
          duty: current.duty,
          frequencyHz: current.frequencyHz,
        })
      }
    }
  }

  #computeChannelPwm(ch: AvrTimerChannelMapping): PwmSnapshot {
    const timer = this.#timers[ch.timerIndex]
    const config = this.#timerConfigs[ch.timerIndex]
    const portCfg = this.#portConfigs.get(ch.port)
    if (!timer || !config || !portCfg) {
      return { duty: 0, frequencyHz: 0 }
    }

    const divider = config.dividers[timer.CS]
    if (!divider) {
      return { duty: 0, frequencyHz: 0 }
    }

    // Pin must be configured as output in DDRx
    const ddr = this.#cpu.data[portCfg.DDR] ?? 0
    if (((ddr >> ch.bit) & 1) === 0) {
      return { duty: 0, frequencyHz: 0 }
    }

    const wgm = timer.WGM
    const fastPwm = isFastPwmWgm(config.bits, wgm)
    const phasePwm = isPhasePwmWgm(config.bits, wgm)
    if (!fastPwm && !phasePwm) {
      return { duty: 0, frequencyHz: 0 }
    }

    const tccra = timer.TCCRA
    const compShift = ch.channel === 'A' ? 6 : ch.channel === 'B' ? 4 : 2
    const comp = (tccra >> compShift) & 0x3
    if (comp !== 2 && comp !== 3) {
      return { duty: 0, frequencyHz: 0 }
    }

    const ocrAddr =
      ch.channel === 'A' ? config.OCRA : ch.channel === 'B' ? config.OCRB : config.OCRC
    if (!ocrAddr) {
      return { duty: 0, frequencyHz: 0 }
    }
    const ocrLo = this.#cpu.data[ocrAddr] ?? 0
    const ocr = config.bits === 16 ? ((this.#cpu.data[ocrAddr + 1] ?? 0) << 8) | ocrLo : ocrLo
    const top = timer.TOP

    if (fastPwm) {
      const periodCounts = top + 1
      if (periodCounts <= 0) return { duty: 0, frequencyHz: 0 }
      const rawDuty = Math.min(1, Math.max(0, (ocr + 1) / periodCounts))
      const duty = comp === 3 ? 1 - rawDuty : rawDuty
      const frequencyHz = this.clockHz / (divider * periodCounts)
      return { duty, frequencyHz }
    }

    if (top <= 0) return { duty: 0, frequencyHz: 0 }
    const rawDuty = Math.min(1, Math.max(0, ocr / top))
    const duty = comp === 3 ? 1 - rawDuty : rawDuty
    const frequencyHz = this.clockHz / (2 * divider * top)
    return { duty, frequencyHz }
  }
}
