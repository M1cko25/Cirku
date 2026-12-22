/* eslint-disable @typescript-eslint/no-unused-vars -- a stub: every method ignores its arguments */
import type { I2cTransaction } from '@cirku/parts/sdk'
import type { PinDriverMode, SimEvent } from '@cirku/sim-core'
import type { McuEmulator, McuI2cSlaveHandler, McuPinCycleListener, McuSpiSlave } from './mcu'

/**
 * A board that is not there: no pins, no firmware, no time of its own. A part bridge built on it
 * runs the parts that need no microcontroller (a battery or bench supply with a fan, a motor, an
 * LED, an L298N and a relay) so they react to the circuit like they do next to a board.
 */
export class NullMcuEmulator implements McuEmulator {
  /** Part-instance id the bridge uses for the board that is not there (no part has it). */
  static readonly DEVICE_ID = '__no_board__'
  readonly deviceId: string
  readonly logicVoltage = 5
  readonly timeNs = 0n
  readonly pinStateVersion = 0
  readonly i2cBusPins: readonly string[] = []

  constructor(deviceId: string = NullMcuEmulator.DEVICE_ID) {
    this.deviceId = deviceId
  }

  resolvePinAlias(pinId: string): string {
    return pinId
  }
  runSlice(_durationNs: bigint): SimEvent[] {
    return []
  }
  reset(): void {}
  setPin(_pinId: string, _high: boolean): void {}
  schedulePinChange(_pinId: string, _atNs: bigint, _high: boolean): void {}
  addPinCycleListener(_listener: McuPinCycleListener): () => void {
    return () => {}
  }
  registerI2cDevice(_address: number, _handler: McuI2cSlaveHandler): () => void {
    return () => {}
  }
  registerSpiSlave(_slave: McuSpiSlave): () => void {
    return () => {}
  }
  drainI2cTransactions(): I2cTransaction[] {
    return []
  }
  getAdcChannelForPin(_pinId: string): number | null {
    return null
  }
  setAdc(_channel: number, _voltage: number): void {}
  sendUart(_byte: number, _port?: number): void {}
  getPinState(_pinId: string): PinDriverMode {
    return 'input'
  }
  getAllPinStates(): Record<string, PinDriverMode> {
    return {}
  }
}
