import { readFileSync } from 'node:fs'
import { SimScheduler, type SimEvent } from '@cirku/sim-core'
import { describe, expect, it } from 'vitest'
import { createAvrSimDevice } from '../avr/avrSimDevice'
import { Rp2040Emulator } from './Rp2040Emulator'
import { Uf2Error } from './uf2'

/*
 * Pico Blink (step 5.1): arduino-pico 3.9.5 firmware (fixtures/rp2040/rom-blink) on rp2040js and
 * Cirku's boot ROM, driven through the same `McuEmulator` surface and SimScheduler as the AVR.
 */

const BLINK_UF2 = readFileSync(new URL('../fixtures/rp2040/rom-blink.uf2', import.meta.url))

function runBlink(ms: number) {
  const emulator = new Rp2040Emulator({ deviceId: 'pico-1' })
  emulator.loadUf2(BLINK_UF2)
  const scheduler = new SimScheduler({ seed: 1 })
  scheduler.registerDevice(createAvrSimDevice(emulator))
  const events: SimEvent[] = []
  scheduler.bus.onAny((e) => events.push(e))
  for (let i = 0; i < ms; i++) scheduler.stepSliceSync()
  const text = events
    .filter((e) => e.type === 'uart:tx')
    .map((e) => String.fromCharCode((e as { byte: number }).byte))
    .join('')
  const led = events.filter(
    (e): e is Extract<SimEvent, { type: 'pin:change' }> =>
      e.type === 'pin:change' && e.pinId === 'GP25',
  )
  return { emulator, text, led }
}

describe('Rp2040Emulator (Pico Blink)', () => {
  it('boots a .uf2, prints over Serial1 and toggles GP25 every 20 ms', () => {
    const { emulator, text, led } = runBlink(200)
    expect(text).toContain('rom-blink boot\r\n')
    expect(text).toContain('tick 0\r\n')
    expect(text).toContain('tick 5\r\n')
    const levels = led.filter((e) => e.mode.startsWith('output')).map((e) => e.level)
    expect(levels.length).toBeGreaterThanOrEqual(8)
    // Toggles alternate and are ~20 ms apart in simulated time.
    const highs = led.filter((e) => e.level === true).map((e) => Number(e.timeNs) / 1e6)
    for (let i = 1; i < highs.length; i++) expect(highs[i]! - highs[i - 1]!).toBeCloseTo(40, 0)
    expect(emulator.timeNs).toBe(200_000_000n)
    expect(emulator.getPinState('LED_BUILTIN')).toMatch(/^output_/)
  })

  it('is deterministic', () => {
    const a = runBlink(120)
    const b = runBlink(120)
    expect(a.text).toBe(b.text)
    expect(a.led.map((e) => `${e.timeNs}:${e.mode}`)).toEqual(
      b.led.map((e) => `${e.timeNs}:${e.mode}`),
    )
  })

  it('reset restarts the firmware', () => {
    const { emulator } = runBlink(50)
    emulator.reset()
    expect(emulator.timeNs).toBe(0n)
    const events = emulator.runSlice(30_000_000n)
    const text = events
      .filter((e) => e.type === 'uart:tx')
      .map((e) => String.fromCharCode((e as { byte: number }).byte))
      .join('')
    expect(text).toContain('rom-blink boot')
  })

  it('maps ADC pins, aliases and the I2C bus like a Pico', () => {
    const emulator = new Rp2040Emulator()
    expect(emulator.getAdcChannelForPin('GP26')).toBe(0)
    expect(emulator.getAdcChannelForPin('GP29')).toBe(3)
    expect(emulator.getAdcChannelForPin('GP2')).toBeNull()
    expect(emulator.resolvePinAlias('LED_BUILTIN')).toBe('GP25')
    expect(emulator.resolvePinAlias('GPIO4')).toBe('GP4')
    expect(emulator.i2cBusPins).toContain('GP4')
    expect(emulator.logicVoltage).toBe(3.3)
  })

  it('rejects files that are not RP2040 UF2', () => {
    const emulator = new Rp2040Emulator()
    expect(() => emulator.loadUf2(new Uint8Array(512))).toThrow(Uf2Error)
  })
})
