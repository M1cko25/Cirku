import type { Remote } from 'comlink'
import type { SimDevice, SimSliceContext } from '@cirku/sim-core'
import type { McuEmulator } from '../mcu'
import type { AvrWorkerApi } from '../worker/avrWorkerApi'

export interface AvrSimDeviceOptions {
  /** Override scheduler device id (defaults to `emulator.deviceId`). */
  id?: string
  /** Optional scheduler execution priority (default: 0). */
  priority?: number
}

/**
 * Synchronous SimDevice adapter wrapping a direct emulator (AVR or RP2040, any `McuEmulator`).
 * Works with both `SimScheduler.stepSliceSync()` and `SimScheduler.stepSlice()`.
 */
export function createAvrSimDevice(
  emulator: McuEmulator,
  options: AvrSimDeviceOptions = {},
): SimDevice {
  return {
    id: options.id ?? emulator.deviceId,
    priority: options.priority,
    stepSlice(ctx: SimSliceContext) {
      const events = emulator.runSlice(ctx.durationNs)
      for (const event of events) {
        ctx.bus.emit(event)
      }
    },
    reset() {
      emulator.reset()
    },
  }
}

export interface AvrWorkerSimDeviceOptions {
  id: string
  priority?: number
}

/**
 * Async SimDevice adapter wrapping a Comlink Remote<AvrWorkerApi>.
 * Runs with `SimScheduler.stepSlice()` / `SimScheduler.runFor()`.
 */
export function createAvrWorkerSimDevice(
  workerApi: Remote<AvrWorkerApi>,
  options: AvrWorkerSimDeviceOptions,
): SimDevice {
  return {
    id: options.id,
    priority: options.priority,
    async stepSlice(ctx: SimSliceContext) {
      const events = await workerApi.runSlice(ctx.durationNs)
      for (const event of events) {
        ctx.bus.emit(event)
      }
    },
    async reset() {
      await workerApi.reset()
    },
  }
}
