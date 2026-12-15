/** Electrical drive mode of a digital/MCU pin. */
export type PinDriverMode = 'output_high' | 'output_low' | 'input' | 'input_pullup'

export interface PinChangeEvent {
  readonly type: 'pin:change'
  readonly timeNs: bigint
  readonly deviceId: string
  readonly pinId: string
  readonly mode: PinDriverMode
  /** Driven digital logic level: true = HIGH, false = LOW, null = high-Z / input. */
  readonly level: boolean | null
  /** Optional nominal voltage when known (e.g. 5 or 0). */
  readonly voltage?: number
}

export interface UartTxEvent {
  readonly type: 'uart:tx'
  readonly timeNs: bigint
  readonly deviceId: string
  /** Hardware UART port index (0 = Serial/USART0, 1 = USART1, ...). */
  readonly port: number
  /** Transmitted byte (0..255). */
  readonly byte: number
}

export interface UartRxEvent {
  readonly type: 'uart:rx'
  readonly timeNs: bigint
  readonly deviceId: string
  /** Hardware UART port index (0 = Serial/USART0, 1 = USART1, ...). */
  readonly port: number
  /** Received byte (0..255). */
  readonly byte: number
}

export interface AdcReadEvent {
  readonly type: 'adc:read'
  readonly timeNs: bigint
  readonly deviceId: string
  /** ADC input channel index (e.g. 0..7 on ATmega328P). */
  readonly channel: number
  /** Sampled analog voltage in volts. */
  readonly voltage: number
  /** Quantized ADC conversion result (e.g. 0..1023 for 10-bit ADC). */
  readonly value: number
}

export interface PwmChangeEvent {
  readonly type: 'pwm:change'
  readonly timeNs: bigint
  readonly deviceId: string
  readonly pinId: string
  /** Normalized PWM duty cycle in [0, 1]. */
  readonly duty: number
  /** PWM carrier frequency in Hz (0 when timer is stopped). */
  readonly frequencyHz: number
}

export type SimEvent = PinChangeEvent | UartTxEvent | UartRxEvent | AdcReadEvent | PwmChangeEvent

export type SimEventType = SimEvent['type']

export type SimEventByType<T extends SimEventType> = Extract<SimEvent, { readonly type: T }>

export type SimEventListener<T extends SimEventType> = (event: SimEventByType<T>) => void

export type AnySimEventListener = (event: SimEvent) => void

export interface SimEventBusOptions {
  /** Whether emitted events are appended to the internal event log (default: true). */
  recordLog?: boolean
}

/**
 * Deterministic, synchronous, typed simulation event bus.
 * Listeners run in registration order; emitted events can be recorded into an ordered log.
 */
export class SimEventBus {
  readonly #listeners = new Map<SimEventType, Set<AnySimEventListener>>()
  readonly #anyListeners = new Set<AnySimEventListener>()
  readonly #log: SimEvent[] = []
  readonly #recordLog: boolean

  constructor(options: SimEventBusOptions = {}) {
    this.#recordLog = options.recordLog ?? true
  }

  on<T extends SimEventType>(type: T, listener: SimEventListener<T>): () => void {
    let bucket = this.#listeners.get(type)
    if (!bucket) {
      bucket = new Set()
      this.#listeners.set(type, bucket)
    }
    const wrapped = listener as AnySimEventListener
    bucket.add(wrapped)
    return () => {
      bucket.delete(wrapped)
    }
  }

  onAny(listener: AnySimEventListener): () => void {
    this.#anyListeners.add(listener)
    return () => {
      this.#anyListeners.delete(listener)
    }
  }

  emit(event: SimEvent): void {
    if (this.#recordLog) {
      this.#log.push(event)
    }
    const bucket = this.#listeners.get(event.type)
    if (bucket) {
      for (const listener of [...bucket]) {
        listener(event)
      }
    }
    for (const listener of [...this.#anyListeners]) {
      listener(event)
    }
  }

  getLog(): readonly SimEvent[] {
    return this.#log
  }

  clearLog(): void {
    this.#log.length = 0
  }
}
