import type { PinElectricalState } from '../sdk'

/** A driven voltage seen from a pin, with the series resistance in front of it. */
export interface PinDrive {
  readonly voltage: number
  readonly resistanceOhm: number
  /** Hardware PWM duty in `[0, 1]` (`1` for a steady level). */
  readonly pwmDuty: number
}

const PULLUP_OHM = 40_000

/**
 * The driven voltage a pin sees: its own net when driven (0 Ω), otherwise the nearest driven net
 * through series resistors (no-load estimate). `null` for an unwired, floating or conflicting pin.
 */
export function pinDrive(pin: PinElectricalState | undefined): PinDrive | null {
  if (!pin) return null
  if (pin.level === 'conflict') return null
  if (pin.voltage !== null && pin.level !== 'floating') {
    return {
      voltage: pin.voltage,
      resistanceOhm: pin.level === 'pullup_high' ? PULLUP_OHM : 0,
      pwmDuty: typeof pin.pwmDuty === 'number' ? pin.pwmDuty : 1,
    }
  }
  if (pin.resistive) {
    return {
      voltage: pin.resistive.voltage,
      resistanceOhm: pin.resistive.resistanceOhm,
      pwmDuty: pin.resistive.pwmDuty,
    }
  }
  return null
}

/** True when `vcc` is at least `minV` and `gnd` is held low. */
export function isSupplied(
  vcc: PinElectricalState | undefined,
  gnd: PinElectricalState | undefined,
  minV: number,
): boolean {
  const v = pinDrive(vcc)
  const g = pinDrive(gnd)
  if (!v || !g) return false
  return v.voltage - g.voltage >= minV && g.voltage < 0.5
}

export function readNumber(
  props: Readonly<Record<string, unknown>>,
  key: string,
  fallback: number,
): number {
  const v = props[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}
