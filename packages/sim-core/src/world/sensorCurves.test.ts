import { describe, expect, it } from 'vitest'
import { SensorCurveRunner, curveHours, evaluateCurve } from './sensorCurves'

const S = 1_000_000_000n
const room = {
  temperatureC: 22,
  humidityPct: 50,
  lightLux: 300,
  lightNormalized: 0.3,
  soilMoisture: 0.4,
  soilMoisturePct: 40,
  gasPpm: 400,
  zoneId: 'global',
}

describe('sensor curves (8.4)', () => {
  it('speeds curve time up: one curve day in 10 simulated minutes', () => {
    expect(curveHours(600, 600)).toBe(24)
    expect(curveHours(3600, 86400)).toBe(1)
  })

  it('day/night peaks at the peak hour and bottoms 12 h later', () => {
    const c = { kind: 'dayNight' as const, min: 18, max: 30, peakHour: 14 }
    expect(evaluateCurve(c, 14)).toBeCloseTo(30)
    expect(evaluateCurve(c, 2)).toBeCloseTo(18)
    expect(evaluateCurve(c, 38)).toBeCloseTo(30)
  })

  it('steps hold their value and can loop daily', () => {
    const c = {
      kind: 'steps' as const,
      steps: [
        { atHour: 0, value: 1 },
        { atHour: 6, value: 2 },
      ],
      loop: true,
    }
    expect(evaluateCurve(c, 5)).toBe(1)
    expect(evaluateCurve(c, 7)).toBe(2)
    expect(evaluateCurve(c, 25)).toBe(1)
  })

  it('noise is seeded: same run, same values', () => {
    const c = { kind: 'noise' as const, base: 50, amount: 5 }
    const a = evaluateCurve(c, 1.5, 7, 'k')
    expect(a).toBe(evaluateCurve(c, 1.5, 7, 'k'))
    expect(Math.abs(a - 50)).toBeLessThanOrEqual(5)
  })

  it('drying soil falls, refills while the pump runs, and falls again', () => {
    const r = new SensorCurveRunner([
      {
        partInstanceId: 'soil',
        field: 'soilMoisturePct',
        curve: { kind: 'dryingSoil', start: 80, ratePerHour: 5, min: 10 },
        dayLengthSec: 600,
      },
    ])
    // 10 sim minutes = 24 curve hours: 80 - 120 -> clamped at 10.
    expect(r.valueAt('soil', 'soilMoisturePct', 25n * S)).toBeCloseTo(80 - 5)
    expect(r.valueAt('soil', 'soilMoisturePct', 600n * S)).toBe(10)
    r.setWatering(true, 600n * S)
    expect(r.valueAt('soil', 'soilMoisturePct', 610n * S)).toBe(80)
    r.setWatering(false, 620n * S)
    expect(r.valueAt('soil', 'soilMoisturePct', 625n * S)).toBeCloseTo(75)
    const s = r.apply('soil', room, 625n * S)
    expect(s.soilMoisture).toBeCloseTo(0.75)
    expect(s.temperatureC).toBe(22)
    expect(r.apply('other', room, 625n * S)).toBe(room)
  })

  it('a slider value wins over the curve until it is released', () => {
    const r = new SensorCurveRunner([
      {
        partInstanceId: 'dht',
        field: 'temperatureC',
        curve: { kind: 'dayNight', min: 10, max: 20 },
        dayLengthSec: 86400,
      },
    ])
    r.setManual('dht', 'temperatureC', 35)
    expect(r.apply('dht', room, 0n).temperatureC).toBe(35)
    r.setManual('dht', 'humidityPct', 140)
    expect(r.apply('dht', room, 0n).humidityPct).toBe(100)
    r.setManual('dht', 'temperatureC', null)
    expect(r.apply('dht', room, 14n * 3600n * S).temperatureC).toBeCloseTo(20)
  })
})
