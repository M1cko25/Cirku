import {
  formatSevenSegAmps,
  formatSevenSegVolts,
  type ViewportBenchSupplyState,
} from '@cirku/scene'
import type { BenchSupplyEvaluation, BenchSupplySettings } from '@cirku/sim-core'

/** Bench Power Supply v1 ranges (`bench_psu` part.json `v_max` / `i_max`). */
export const BENCH_SUPPLY_V_MAX = 30
export const BENCH_SUPPLY_I_MAX = 5
/** Slider / number field steps (0.01 V, 0.001 A). */
export const BENCH_SUPPLY_V_STEP = 0.01
export const BENCH_SUPPLY_I_STEP = 0.001
/** Quick buttons: set the voltage only. */
export const BENCH_SUPPLY_QUICK_VOLTAGES: readonly number[] = [3.3, 5, 9, 12]

/** One mouse-wheel notch on a knob: coarse by default, fine with Shift. */
const KNOB_STEP = {
  voltage: { coarse: 0.1, fine: BENCH_SUPPLY_V_STEP },
  current: { coarse: 0.01, fine: BENCH_SUPPLY_I_STEP },
} as const

function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step
}

/** Clamp and round a voltage to `0..30 V` in 0.01 V steps. */
export function clampBenchVoltage(volts: number): number {
  const v = Math.min(BENCH_SUPPLY_V_MAX, Math.max(0, Number.isFinite(volts) ? volts : 0))
  return Number(roundTo(v, BENCH_SUPPLY_V_STEP).toFixed(2))
}

/** Clamp and round a current limit to `0..5 A` in 0.001 A steps. */
export function clampBenchCurrent(amps: number): number {
  const a = Math.min(BENCH_SUPPLY_I_MAX, Math.max(0, Number.isFinite(amps) ? amps : 0))
  return Number(roundTo(a, BENCH_SUPPLY_I_STEP).toFixed(3))
}

/** New settings after turning a knob `steps` wheel notches (positive = clockwise). */
export function turnBenchSupplyKnob(
  settings: BenchSupplySettings,
  control: 'voltage' | 'current',
  steps: number,
  fine: boolean,
): Partial<BenchSupplySettings> {
  const step = fine ? KNOB_STEP[control].fine : KNOB_STEP[control].coarse
  return control === 'voltage'
    ? { vSet: clampBenchVoltage(settings.vSet + steps * step) }
    : { iLimit: clampBenchCurrent(settings.iLimit + steps * step) }
}

/**
 * Front panel state for the 3D model: live V / A and the CV / CC LED while running, the set
 * values (and no mode LED) when stopped.
 */
export function buildBenchSupplyViewState(
  settings: BenchSupplySettings,
  live: BenchSupplyEvaluation | undefined,
): ViewportBenchSupplyState {
  return {
    voltageText: formatSevenSegVolts(live ? live.voltage : settings.vSet),
    currentText: formatSevenSegAmps(live ? live.current : settings.iLimit),
    mode: live && live.mode !== 'off' ? live.mode : null,
    outputOn: settings.outputOn,
    voltageKnob: settings.vSet / BENCH_SUPPLY_V_MAX,
    currentKnob: settings.iLimit / BENCH_SUPPLY_I_MAX,
  }
}

export function formatBenchVolts(volts: number): string {
  return `${volts.toFixed(2)} V`
}

export function formatBenchAmps(amps: number): string {
  return `${amps.toFixed(3)} A`
}

export function formatBenchWatts(watts: number): string {
  return `${watts.toFixed(2)} W`
}

/**
 * Parse a typed voltage or current such as `12`, `3.3 V`, `500 mA` or `0,5 A`. Returns the value
 * in volts / amps, or null when the text is not a number (or uses the other unit).
 */
export function parseBenchQuantity(text: string, unit: 'V' | 'A'): number | null {
  const match = /^\s*(\d+(?:[.,]\d*)?|[.,]\d+)\s*(m?)\s*([a-z]?)\s*$/i.exec(text)
  if (!match) return null
  const symbol = match[3]!.toUpperCase()
  if (symbol && symbol !== unit) return null
  const value = Number(match[1]!.replace(',', '.'))
  if (!Number.isFinite(value)) return null
  return match[2] === 'm' ? value / 1000 : value
}
