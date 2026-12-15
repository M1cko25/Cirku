import type { PinDriverMode, SimEvent } from '@cirku/sim-core'
import { AvrEmulator, type AvrEmulatorOptions } from '../avr/AvrEmulator'

export type AvrWorkerEventCallback = (events: SimEvent[]) => void

/**
 * RPC surface exposed by the AVR Web Worker via Comlink.
 * All methods operate on a single board instance owned by the worker.
 */
export interface AvrWorkerApi {
  /** Configure or re-initialize the emulator for a specific MCU / board. */
  init(options?: AvrEmulatorOptions): void
  /** Load an Intel HEX firmware image and reset the MCU to t = 0. */
  load(hex: string): void
  /** Reset CPU/RAM/peripherals while keeping the currently loaded firmware. */
  reset(): void
  /** Advance the MCU by `durationNs` virtual nanoseconds and return all emitted events. */
  runSlice(durationNs: bigint): SimEvent[]
  /** Drive an external digital input pin (`D2`, `PB5`, `A0`, etc.). */
  setPin(pinId: string, high: boolean): void
  /** Set an analog input voltage (volts) on an ADC channel. */
  setAdc(channel: number, voltage: number): void
  /** Queue a byte (0..255) for UART RX reception. */
  sendUart(byte: number, port?: number): void
  /** Read all current board pin drive modes. */
  getPinStates(): Record<string, PinDriverMode>
  /** Read elapsed CPU clock cycles. */
  getCycles(): number
  /** Read elapsed virtual time in nanoseconds. */
  getTimeNs(): bigint
  /** Register an optional push callback (`Comlink.proxy(fn)`) invoked with each slice's events. */
  setEventListener(listener: AvrWorkerEventCallback | null): void
}

/**
 * Pure worker API factory (no Web Worker globals), directly testable in Node
 * and over `MessageChannel` as well as exposed inside `avr.worker.ts`.
 */
export function createAvrWorkerTarget(initialOptions: AvrEmulatorOptions = {}): AvrWorkerApi {
  let emulator = new AvrEmulator(initialOptions)
  let eventListener: AvrWorkerEventCallback | null = null

  return {
    init(options?: AvrEmulatorOptions) {
      emulator = new AvrEmulator(options)
    },
    load(hex: string) {
      emulator.loadHex(hex)
    },
    reset() {
      emulator.reset()
    },
    runSlice(durationNs: bigint): SimEvent[] {
      const events = emulator.runSlice(durationNs)
      if (eventListener && events.length > 0) {
        eventListener(events)
      }
      return events
    },
    setPin(pinId: string, high: boolean) {
      emulator.setPin(pinId, high)
    },
    setAdc(channel: number, voltage: number) {
      emulator.setAdc(channel, voltage)
    },
    sendUart(byte: number, port?: number) {
      emulator.sendUart(byte, port)
    },
    getPinStates(): Record<string, PinDriverMode> {
      return emulator.getAllPinStates()
    },
    getCycles(): number {
      return emulator.cycles
    },
    getTimeNs(): bigint {
      return emulator.timeNs
    },
    setEventListener(listener: AvrWorkerEventCallback | null) {
      eventListener = listener
    },
  }
}
