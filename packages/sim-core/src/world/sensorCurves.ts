import { createRng, deriveSeed } from '../rng'
import { luxToNormalized } from './environment'

/**
 * Sensor value controls (Phase 8, step 8.4, ADR-083): a slider value or a scripted curve per sensor
 * that replaces what the sensor would read from the room. Curves can run faster than the
 * simulation ("1 day lasts 10 min"), so a day of readings reaches the user's API in minutes while
 * the firmware still runs in real time. Pure and seeded.
 */

/** Fields a sensor curve can drive, in the units the UI shows. */
export type SensorField = 'temperatureC' | 'humidityPct' | 'lightLux' | 'soilMoisturePct' | 'gasPpm'

export const SENSOR_FIELDS: readonly SensorField[] = [
  'temperatureC',
  'humidityPct',
  'lightLux',
  'soilMoisturePct',
  'gasPpm',
]

export type SensorCurve =
  /** Smooth day/night swing: `min` at 2 h before sunrise-ish, `max` at `peakHour`. */
  | {
      readonly kind: 'dayNight'
      readonly min: number
      readonly max: number
      readonly peakHour?: number
    }
  /** Falls by `ratePerHour` (curve time) down to `min`; jumps back to `start` when watered. */
  | {
      readonly kind: 'dryingSoil'
      readonly start: number
      readonly ratePerHour: number
      readonly min?: number
    }
  /** `base` ± up to `amount`, a new value every curve minute. */
  | { readonly kind: 'noise'; readonly base: number; readonly amount: number }
  /** Holds each value from its hour on; `loop` repeats every 24 curve hours. */
  | {
      readonly kind: 'steps'
      readonly steps: readonly { readonly atHour: number; readonly value: number }[]
      readonly loop?: boolean
    }

export interface SensorCurveSpec {
  readonly partInstanceId: string
  readonly field: SensorField
  readonly curve: SensorCurve
  /** Simulated seconds one curve day takes (86400 = real speed, 600 = "1 day lasts 10 min"). */
  readonly dayLengthSec: number
}

const HOUR_S = 3600
const DAY_S = 86400

/** Curve hours elapsed after `simSeconds` of simulation. */
export function curveHours(simSeconds: number, dayLengthSec: number): number {
  const scale = DAY_S / Math.max(1, dayLengthSec)
  return (simSeconds * scale) / HOUR_S
}

/** Value of a stateless curve at curve hour `h` (drying soil without watering, from its start). */
export function evaluateCurve(curve: SensorCurve, h: number, seed = 1, key = ''): number {
  switch (curve.kind) {
    case 'dayNight': {
      const peak = curve.peakHour ?? 14
      const phase = ((h - peak) / 24) * 2 * Math.PI
      const t = (Math.cos(phase) + 1) / 2
      return curve.min + (curve.max - curve.min) * t
    }
    case 'dryingSoil':
      return Math.max(curve.min ?? 0, curve.start - curve.ratePerHour * Math.max(0, h))
    case 'noise': {
      const minute = Math.floor(Math.max(0, h) * 60)
      const rng = createRng(deriveSeed(seed, `${key}:${minute}`))
      return curve.base + (rng.next() * 2 - 1) * curve.amount
    }
    case 'steps': {
      if (curve.steps.length === 0) return 0
      const sorted = [...curve.steps].sort((a, b) => a.atHour - b.atHour)
      const at = curve.loop ? ((h % 24) + 24) % 24 : h
      let value = sorted[0]!.value
      for (const s of sorted) if (s.atHour <= at) value = s.value
      return value
    }
  }
}

interface CurveState {
  readonly spec: SensorCurveSpec
  /** Drying soil: curve hour of the last watering. */
  wateredAtHour: number
}

function clampField(field: SensorField, v: number): number {
  if (field === 'humidityPct' || field === 'soilMoisturePct') return Math.min(100, Math.max(0, v))
  if (field === 'lightLux' || field === 'gasPpm') return Math.max(0, v)
  return v
}

/** What a sensor reads from the room, as `EnvironmentSample` has it. */
export interface SensorEnvironmentSample {
  readonly temperatureC: number
  readonly humidityPct: number
  readonly lightLux: number
  readonly lightNormalized: number
  readonly soilMoisture: number
  readonly soilMoisturePct: number
  readonly gasPpm: number
  readonly zoneId: string
}

/**
 * Runs the project's sensor curves and slider values for one session. `apply` replaces the fields a
 * sensor's curve or slider drives; other fields stay as the room has them.
 */
export class SensorCurveRunner {
  readonly #seed: number
  readonly #curves = new Map<string, CurveState>()
  readonly #manual = new Map<string, number>()
  #watering = false

  constructor(specs: readonly SensorCurveSpec[], seed = 1) {
    this.#seed = seed
    for (const spec of specs) {
      this.#curves.set(`${spec.partInstanceId}|${spec.field}`, { spec, wateredAtHour: 0 })
    }
  }

  get isEmpty(): boolean {
    return this.#curves.size === 0 && this.#manual.size === 0
  }

  /** Slider value; `null` gives the sensor back to its curve (or the room). */
  setManual(partInstanceId: string, field: SensorField, value: number | null): void {
    const key = `${partInstanceId}|${field}`
    if (value === null || !Number.isFinite(value)) this.#manual.delete(key)
    else this.#manual.set(key, clampField(field, value))
  }

  /** A pump is running (or a "watered" event): drying soil curves jump back to their start. */
  setWatering(on: boolean, timeNs: bigint): void {
    if (on && !this.#watering) {
      const s = Number(timeNs) / 1e9
      for (const st of this.#curves.values()) {
        if (st.spec.curve.kind === 'dryingSoil') {
          st.wateredAtHour = curveHours(s, st.spec.dayLengthSec)
        }
      }
    }
    this.#watering = on
  }

  /** The value `field` of `partInstanceId` has at `timeNs`, or null when nothing drives it. */
  valueAt(partInstanceId: string, field: SensorField, timeNs: bigint): number | null {
    const key = `${partInstanceId}|${field}`
    const manual = this.#manual.get(key)
    if (manual !== undefined) return manual
    const st = this.#curves.get(key)
    if (!st) return null
    const h = curveHours(Number(timeNs) / 1e9, st.spec.dayLengthSec)
    const curve = st.spec.curve
    if (curve.kind === 'dryingSoil') {
      // While the pump runs the soil stays at its start value.
      const since = this.#watering ? 0 : h - st.wateredAtHour
      return clampField(field, evaluateCurve(curve, since))
    }
    return clampField(field, evaluateCurve(curve, h, this.#seed, key))
  }

  apply<S extends SensorEnvironmentSample>(partInstanceId: string, sample: S, timeNs: bigint): S {
    if (this.isEmpty) return sample
    let out: S | null = null
    for (const field of SENSOR_FIELDS) {
      const v = this.valueAt(partInstanceId, field, timeNs)
      if (v === null) continue
      out ??= { ...sample }
      const o = out as { -readonly [K in keyof S]: S[K] }
      if (field === 'soilMoisturePct') {
        o.soilMoisturePct = v as S['soilMoisturePct']
        o.soilMoisture = (v / 100) as S['soilMoisture']
      } else if (field === 'lightLux') {
        o.lightLux = v as S['lightLux']
        o.lightNormalized = luxToNormalized(v) as S['lightNormalized']
      } else if (field === 'gasPpm') o.gasPpm = v as S['gasPpm']
      else if (field === 'temperatureC') o.temperatureC = v as S['temperatureC']
      else o.humidityPct = v as S['humidityPct']
    }
    return out ?? sample
  }
}
