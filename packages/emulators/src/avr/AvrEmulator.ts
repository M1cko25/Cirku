import {
  ADCMuxInputType,
  AVRADC,
  AVRIOPort,
  AVRTimer,
  AVRUSART,
  CPU,
  PinState,
  avrInstruction,
  type ADCMuxInput,
  type AVRPortConfig,
  type AVRTimerConfig,
} from 'avr8js'
import type { PinDriverMode, SimEvent } from '@cirku/sim-core'
import { parseIntelHexInto } from '../intelHex'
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
}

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
export class AvrEmulator {
  readonly profile: AvrMcuProfile
  readonly mcu: SupportedMcu
  readonly deviceId: string
  readonly clockHz: number
  readonly logicVoltage: number

  #progMem: Uint16Array
  #cpu!: CPU
  #ports = new Map<AvrPortName, AVRIOPort>()
  #portConfigs = new Map<AvrPortName, AVRPortConfig>()
  #timers: AVRTimer[] = []
  #timerConfigs: AVRTimerConfig[] = []
  #usarts: AVRUSART[] = []
  #adc!: AVRADC

  #pinsById = new Map<string, PinBinding>()
  #pinsByAlias = new Map<string, PinBinding>()
  #pinsByPortBit = new Map<string, PinBinding>()
  #lastPinModes = new Map<string, PinDriverMode>()
  #lastPwm = new Map<string, PwmSnapshot>()
  #adcVoltages: number[] = []
  #rxQueues: number[][] = []

  #timeNs = 0n
  #sliceEvents: SimEvent[] = []
  #loadedHex: string | null = null

  constructor(options: AvrEmulatorOptions = {}) {
    this.mcu = options.mcu ?? 'atmega328p'
    this.profile = getAvrMcuProfile(this.mcu)
    this.deviceId = options.deviceId ?? 'avr-0'
    this.clockHz = options.clockHz ?? this.profile.defaultClockHz
    this.logicVoltage = options.logicVoltage ?? this.profile.defaultLogicVoltage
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
    while (this.#cpu.cycles < targetCycles) {
      avrInstruction(this.#cpu)
      this.#cpu.tick()
    }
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
    while (this.#cpu.cycles < targetCycles) {
      avrInstruction(this.#cpu)
      this.#cpu.tick()
    }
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
    this.#timeNs = 0n
    this.#sliceEvents = []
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

    this.#cpu = new CPU(this.#progMem, this.profile.sramBytes)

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

    // Attach GPIO listeners in deterministic port order
    for (const portName of portNames) {
      const port = this.#ports.get(portName)
      if (!port) continue
      port.addListener(() => {
        for (let bit = 0; bit < 8; bit++) {
          const binding = this.#pinsByPortBit.get(`${portName}:${bit}`)
          if (!binding) continue
          const mode = pinStateToDriverMode(port.pinState(bit))
          const prev = this.#lastPinModes.get(binding.pinId)
          if (mode !== prev) {
            this.#lastPinModes.set(binding.pinId, mode)
            const level = driverModeToLevel(mode)
            this.#emit({
              type: 'pin:change',
              timeNs: this.#cyclesToNs(this.#cpu.cycles),
              deviceId: this.deviceId,
              pinId: binding.pinId,
              mode,
              level,
              voltage: level === null ? undefined : level ? this.logicVoltage : 0,
            })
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
