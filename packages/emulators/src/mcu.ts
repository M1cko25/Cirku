import type { I2cTransaction } from '@cirku/parts/sdk'
import type { PinDriverMode, SimEvent } from '@cirku/sim-core'

/**
 * What the part bridge and the sim session need from any emulated microcontroller (AVR via
 * avr8js, RP2040 via rp2040js; ADR-044). Pins are the board's pin ids (`D13`, `GP25`, ...).
 */

/** Cycle-accurate callback invoked when a GPIO pin changes drive mode. */
export type McuPinCycleListener = (event: {
  readonly pinId: string
  readonly cycles: number
  readonly timeNs: bigint
  readonly mode: PinDriverMode
  readonly level: boolean | null
}) => void

/** Synchronous I2C slave attached to the MCU's hardware I2C controller. */
export interface McuI2cSlaveHandler {
  /** Called on STOP after a write transaction addressed to this slave. */
  onWrite?(data: Uint8Array, timeNs: bigint): void
  /** Called for each byte read by the master; returns the next byte (`0..255`). */
  onRead?(timeNs: bigint): number
}

export interface McuEmulator {
  readonly deviceId: string
  /** Logic HIGH voltage (5 V AVR, 3.3 V RP2040). */
  readonly logicVoltage: number
  /** Virtual time of the MCU in ns. */
  readonly timeNs: bigint
  /** Bumped whenever any pin's drive mode may have changed. */
  readonly pinStateVersion: number
  /**
   * Board pin ids on the hardware I2C bus, aliases included (Uno: SDA, SCL, A4, A5), used to find
   * I2C parts wired to the board.
   */
  readonly i2cBusPins: readonly string[]
  /** Canonical pin id for an alias (Uno `SDA` → `A4`); unknown ids are returned unchanged. */
  resolvePinAlias(pinId: string): string
  runSlice(durationNs: bigint): SimEvent[]
  reset(): void
  setPin(pinId: string, high: boolean): void
  schedulePinChange(pinId: string, atNs: bigint, high: boolean): void
  addPinCycleListener(listener: McuPinCycleListener): () => void
  registerI2cDevice(address: number, handler: McuI2cSlaveHandler): () => void
  drainI2cTransactions(): I2cTransaction[]
  getAdcChannelForPin(pinId: string): number | null
  setAdc(channel: number, voltage: number): void
  sendUart(byte: number, port?: number): void
  getPinState(pinId: string): PinDriverMode
  getAllPinStates(): Record<string, PinDriverMode>
}
