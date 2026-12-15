import { describe, expect, it } from 'vitest'
import { DEFAULT_SLICE_NS, SimEventBus, SimScheduler, type SimDevice, type SimEvent } from './index'

describe('SimEventBus', () => {
  it('delivers typed events in registration order and supports unsubscribe', () => {
    const bus = new SimEventBus()
    const seen: string[] = []

    const unsubPin = bus.on('pin:change', (e) => {
      seen.push(`pin:${e.deviceId}:${e.pinId}:${e.mode}`)
    })
    bus.on('uart:tx', (e) => {
      seen.push(`uart:${e.deviceId}:${e.port}:${String.fromCharCode(e.byte)}`)
    })
    bus.on('adc:read', (e) => {
      seen.push(`adc:${e.deviceId}:ch${e.channel}=${e.value}`)
    })
    bus.on('pwm:change', (e) => {
      seen.push(`pwm:${e.deviceId}:${e.pinId}:${e.duty}`)
    })
    bus.onAny((e) => {
      seen.push(`any:${e.type}`)
    })

    bus.emit({
      type: 'pin:change',
      timeNs: 100n,
      deviceId: 'uno-1',
      pinId: 'D13',
      mode: 'output_high',
      level: true,
      voltage: 5,
    })
    unsubPin()
    bus.emit({
      type: 'pin:change',
      timeNs: 200n,
      deviceId: 'uno-1',
      pinId: 'D13',
      mode: 'output_low',
      level: false,
      voltage: 0,
    })
    bus.emit({
      type: 'uart:tx',
      timeNs: 300n,
      deviceId: 'uno-1',
      port: 0,
      byte: 0x41,
    })
    bus.emit({
      type: 'adc:read',
      timeNs: 400n,
      deviceId: 'uno-1',
      channel: 0,
      voltage: 2.5,
      value: 512,
    })
    bus.emit({
      type: 'pwm:change',
      timeNs: 500n,
      deviceId: 'uno-1',
      pinId: 'D9',
      duty: 0.5,
      frequencyHz: 490,
    })

    expect(seen).toEqual([
      'pin:uno-1:D13:output_high',
      'any:pin:change',
      'any:pin:change',
      'uart:uno-1:0:A',
      'any:uart:tx',
      'adc:uno-1:ch0=512',
      'any:adc:read',
      'pwm:uno-1:D9:0.5',
      'any:pwm:change',
    ])
    expect(bus.getLog()).toHaveLength(5)
    bus.clearLog()
    expect(bus.getLog()).toHaveLength(0)
  })
})

describe('SimScheduler', () => {
  it('runs registered devices in fixed (priority, ASCII id) order regardless of registration order', () => {
    const orderA: string[] = []
    const orderB: string[] = []

    const makeDevices = (sink: string[]): SimDevice[] => [
      { id: 'board-b', priority: 1, stepSlice: () => void sink.push('board-b') },
      { id: 'board-a', priority: 1, stepSlice: () => void sink.push('board-a') },
      { id: 'sensor-z', priority: 0, stepSlice: () => void sink.push('sensor-z') },
      { id: 'sensor-a', priority: 0, stepSlice: () => void sink.push('sensor-a') },
    ]

    const schedA = new SimScheduler({ seed: 10 })
    for (const d of makeDevices(orderA)) schedA.registerDevice(d)
    schedA.stepSliceSync()

    const schedB = new SimScheduler({ seed: 10 })
    for (const d of makeDevices(orderB).reverse()) schedB.registerDevice(d)
    schedB.stepSliceSync()

    expect(orderA).toEqual(['sensor-a', 'sensor-z', 'board-a', 'board-b'])
    expect(orderB).toEqual(orderA)
    expect(schedA.nowNs).toBe(DEFAULT_SLICE_NS)
  })

  it('produces an identical event log for the same seed and same inputs', () => {
    const runScenario = (seed: number, reverseRegistration: boolean): readonly SimEvent[] => {
      const scheduler = new SimScheduler({ seed, sliceNs: 1_000_000n })

      const mcu: SimDevice = {
        id: 'mcu-1',
        priority: 0,
        stepSlice(ctx) {
          // Deterministic pin toggle every 2 ms + noisy ADC sample using device RNG
          const sliceIndex = Number(ctx.startNs / 1_000_000n)
          if (sliceIndex % 2 === 0) {
            const high = (sliceIndex / 2) % 2 === 0
            ctx.bus.emit({
              type: 'pin:change',
              timeNs: ctx.startNs,
              deviceId: this.id,
              pinId: 'D13',
              mode: high ? 'output_high' : 'output_low',
              level: high,
              voltage: high ? 5 : 0,
            })
          }
          const adcVal = ctx.rng.int(500, 524)
          ctx.bus.emit({
            type: 'adc:read',
            timeNs: ctx.endNs,
            deviceId: this.id,
            channel: 0,
            voltage: (adcVal / 1023) * 5,
            value: adcVal,
          })
        },
      }

      const pwmGen: SimDevice = {
        id: 'pwm-1',
        priority: 1,
        stepSlice(ctx) {
          const duty = Math.round(ctx.rng.next() * 100) / 100
          ctx.bus.emit({
            type: 'pwm:change',
            timeNs: ctx.endNs,
            deviceId: this.id,
            pinId: 'D9',
            duty,
            frequencyHz: 490,
          })
        },
      }

      const devices = reverseRegistration ? [pwmGen, mcu] : [mcu, pwmGen]
      for (const device of devices) scheduler.registerDevice(device)

      // Schedule deterministic UART RX inputs at specific timestamps
      scheduler.scheduleAt(2_000_000n, (timeNs, bus) => {
        bus.emit({ type: 'uart:rx', timeNs, deviceId: 'mcu-1', port: 0, byte: 0x68 })
      })
      scheduler.scheduleAt(5_000_000n, (timeNs, bus) => {
        bus.emit({ type: 'uart:rx', timeNs, deviceId: 'mcu-1', port: 0, byte: 0x69 })
      })

      scheduler.runForSync(10_000_000n)
      return [...scheduler.bus.getLog()]
    }

    const log1 = runScenario(42, false)
    const log2 = runScenario(42, true)
    const logOtherSeed = runScenario(99, false)

    expect(log1.length).toBeGreaterThan(20)
    expect(log1).toEqual(log2)
    expect(log1).not.toEqual(logOtherSeed)
  })

  it('supports async worker-like devices, remainder slices, afterSlice hooks, and deterministic reset', async () => {
    const scheduler = new SimScheduler({ seed: 7, sliceNs: 1_000_000n })
    let hookCalls = 0
    let count = 0

    scheduler.registerDevice({
      id: 'async-board',
      async stepSlice(ctx) {
        await Promise.resolve()
        count++
        ctx.bus.emit({
          type: 'uart:tx',
          timeNs: ctx.endNs,
          deviceId: this.id,
          port: 0,
          byte: ctx.rng.int(65, 90),
        })
      },
      reset() {
        count = 0
      },
    })

    scheduler.registerAfterSliceHook({
      id: 'net-sync',
      onAfterSlice() {
        hookCalls++
      },
    })

    await scheduler.runFor(2_500_000n)
    expect(scheduler.nowNs).toBe(2_500_000n)
    expect(count).toBe(3) // 1ms + 1ms + 0.5ms remainder
    expect(hookCalls).toBe(3)
    const firstRun = [...scheduler.bus.getLog()]

    await scheduler.reset()
    expect(scheduler.nowNs).toBe(0n)
    expect(scheduler.bus.getLog()).toHaveLength(0)

    await scheduler.runFor(2_500_000n)
    expect(scheduler.bus.getLog()).toEqual(firstRun)
  })

  it('throws in stepSliceSync if a device returns a Promise', () => {
    const scheduler = new SimScheduler()
    scheduler.registerDevice({
      id: 'async-only',
      async stepSlice() {
        await Promise.resolve()
      },
    })
    expect(() => scheduler.stepSliceSync()).toThrow(/Promise/)
  })
})
