import { describe, expect, it } from 'vitest'
import { partCatalog } from '../index'
import {
  computeForwardVector,
  DEFAULT_ENVIRONMENT_SAMPLE,
  EMPTY_WORLD_CONTEXT,
  type PartBehaviourInputs,
  type PartBehaviourModule,
} from '../sdk'
import { flameSensorBehaviour, flameSensorView, mq2Behaviour } from './index'

const POWER = {
  VCC: { level: 'high', digital: true, voltage: 5 },
  GND: { level: 'low', digital: false, voltage: 0 },
} as const

function make(
  module: PartBehaviourModule,
  partId: string,
  properties: Record<string, unknown> = {},
) {
  const manifest = partCatalog.get(partId)!
  const rng = { next: () => 0.5, nextInt: () => 0 }
  const inst = module.create({
    partInstanceId: 'p',
    partId,
    manifest,
    properties: { ...manifest.properties, ...properties },
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    forward: computeForwardVector([0, 0, 0, 1]),
    rng,
  })
  return (extra: Partial<PartBehaviourInputs> = {}) =>
    inst.step({
      timeNs: 0n,
      dtNs: 1_000_000n,
      pins: POWER,
      environment: DEFAULT_ENVIRONMENT_SAMPLE,
      world: EMPTY_WORLD_CONTEXT,
      rng,
      ...extra,
    })
}

describe('KY-026 flame sensor', () => {
  const flame = (kwPerM2: number) => ({
    world: { ...EMPTY_WORLD_CONTEXT, senseFlame: () => kwPerM2 },
  })

  it('AO falls as the flame gets stronger and DO goes HIGH above the threshold', () => {
    const step = make(flameSensorBehaviour, 'flame_sensor')
    const volts = [0, 0.05, 0.3, 3].map((e) => step(flame(e)).analogVoltages!.AO!)
    for (let i = 1; i < volts.length; i++) expect(volts[i]).toBeLessThan(volts[i - 1]!)
    expect(volts[0]).toBeCloseTo(4.9, 1)
    expect(step().pinDrives!.DO!.mode).toBe('output_low')
    expect(step(flame(1)).pinDrives!.DO!.mode).toBe('output_high')
  })

  it('the screw sets the threshold', () => {
    const drive = (threshold: number) =>
      make(flameSensorBehaviour, 'flame_sensor', { threshold })(flame(0.1)).pinDrives!.DO!.mode
    expect(drive(0.1)).toBe('output_high')
    expect(drive(0.8)).toBe('output_low')
  })

  it('looks along its own +X, and does nothing without power', () => {
    const quarter = Math.SQRT1_2
    const { direction } = flameSensorView([0, 0, 0], [0, quarter, 0, quarter])
    expect(direction[2]).toBeCloseTo(-1)
    const off = make(flameSensorBehaviour, 'flame_sensor')({ pins: {}, ...flame(1) })
    expect(off.analogVoltages!.AO).toBe(0)
    expect(off.pinDrives).toBeUndefined()
  })
})

describe('MQ-2', () => {
  const air = (gasPpm: number) => ({ environment: { ...DEFAULT_ENVIRONMENT_SAMPLE, gasPpm } })

  it('is low in clean air, rises with smoke, and DO goes LOW above the threshold', () => {
    const step = make(mq2Behaviour, 'mq2')
    const volts = [400, 700, 1400, 10_400].map((ppm) => step(air(ppm)).analogVoltages!.AO!)
    for (let i = 1; i < volts.length; i++) expect(volts[i]).toBeGreaterThan(volts[i - 1]!)
    expect(volts[0]).toBeLessThan(0.5)
    expect(volts.at(-1)).toBeLessThan(5)
    expect(step(air(600)).pinDrives!.DO!.mode).toBe('output_high')
    expect(step(air(5000)).pinDrives!.DO!.mode).toBe('output_low')
  })
})
