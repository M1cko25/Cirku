import { describe, expect, it } from 'vitest'
import { partCatalog } from '../index'
import {
  DEFAULT_ENVIRONMENT_SAMPLE,
  EMPTY_WORLD_CONTEXT,
  type BehaviourRng,
  type PartBehaviourModule,
  type PartBehaviourOutputs,
  type PinElectricalState,
} from '../sdk'
import { createDefaultBehaviourRegistry, l298nBehaviour, rgbLedBehaviour } from './index'

const rng: BehaviourRng = { next: () => 0.5, nextInt: () => 0 }
const hi = (v = 5, pwmDuty?: number): PinElectricalState => ({
  level: 'high',
  digital: true,
  voltage: v,
  ...(pwmDuty === undefined ? {} : { pwmDuty }),
})
const lo = (): PinElectricalState => ({ level: 'low', digital: false, voltage: 0 })
const floating = (): PinElectricalState => ({ level: 'floating', digital: null, voltage: null })
const through = (voltage: number, ohm: number, pwmDuty = 1): PinElectricalState => ({
  level: 'floating',
  digital: null,
  voltage: null,
  resistive: { voltage, resistanceOhm: ohm, pwmDuty },
})

function step(
  module: PartBehaviourModule,
  partId: string,
  pins: Record<string, PinElectricalState>,
  properties: Record<string, unknown> = {},
): PartBehaviourOutputs {
  const instance = module.create({
    partInstanceId: `${partId}-1`,
    partId,
    manifest: partCatalog.get(partId)!,
    properties: { ...(partCatalog.get(partId)?.properties ?? {}), ...properties },
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    forward: [0, 0, 1],
    rng,
  })
  return instance.step({
    timeNs: 1_000_000n,
    dtNs: 1_000_000n,
    pins,
    environment: DEFAULT_ENVIRONMENT_SAMPLE,
    world: EMPTY_WORLD_CONTEXT,
    rng,
  })
}

describe('l298n', () => {
  const base = { VS: hi(9), GND: lo(), V5: floating() }
  const drive = (pins: Record<string, PinElectricalState>, props = {}) =>
    step(l298nBehaviour, 'l298n', { ...base, ...pins }, props)

  it('is registered', () => {
    expect(createDefaultBehaviourRegistry().has('l298n')).toBe(true)
  })

  it('drives OUT1 high (VS minus the 2 V drop) and OUT2 low for IN1 high, IN2 low', () => {
    const out = drive({ ENA: hi(), IN1: hi(), IN2: lo() })
    expect(out.pinDrives!.OUT1).toEqual({ mode: 'output_high', voltage: 7 })
    expect(out.pinDrives!.OUT2).toEqual({ mode: 'output_low' })
    expect(out.visual).toMatchObject({ kind: 'driver', powered: true, channelA: 'forward' })
  })

  it('reverses with IN1 low, IN2 high', () => {
    const out = drive({ ENA: hi(), IN1: lo(), IN2: hi() })
    expect(out.pinDrives!.OUT2).toEqual({ mode: 'output_high', voltage: 7 })
    expect(out.pinDrives!.OUT1).toEqual({ mode: 'output_low' })
    expect(out.visual).toMatchObject({ channelA: 'reverse' })
  })

  it('brakes (both outputs low) when both inputs are equal, coasts (no drive) with enable low', () => {
    const brake = drive({ ENA: hi(), IN1: hi(), IN2: hi(), ENB: lo() })
    expect(brake.pinDrives).toEqual({ OUT1: { mode: 'output_low' }, OUT2: { mode: 'output_low' } })
    expect(brake.visual).toMatchObject({ channelA: 'brake' })
    const coast = drive({ ENA: lo(), IN1: hi(), IN2: lo(), ENB: lo() })
    expect(coast.pinDrives!.OUT1).toBeUndefined()
    expect(coast.pinDrives!.OUT2).toBeUndefined()
    expect(coast.visual).toMatchObject({ channelA: 'coast' })
  })

  it('turns the PWM duty on ENA into the duty of the driven output (speed control)', () => {
    const out = drive({ ENA: hi(5, 0.5), IN1: hi(), IN2: lo() })
    expect(out.pinDrives!.OUT1).toEqual({ mode: 'output_high', voltage: 7, pwmDuty: 0.5 })
    const zero = drive({ ENA: hi(5, 0), IN1: hi(), IN2: lo() })
    expect(zero.pinDrives!.OUT1).toBeUndefined()
  })

  it('treats a wire-less enable as on (module jumper) unless the jumpers are off', () => {
    const on = drive({ ENA: floating(), IN1: hi(), IN2: lo() })
    expect(on.pinDrives!.OUT1).toMatchObject({ mode: 'output_high' })
    const off = drive({ ENA: floating(), IN1: hi(), IN2: lo() }, { en_jumpers: false })
    expect(off.pinDrives!.OUT1).toBeUndefined()
  })

  it('runs channel B on IN3 / IN4 / ENB / OUT3 / OUT4 independently', () => {
    const out = drive({ ENA: lo(), IN1: lo(), IN2: lo(), ENB: hi(), IN3: lo(), IN4: hi() })
    expect(out.pinDrives!.OUT4).toMatchObject({ mode: 'output_high' })
    expect(out.pinDrives!.OUT3).toEqual({ mode: 'output_low' })
    expect(out.visual).toMatchObject({ channelA: 'coast', channelB: 'reverse' })
  })

  it('drives nothing without motor supply or below 5 V', () => {
    for (const vs of [floating(), hi(3)]) {
      const out = drive({ VS: vs, ENA: hi(), IN1: hi(), IN2: lo() })
      expect(out.pinDrives).toEqual({})
      expect(out.visual).toMatchObject({ powered: false })
    }
  })
})

describe('rgb_led_cc / rgb_led_ca', () => {
  const rgb = (partId: string, pins: Record<string, PinElectricalState>) =>
    step(rgbLedBehaviour, partId, pins).visual as { r: number; g: number; b: number }

  it('is registered for both', () => {
    const registry = createDefaultBehaviourRegistry()
    expect(registry.has('rgb_led_cc')).toBe(true)
    expect(registry.has('rgb_led_ca')).toBe(true)
  })

  it('common cathode: each colour follows the current through its resistor', () => {
    const v = rgb('rgb_led_cc', {
      common: lo(),
      red: through(5, 220),
      green: through(5, 220),
      blue: through(0, 220),
    })
    expect(v.r).toBeGreaterThan(0.6) // (5 - 2) / 220 = 13.6 mA of 20
    expect(v.g).toBeGreaterThan(0.05) // (5 - 3) / 220 = 9 mA
    expect(v.g).toBeLessThan(v.r)
    expect(v.b).toBe(0)
  })

  it('mixes with PWM: half duty is half the brightness', () => {
    const full = rgb('rgb_led_cc', { common: lo(), red: through(5, 220), green: lo(), blue: lo() })
    const half = rgb('rgb_led_cc', { common: lo(), red: through(5, 220, 0.5), green: lo(), blue: lo() })
    expect(half.r).toBeCloseTo(full.r / 2, 2)
  })

  it('common anode: lit when the colour pin is pulled LOW', () => {
    const v = rgb('rgb_led_ca', {
      common: hi(5),
      red: through(0, 220),
      green: through(5, 220), // pin HIGH: no current
      blue: through(0, 220),
    })
    expect(v.r).toBeGreaterThan(0.6)
    expect(v.g).toBe(0)
    expect(v.b).toBeGreaterThan(0.05)
  })

  it('stays dark with the common pin unwired', () => {
    const v = rgb('rgb_led_cc', { common: floating(), red: through(5, 220), green: lo(), blue: lo() })
    expect(v).toEqual({ kind: 'rgb', r: 0, g: 0, b: 0 })
  })
})
