import { VirtualClock } from './clock'
import { SimEventBus, type SimEventBusOptions } from './events'
import { createRng, deriveSeed, type Rng } from './rng'

/** Default simulation slice duration: 1 ms in nanoseconds. */
export const DEFAULT_SLICE_NS = 1_000_000n

export interface SimSliceContext {
  /** Slice start timestamp in virtual nanoseconds. */
  readonly startNs: bigint
  /** Slice end timestamp in virtual nanoseconds (`startNs + durationNs`). */
  readonly endNs: bigint
  /** Slice duration in nanoseconds. */
  readonly durationNs: bigint
  /** Shared typed event bus. */
  readonly bus: SimEventBus
  /** Deterministic RNG dedicated to this device. */
  readonly rng: Rng
}

export interface SimDevice {
  /** Unique identifier for deterministic ordering and RNG seeding. */
  readonly id: string
  /** Lower priority executes earlier in each slice (default: 0). Ties break by ASCII id order. */
  readonly priority?: number
  /** Advance this device across `[ctx.startNs, ctx.endNs)`. */
  stepSlice(ctx: SimSliceContext): void | Promise<void>
  /** Optional reset called when the scheduler resets to t = 0. */
  reset?(): void | Promise<void>
}

export interface SliceSyncContext {
  readonly startNs: bigint
  readonly endNs: bigint
  readonly durationNs: bigint
  readonly bus: SimEventBus
}

export interface SliceSyncHook {
  readonly id: string
  readonly priority?: number
  onAfterSlice(ctx: SliceSyncContext): void | Promise<void>
}

interface ScheduledAction {
  readonly atNs: bigint
  readonly order: number
  readonly run: (timeNs: bigint, bus: SimEventBus) => void
}

export interface SimSchedulerOptions {
  /** Base PRNG seed for deterministic runs (default: 1). */
  seed?: number
  /** Default time-slice length in nanoseconds (default: 1_000_000n = 1 ms). */
  sliceNs?: bigint
  /** Optional existing virtual clock instance. */
  clock?: VirtualClock
  /** Optional existing event bus instance. */
  bus?: SimEventBus
  /** Options used when creating the default event bus. */
  busOptions?: SimEventBusOptions
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function compareByPriorityAndId(
  a: { readonly id: string; readonly priority?: number },
  b: { readonly id: string; readonly priority?: number },
): number {
  const pa = a.priority ?? 0
  const pb = b.priority ?? 0
  if (pa !== pb) return pa - pb
  return compareAscii(a.id, b.id)
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'then' in value &&
    typeof (value as { then?: unknown }).then === 'function'
  )
}

/**
 * Deterministic discrete-event time-slice scheduler.
 * Runs registered devices in a fixed `(priority, ASCII id)` order, advances the
 * virtual clock at slice boundaries, and runs post-slice sync hooks.
 */
export class SimScheduler {
  readonly clock: VirtualClock
  readonly bus: SimEventBus
  readonly seed: number
  readonly sliceNs: bigint

  readonly #devices = new Map<string, SimDevice>()
  readonly #deviceRngs = new Map<string, Rng>()
  readonly #afterSliceHooks = new Map<string, SliceSyncHook>()
  readonly #scheduled: ScheduledAction[] = []
  #nextActionOrder = 0
  #orderedDevices: SimDevice[] = []
  #orderedHooks: SliceSyncHook[] = []
  #devicesDirty = false
  #hooksDirty = false

  constructor(options: SimSchedulerOptions = {}) {
    this.seed = (options.seed ?? 1) >>> 0
    this.sliceNs = options.sliceNs ?? DEFAULT_SLICE_NS
    if (this.sliceNs <= 0n) {
      throw new RangeError('sliceNs must be greater than 0')
    }
    this.clock = options.clock ?? new VirtualClock()
    this.bus = options.bus ?? new SimEventBus(options.busOptions)
  }

  get nowNs(): bigint {
    return this.clock.nowNs
  }

  registerDevice(device: SimDevice): void {
    if (this.#devices.has(device.id)) {
      throw new Error(`Simulation device "${device.id}" is already registered`)
    }
    this.#devices.set(device.id, device)
    this.#deviceRngs.set(device.id, createRng(deriveSeed(this.seed, device.id)))
    this.#devicesDirty = true
  }

  unregisterDevice(deviceId: string): boolean {
    const removed = this.#devices.delete(deviceId)
    if (removed) {
      this.#deviceRngs.delete(deviceId)
      this.#devicesDirty = true
    }
    return removed
  }

  getDevices(): readonly SimDevice[] {
    return this.#getOrderedDevices()
  }

  registerAfterSliceHook(hook: SliceSyncHook): () => void {
    if (this.#afterSliceHooks.has(hook.id)) {
      throw new Error(`After-slice hook "${hook.id}" is already registered`)
    }
    this.#afterSliceHooks.set(hook.id, hook)
    this.#hooksDirty = true
    return () => {
      if (this.#afterSliceHooks.delete(hook.id)) {
        this.#hooksDirty = true
      }
    }
  }

  /**
   * Schedule a deterministic external input callback to fire at the slice whose
   * start time reaches `atNs`. Callbacks with the same `atNs` fire in insertion order.
   */
  scheduleAt(atNs: bigint, run: (timeNs: bigint, bus: SimEventBus) => void): void {
    if (atNs < this.clock.nowNs) {
      throw new RangeError('Cannot schedule an action in the past')
    }
    this.#scheduled.push({ atNs, order: this.#nextActionOrder++, run })
    this.#scheduled.sort((a, b) => {
      if (a.atNs !== b.atNs) return a.atNs < b.atNs ? -1 : 1
      return a.order - b.order
    })
  }

  /** Run one time slice synchronously. Throws if any device or hook returns a Promise. */
  stepSliceSync(durationNs: bigint = this.sliceNs): void {
    if (durationNs <= 0n) {
      throw new RangeError('Slice duration must be greater than 0')
    }
    const startNs = this.clock.nowNs
    const endNs = startNs + durationNs

    this.#drainScheduled(startNs)

    for (const device of this.#getOrderedDevices()) {
      const rng = this.#deviceRngs.get(device.id)!
      const result = device.stepSlice({
        startNs,
        endNs,
        durationNs,
        bus: this.bus,
        rng,
      })
      if (isPromiseLike(result)) {
        throw new Error(
          `Device "${device.id}" returned a Promise in stepSliceSync(); use stepSlice() instead`,
        )
      }
    }

    this.clock.advance(durationNs)

    for (const hook of this.#getOrderedHooks()) {
      const result = hook.onAfterSlice({ startNs, endNs, durationNs, bus: this.bus })
      if (isPromiseLike(result)) {
        throw new Error(
          `Hook "${hook.id}" returned a Promise in stepSliceSync(); use stepSlice() instead`,
        )
      }
    }
  }

  /** Run one time slice asynchronously (supports Web Worker / Comlink devices). */
  async stepSlice(durationNs: bigint = this.sliceNs): Promise<void> {
    if (durationNs <= 0n) {
      throw new RangeError('Slice duration must be greater than 0')
    }
    const startNs = this.clock.nowNs
    const endNs = startNs + durationNs

    this.#drainScheduled(startNs)

    for (const device of this.#getOrderedDevices()) {
      const rng = this.#deviceRngs.get(device.id)!
      await device.stepSlice({
        startNs,
        endNs,
        durationNs,
        bus: this.bus,
        rng,
      })
    }

    this.clock.advance(durationNs)

    for (const hook of this.#getOrderedHooks()) {
      await hook.onAfterSlice({ startNs, endNs, durationNs, bus: this.bus })
    }
  }

  /** Synchronously advance by `totalNs` in deterministic slices of `this.sliceNs`. */
  runForSync(totalNs: bigint): void {
    if (totalNs < 0n) {
      throw new RangeError('Duration must be non-negative')
    }
    this.runUntilSync(this.clock.nowNs + totalNs)
  }

  /** Synchronously advance until `clock.nowNs === targetNs`. */
  runUntilSync(targetNs: bigint): void {
    if (targetNs < this.clock.nowNs) {
      throw new RangeError('Cannot run backwards in time')
    }
    while (this.clock.nowNs < targetNs) {
      const remaining = targetNs - this.clock.nowNs
      const step = remaining < this.sliceNs ? remaining : this.sliceNs
      this.stepSliceSync(step)
    }
  }

  /** Asynchronously advance by `totalNs` in deterministic slices of `this.sliceNs`. */
  async runFor(totalNs: bigint): Promise<void> {
    if (totalNs < 0n) {
      throw new RangeError('Duration must be non-negative')
    }
    await this.runUntil(this.clock.nowNs + totalNs)
  }

  /** Asynchronously advance until `clock.nowNs === targetNs`. */
  async runUntil(targetNs: bigint): Promise<void> {
    if (targetNs < this.clock.nowNs) {
      throw new RangeError('Cannot run backwards in time')
    }
    while (this.clock.nowNs < targetNs) {
      const remaining = targetNs - this.clock.nowNs
      const step = remaining < this.sliceNs ? remaining : this.sliceNs
      await this.stepSlice(step)
    }
  }

  /** Reset clock to 0, re-seed all device RNGs, clear pending inputs and event log, and reset devices. */
  async reset(): Promise<void> {
    this.clock.reset()
    this.bus.clearLog()
    this.#scheduled.length = 0
    this.#nextActionOrder = 0
    for (const device of this.#getOrderedDevices()) {
      this.#deviceRngs.set(device.id, createRng(deriveSeed(this.seed, device.id)))
      await device.reset?.()
    }
  }

  /** Synchronous variant of reset(). Throws if any device reset returns a Promise. */
  resetSync(): void {
    this.clock.reset()
    this.bus.clearLog()
    this.#scheduled.length = 0
    this.#nextActionOrder = 0
    for (const device of this.#getOrderedDevices()) {
      this.#deviceRngs.set(device.id, createRng(deriveSeed(this.seed, device.id)))
      const res = device.reset?.()
      if (isPromiseLike(res)) {
        throw new Error(
          `Device "${device.id}" returned a Promise in resetSync(); use reset() instead`,
        )
      }
    }
  }

  #drainScheduled(atOrBeforeNs: bigint): void {
    while (this.#scheduled.length > 0 && this.#scheduled[0]!.atNs <= atOrBeforeNs) {
      const action = this.#scheduled.shift()!
      action.run(action.atNs, this.bus)
    }
  }

  #getOrderedDevices(): SimDevice[] {
    if (this.#devicesDirty) {
      this.#orderedDevices = [...this.#devices.values()].sort(compareByPriorityAndId)
      this.#devicesDirty = false
    }
    return this.#orderedDevices
  }

  #getOrderedHooks(): SliceSyncHook[] {
    if (this.#hooksDirty) {
      this.#orderedHooks = [...this.#afterSliceHooks.values()].sort(compareByPriorityAndId)
      this.#hooksDirty = false
    }
    return this.#orderedHooks
  }
}
