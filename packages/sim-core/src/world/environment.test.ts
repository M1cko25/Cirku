import { describe, expect, it } from 'vitest'
import {
  createBoxZone,
  createSphereZone,
  DEFAULT_GLOBAL_ENVIRONMENT,
  EnvironmentModel,
  luxToNormalized,
  normalizedToLux,
} from './environment'

describe('EnvironmentModel (step 3.4)', () => {
  it('returns default ambient values when no zones match and converts lux <-> normalized light', () => {
    const env = new EnvironmentModel()
    const sample = env.sample([0, 0.5, 0], 0n)

    expect(sample.temperatureC).toBe(DEFAULT_GLOBAL_ENVIRONMENT.temperatureC)
    expect(sample.humidityPct).toBe(DEFAULT_GLOBAL_ENVIRONMENT.humidityPct)
    expect(sample.lightLux).toBe(DEFAULT_GLOBAL_ENVIRONMENT.lightLux)
    expect(sample.lightNormalized).toBeCloseTo(0.4, 5)
    expect(sample.soilMoisture).toBeCloseTo(0.4, 5)
    expect(sample.soilMoisturePct).toBeCloseTo(40, 5)
    expect(sample.zoneId).toBe('global')

    expect(luxToNormalized(0)).toBe(0)
    expect(luxToNormalized(1000)).toBe(1)
    expect(luxToNormalized(2500)).toBe(1)
    expect(normalizedToLux(0.5)).toBe(500)
  })

  it('samples spatial box and sphere zones accurately by 3D world position', () => {
    const env = new EnvironmentModel({
      global: { temperatureC: 20, humidityPct: 45, lightLux: 300, soilMoisture: 0.2 },
      zones: [
        createBoxZone({
          id: 'greenhouse',
          name: 'Greenhouse',
          center: [2, 1, 0],
          size: [2, 2, 2],
          fields: { temperatureC: 31, humidityPct: 82, lightLux: 850 },
        }),
        createSphereZone({
          id: 'lamp',
          name: 'Desk Lamp',
          center: [-1, 0.4, 0],
          radiusM: 0.5,
          fields: { lightLux: 950, temperatureC: 26 },
        }),
      ],
    })

    // Outside all zones -> global
    const outside = env.sample([0, 0.5, 0], 0n)
    expect(outside.zoneId).toBe('global')
    expect(outside.temperatureC).toBe(20)

    // Inside greenhouse box -> inherits global soilMoisture, overrides temp/humidity/light
    const insideGh = env.sample([2.5, 0.5, 0.2], 0n)
    expect(insideGh.zoneId).toBe('greenhouse')
    expect(insideGh.temperatureC).toBe(31)
    expect(insideGh.humidityPct).toBe(82)
    expect(insideGh.lightLux).toBe(850)
    expect(insideGh.lightNormalized).toBeCloseTo(0.85, 5)
    expect(insideGh.soilMoisture).toBeCloseTo(0.2, 5)

    // Inside desk lamp sphere
    const underLamp = env.sample([-1.2, 0.4, 0], 0n)
    expect(underLamp.zoneId).toBe('lamp')
    expect(underLamp.lightLux).toBe(950)
    expect(underLamp.temperatureC).toBe(26)
    expect(underLamp.humidityPct).toBe(45)
  })

  it('resolves overlapping and nested zones deterministically by priority, then smaller volume, then id', () => {
    const env = new EnvironmentModel({
      global: { temperatureC: 18, humidityPct: 40, lightLux: 200, soilMoisture: 0.1 },
    })

    // Large room zone (volume 48 m³)
    env.addZone(
      createBoxZone({
        id: 'room',
        center: [0, 1.5, 0],
        size: [4, 3, 4],
        fields: { temperatureC: 23, humidityPct: 52, lightLux: 450 },
      }),
    )

    // Smaller nested plant pot inside the room (volume 0.027 m³, same default priority 0)
    env.addZone(
      createBoxZone({
        id: 'plant-pot',
        center: [0.5, 0.15, 0.5],
        size: [0.3, 0.3, 0.3],
        fields: { soilMoisture: 0.85 },
      }),
    )

    // High-priority heater overlapping the plant pot even though heater is larger than the pot
    env.addZone(
      createSphereZone({
        id: 'heater',
        center: [0.5, 0.3, 0.5],
        radiusM: 0.6,
        priority: 10,
        fields: { temperatureC: 35 },
      }),
    )

    const atPot = env.sample([0.5, 0.15, 0.5], 0n)
    // Heater (priority 10) wins temperature & activeZoneId, plant-pot wins soilMoisture, room wins humidity & light
    expect(atPot.temperatureC).toBe(35)
    expect(atPot.soilMoisture).toBeCloseTo(0.85, 5)
    expect(atPot.soilMoisturePct).toBeCloseTo(85, 5)
    expect(atPot.humidityPct).toBe(52)
    expect(atPot.lightLux).toBe(450)
    expect(atPot.zoneId).toBe('heater')

    // Disable heater -> plant-pot becomes active zone and room temperature returns
    expect(env.updateZone('heater', { enabled: false })).toBe(true)
    const afterMute = env.sample([0.5, 0.15, 0.5], 0n)
    expect(afterMute.temperatureC).toBe(23)
    expect(afterMute.soilMoisture).toBeCloseTo(0.85, 5)
    expect(afterMute.zoneId).toBe('plant-pot')
  })

  it('supports smooth boundary feathering with blendRadiusM', () => {
    const env = new EnvironmentModel({
      global: { temperatureC: 20 },
      zones: [
        createSphereZone({
          id: 'warm-spot',
          center: [0, 0, 0],
          radiusM: 1.0,
          blendRadiusM: 1.0,
          fields: { temperatureC: 30 },
        }),
      ],
    })

    // Inside core (r = 0.5 <= 1.0) -> exact 30°C
    expect(env.sample([0.5, 0, 0]).temperatureC).toBeCloseTo(30, 5)
    // Halfway through blend shell (r = 1.5, dist = 0.5, smoothstep(0.5) = 0.5) -> 25°C
    expect(env.sample([1.5, 0, 0]).temperatureC).toBeCloseTo(25, 5)
    // Outside blend shell (r = 2.1) -> 20°C
    expect(env.sample([2.1, 0, 0]).temperatureC).toBeCloseTo(20, 5)
  })

  it('produces identical deterministic samples across runs and orderings with seeded noise and ambient providers', () => {
    const provider = (timeNs: bigint) => ({
      temperatureC: 20 + Number(timeNs / 1_000_000_000n) * 0.5,
    })

    const envA = new EnvironmentModel({
      seed: 1337,
      ambientProvider: provider,
      noise: { temperatureC: 0.25, humidityPct: 1.0 },
    })
    const envB = new EnvironmentModel({
      seed: 1337,
      ambientProvider: provider,
      noise: { temperatureC: 0.25, humidityPct: 1.0 },
    })

    // Sample in opposite spatial orders -> stateless seed derivation guarantees identical results
    const a1 = envA.sample([0.1, 0.2, 0.3], 5_000_000_000n)
    const a2 = envA.sample([1.5, 0.2, -0.4], 5_000_000_000n)

    const b2 = envB.sample([1.5, 0.2, -0.4], 5_000_000_000n)
    const b1 = envB.sample([0.1, 0.2, 0.3], 5_000_000_000n)

    expect(a1).toEqual(b1)
    expect(a2).toEqual(b2)
    expect(a1.temperatureC).toBeGreaterThanOrEqual(22.25)
    expect(a1.temperatureC).toBeLessThanOrEqual(22.75)
  })
})
