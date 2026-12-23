import { describe, expect, it } from 'vitest'
import { partCatalog } from '../index'
import {
  DEFAULT_ENVIRONMENT_SAMPLE,
  EMPTY_WORLD_CONTEXT,
  NO_WATER,
  type PartBehaviourInputs,
  type WaterSample,
} from '../sdk'
import {
  WATER_SENSOR_BEHAVIOURS,
  salinityVoltage,
  saltToEcMsCm,
  soilSensePosition,
  turbidityVoltage,
  waterLevelVoltage,
} from './index'

const POWER = {
  VCC: { level: 'high', digital: true, voltage: 5 },
  GND: { level: 'low', digital: false, voltage: 0 },
} as const

function make(partId: string, properties: Record<string, unknown> = {}) {
  const manifest = partCatalog.get(partId)!
  const inst = WATER_SENSOR_BEHAVIOURS.find((m) => m.partIds.includes(partId))!.create({
    partInstanceId: 'p',
    partId,
    manifest,
    properties: { ...manifest.properties, ...properties },
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    forward: [0, 0, 1],
    rng: { next: () => 0.5, nextInt: () => 0 },
  })
  const step = (water: Partial<WaterSample> = {}, extra: Partial<PartBehaviourInputs> = {}) => {
    const out = inst.step({
      timeNs: 0n,
      dtNs: 1_000_000n,
      pins: POWER,
      environment: DEFAULT_ENVIRONMENT_SAMPLE,
      world: { ...EMPTY_WORLD_CONTEXT, sampleWater: () => ({ ...NO_WATER, ...water }) },
      rng: { next: () => 0.5, nextInt: () => 0 },
      ...extra,
    })
    const readings = (out.visual as { readings: Record<string, unknown> }).readings
    return { ...out, readings }
  }
  return { inst, step }
}

describe('water level strip', () => {
  it('reads 0 dry and rises to about 2.1 V, without a jump past its length', () => {
    const { step } = make('water_level_sensor')
    expect(step().analogVoltages!.SIG).toBe(0)
    const v = [0.005, 0.02, 0.04, 0.2].map((depthM) => step({ depthM }).analogVoltages!.SIG!)
    expect(v[0]).toBeLessThan(v[1]!)
    expect(v[1]).toBeLessThan(v[2]!)
    expect(v[2]).toBeCloseTo(2.1, 2)
    expect(v[3]).toBe(v[2])
    expect(waterLevelVoltage(1, 3.3)).toBeCloseTo(1.386, 3)
    expect(step({ depthM: 0.02 }, { pins: {} }).analogVoltages!.SIG).toBe(0)
  })
})

describe('float switch', () => {
  it('closes when the water reaches it, or opens when set the other way', () => {
    const no = make('float_switch').step
    expect(no().bridges).toBeUndefined()
    expect(no({ depthM: 0.01 }).bridges).toEqual([{ pinA: '1', pinB: '2' }])
    expect(no().bridges).toBeUndefined()
    const nc = make('float_switch', { contact: 'normally_closed' }).step
    expect(nc().bridges).toHaveLength(1)
    expect(nc({ depthM: 0.01 }).bridges).toBeUndefined()
  })
})

describe('rain sensor', () => {
  const S = { dtNs: 1_000_000_000n }
  it('gets wet in seconds, pulls DO LOW, and dries slowly', () => {
    const { step } = make('rain_sensor')
    const dry = step({}, S)
    expect(dry.analogVoltages!.AO).toBe(5)
    expect(dry.pinDrives!.DO!.mode).toBe('output_high')
    for (let i = 0; i < 8; i++) step({ rain: 1 }, S)
    const wet = step({ rain: 1 }, S)
    expect(wet.analogVoltages!.AO).toBeLessThan(1.2)
    expect(wet.pinDrives!.DO!.mode).toBe('output_low')
    const later = step({}, S)
    expect(later.pinDrives!.DO!.mode).toBe('output_low')
    for (let i = 0; i < 60; i++) step({}, S)
    expect(step({}, S).pinDrives!.DO!.mode).toBe('output_high')
  })
  it('light rain is less wet than heavy, and a puddle soaks it', () => {
    const settle = (w: Partial<WaterSample>) => {
      const { step } = make('rain_sensor')
      for (let i = 0; i < 30; i++) step(w, S)
      return step(w, S).analogVoltages!.AO!
    }
    expect(settle({ rain: 0.4 })).toBeGreaterThan(settle({ rain: 1 }))
    expect(settle({ depthM: 0.003 })).toBeCloseTo(1, 1)
  })
})

describe('flow sensor', () => {
  const pulses = (flowLpm: number, seconds: number, pins: PartBehaviourInputs['pins'] = POWER) => {
    const { step } = make('water_flow_sensor')
    let count = 0
    let last = 'output_low'
    for (let i = 0; i < seconds * 1000; i++) {
      const mode = step({ flowLpm }, { pins }).pinDrives?.SIG?.mode ?? 'output_low'
      if (mode === 'output_high' && last === 'output_low') count++
      last = mode
    }
    return count
  }
  it('gives 450 pulses per litre, and nothing when it is too slow or unpowered', () => {
    expect(pulses(6, 10)).toBe(450)
    expect(pulses(1.5, 4)).toBe(45)
    expect(pulses(0.5, 4)).toBe(0)
    expect(pulses(6, 2, {})).toBe(0)
    expect(make('water_flow_sensor').step({ flowLpm: 0.5 }).readings.tooSlow).toBe(true)
  })
})

describe('turbidity sensor', () => {
  it('the formula of its sketches gives the NTU back', () => {
    for (const ntu of [0, 100, 1000, 3000]) {
      const v = turbidityVoltage(ntu)
      expect(-1120.4 * v * v + 5742.3 * v - 4352.9).toBeCloseTo(ntu, 3)
    }
    expect(turbidityVoltage(0)).toBeCloseTo(4.2, 1)
  })
  it('falls as the water gets cloudier, with DO LOW past the threshold', () => {
    const { step } = make('turbidity_sensor')
    const clear = step({ depthM: 0.05 })
    const cloudy = step({ depthM: 0.05, ntu: 1500 })
    expect(cloudy.analogVoltages!.AO).toBeLessThan(clear.analogVoltages!.AO!)
    expect(clear.pinDrives!.DO!.mode).toBe('output_high')
    expect(cloudy.pinDrives!.DO!.mode).toBe('output_low')
    // Out of the water it sees nothing cloudy.
    expect(step({ ntu: 1500 }).analogVoltages!.AO).toBe(clear.analogVoltages!.AO)
  })
})

describe('salinity sensor', () => {
  it('sea water is about 53 mS/cm and the DFRobot_EC10 formula gives it back', () => {
    const ec = saltToEcMsCm(35)
    expect(ec).toBeCloseTo(53, 6)
    for (const t of [15, 25, 35]) {
      const mv = salinityVoltage(ec, t) * 1000
      const back = ((1000 * mv) / (7500 / 0.66) / 20) * 10
      expect(back / (1 + 0.0185 * (t - 25))).toBeCloseTo(ec, 6)
    }
  })
  it('rises with the salt, and reads 0 out of the water', () => {
    const { step } = make('salinity_sensor')
    expect(step({ saltPpt: 35 }).analogVoltages!.AO).toBe(0)
    const a = step({ depthM: 0.05, saltPpt: 5 }).analogVoltages!.AO!
    const b = step({ depthM: 0.05, saltPpt: 35 }).analogVoltages!.AO!
    expect(a).toBeGreaterThan(0.1)
    expect(b).toBeGreaterThan(a)
    expect(b).toBeLessThan(3.2)
  })
})

describe('soil sensor in a pot', () => {
  const at = (id: string, partId: string, x: number) => ({
    id,
    partId,
    transform: { position: [x, 0, 0] as const },
  })
  it('a module feels the soil at its probe', () => {
    const module = at('m', 'soil_module', 0)
    const probe = at('s', 'soil_probe', 1)
    const wires = [
      {
        from: { partInstanceId: 's', pinId: 'probe_pos' },
        to: { partInstanceId: 'm', pinId: 'probe_pos' },
      },
    ]
    expect(soilSensePosition(module, [module, probe], wires)).toEqual([1, 0, 0])
    expect(soilSensePosition(module, [module, probe], [])).toEqual([0, 0, 0])
    expect(soilSensePosition(probe, [module, probe], wires)).toEqual([1, 0, 0])
  })
})
