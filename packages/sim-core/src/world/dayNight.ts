import {
  DEFAULT_LIGHT_REFERENCE_LUX,
  luxToNormalized,
  type AmbientFieldProvider,
} from './environment'

export const NANOS_PER_SECOND = 1_000_000_000
export const SECONDS_PER_DAY = 86_400

export interface DayNightCycleOptions {
  /** Whether the day/night clock advances with virtual time (default: `true`). */
  readonly enabled?: boolean
  /** Starting solar hour of day in `[0, 24)` at virtual `t = 0` (default: `8` = 08:00). */
  readonly startHour?: number
  /** Virtual seconds for one full 24-hour cycle (default: `86400`; e.g. `60` for fast tests). */
  readonly dayLengthSimSeconds?: number
  /** Sunrise hour in `[0, 24)` (default: `6`). */
  readonly sunriseHour?: number
  /** Sunset hour in `(sunriseHour, 24]` (default: `18`). */
  readonly sunsetHour?: number
  /** Nighttime ambient light in lux (default: `5`). */
  readonly minLightLux?: number
  /** Peak midday ambient light in lux (default: `1000`). */
  readonly maxLightLux?: number
  /** Pre-dawn minimum ambient temperature in °C (default: `16`). */
  readonly minTemperatureC?: number
  /** Mid-afternoon peak ambient temperature in °C (default: `28`). */
  readonly maxTemperatureC?: number
  /** Hour of peak daily temperature (thermal lag after solar noon; default: `15` = 15:00). */
  readonly peakTemperatureHour?: number
  /** Reference lux for `lightNormalized` (default: `1000`). */
  readonly lightReferenceLux?: number
}

export interface DayNightSnapshot {
  /** Current hour of day in `[0, 24)`. */
  readonly hourOfDay: number
  /** Normalized progress through the 24-hour day in `[0, 1)`. */
  readonly dayFraction: number
  /** True between sunrise and sunset. */
  readonly isDaylight: boolean
  /** Smooth solar elevation factor in `[0, 1]` (`0` at night, `1` at solar noon). */
  readonly sunElevation01: number
  /** Ambient illuminance in lux. */
  readonly lightLux: number
  /** Normalized illuminance in `[0, 1]`. */
  readonly lightNormalized: number
  /** Ambient temperature in °C. */
  readonly temperatureC: number
}

function wrapHour(hour: number): number {
  if (!Number.isFinite(hour)) return 0
  const mod = ((hour % 24) + 24) % 24
  return mod >= 24 ? 0 : mod
}

/**
 * Deterministic day/night cycle controller driving ambient light and temperature as a
 * pure function of virtual simulation time (`timeNs`).
 *
 * Supports accelerated `dayLengthSimSeconds` (e.g. 60 s or 24 s per virtual day) so
 * headless tests and fast-forward runs can sweep full 24-hour cycles quickly.
 */
export class DayNightCycle {
  #enabled: boolean
  #startHour: number
  #dayLengthSimSeconds: number
  #sunriseHour: number
  #sunsetHour: number
  #minLightLux: number
  #maxLightLux: number
  #minTemperatureC: number
  #maxTemperatureC: number
  #peakTemperatureHour: number
  #lightReferenceLux: number

  constructor(options: DayNightCycleOptions = {}) {
    this.#enabled = options.enabled ?? true
    this.#startHour = wrapHour(options.startHour ?? 8)
    this.#dayLengthSimSeconds =
      options.dayLengthSimSeconds && options.dayLengthSimSeconds > 0
        ? options.dayLengthSimSeconds
        : SECONDS_PER_DAY
    this.#sunriseHour = wrapHour(options.sunriseHour ?? 6)
    const rawSunset = options.sunsetHour ?? 18
    this.#sunsetHour = rawSunset > this.#sunriseHour && rawSunset <= 24 ? rawSunset : 18
    this.#minLightLux = Math.max(0, options.minLightLux ?? 5)
    this.#maxLightLux = Math.max(this.#minLightLux, options.maxLightLux ?? 1000)
    this.#minTemperatureC = options.minTemperatureC ?? 16
    this.#maxTemperatureC = Math.max(this.#minTemperatureC, options.maxTemperatureC ?? 28)
    this.#peakTemperatureHour = wrapHour(options.peakTemperatureHour ?? 15)
    this.#lightReferenceLux =
      options.lightReferenceLux && options.lightReferenceLux > 0
        ? options.lightReferenceLux
        : DEFAULT_LIGHT_REFERENCE_LUX
  }

  get enabled(): boolean {
    return this.#enabled
  }

  setEnabled(enabled: boolean): void {
    this.#enabled = enabled
  }

  get startHour(): number {
    return this.#startHour
  }

  setStartHour(hour: number): void {
    this.#startHour = wrapHour(hour)
  }

  get dayLengthSimSeconds(): number {
    return this.#dayLengthSimSeconds
  }

  setDayLengthSimSeconds(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds <= 0) {
      throw new RangeError('dayLengthSimSeconds must be greater than 0')
    }
    this.#dayLengthSimSeconds = seconds
  }

  /** Compute the hour of day in `[0, 24)` at virtual timestamp `timeNs`. */
  getHourAt(timeNs: bigint): number {
    if (!this.#enabled) return this.#startHour
    const elapsedSec = Number(timeNs) / NANOS_PER_SECOND
    const elapsedDays = elapsedSec / this.#dayLengthSimSeconds
    return wrapHour(this.#startHour + elapsedDays * 24)
  }

  /** Evaluate solar elevation, ambient light, and ambient temperature at `timeNs`. */
  evaluate(timeNs: bigint): DayNightSnapshot {
    const hourOfDay = this.getHourAt(timeNs)
    const dayFraction = hourOfDay / 24
    const isDaylight = hourOfDay >= this.#sunriseHour && hourOfDay <= this.#sunsetHour

    let sunElevation01 = 0
    if (isDaylight) {
      const daylightSpan = this.#sunsetHour - this.#sunriseHour
      const phase = daylightSpan > 0 ? (hourOfDay - this.#sunriseHour) / daylightSpan : 0
      // Smooth sine arch peaking at 1.0 at solar noon
      sunElevation01 = Math.max(0, Math.sin(phase * Math.PI))
    }

    const lightLux = this.#minLightLux + (this.#maxLightLux - this.#minLightLux) * sunElevation01
    const lightNormalized = luxToNormalized(lightLux, this.#lightReferenceLux)

    // Diurnal temperature wave: smooth cosine peaking at `peakTemperatureHour` (default 15:00)
    // and reaching minimum 12 hours earlier (default 03:00).
    const tempPhaseRad = ((hourOfDay - this.#peakTemperatureHour) / 24) * Math.PI * 2
    const tempFactor01 = 0.5 + 0.5 * Math.cos(tempPhaseRad)
    const temperatureC =
      this.#minTemperatureC + (this.#maxTemperatureC - this.#minTemperatureC) * tempFactor01

    return {
      hourOfDay,
      dayFraction,
      isDaylight,
      sunElevation01,
      lightLux,
      lightNormalized,
      temperatureC,
    }
  }

  /** Build an `AmbientFieldProvider` adapter to drive `EnvironmentModel` directly. */
  asAmbientProvider(): AmbientFieldProvider {
    return (timeNs) => {
      const snap = this.evaluate(timeNs)
      return {
        lightLux: snap.lightLux,
        temperatureC: snap.temperatureC,
      }
    }
  }
}
