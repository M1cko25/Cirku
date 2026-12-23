import type { PartBehaviourModule, PartBehaviourOutputs } from '../sdk'
import { clamp, isSupplied, pinDrive, readNumber } from './electrical'

/**
 * Sensing resistance of an MQ-135 at `ppm`: the inverse of the usual `ppm = a * (Rs / R0) ^ b`, so
 * the common Arduino MQ135 libraries turn the reading back into the same ppm.
 */
export function mq135ResistanceOhm(ppm: number, r0Ohm = 76_000, a = 116.6, b = -2.77): number {
  return r0Ohm * Math.pow(Math.max(ppm, 1) / a, 1 / b)
}

/** AO voltage: the load resistor's share of the supply. More gas, more volts. */
export function mq135Voltage(ppm: number, vcc: number, rsOf = mq135ResistanceOhm, rl = 10_000) {
  return clamp((vcc * rl) / (rl + rsOf(ppm)), 0, vcc)
}

/** Gas level of clean air: the MQ-135 smells it, the MQ-2 only what is on top of it. */
const CLEAN_AIR_PPM = 400
/** Sensing resistance of an MQ-2 in clean air, as a multiple of `R0`. */
const MQ2_CLEAN_AIR_RATIO = 9.8

/** Sensing resistance of an MQ-2 in smoke; the default curve is a typical one for smoke. */
export function mq2ResistanceOhm(smokePpm: number, r0Ohm = 10_000, a = 3200, b = -2.27): number {
  if (smokePpm <= 0) return r0Ohm * MQ2_CLEAN_AIR_RATIO
  return r0Ohm * Math.min(MQ2_CLEAN_AIR_RATIO, Math.pow(smokePpm / a, 1 / b))
}

interface MqSpec {
  readonly partId: string
  /** What the sensor reacts to, from the gas level in the room. */
  readonly level: (gasPpm: number) => number
  readonly resistance: typeof mq135ResistanceOhm
  readonly defaults: {
    readonly r0: number
    readonly rl: number
    readonly a: number
    readonly b: number
  }
}

/**
 * MQ gas sensor module: `AO` follows the gas level, `DO` goes LOW above `threshold_ppm` (the LM393
 * on the board; its trimmer sets the threshold). The heater counts as warm from the start.
 */
function mqBehaviour({ partId, level, resistance, defaults }: MqSpec): PartBehaviourModule {
  return {
    partIds: [partId],
    fidelity: 'behavioural',
    create(ctx) {
      const r0 = readNumber(ctx.properties, 'r0_ohm', defaults.r0)
      const rl = readNumber(ctx.properties, 'rl_ohm', defaults.rl)
      const curve = (ctx.properties.curve ?? {}) as Record<string, unknown>
      const a = readNumber(curve, 'a', defaults.a)
      const b = readNumber(curve, 'b', defaults.b)
      return {
        step(inputs): PartBehaviourOutputs {
          const threshold = readNumber(ctx.properties, 'threshold_ppm', 1000) // can turn while running
          const gasPpm = level(Math.max(0, inputs.environment.gasPpm))
          if (!isSupplied(inputs.pins.VCC, inputs.pins.GND, 3)) {
            return {
              analogVoltages: { AO: 0 },
              visual: { kind: 'sensor', readings: { powered: false, gasPpm: Math.round(gasPpm) } },
            }
          }
          const vcc = pinDrive(inputs.pins.VCC)?.voltage ?? 5
          const volts = mq135Voltage(gasPpm, vcc, (ppm) => resistance(ppm, r0, a, b), rl)
          const alarm = gasPpm >= threshold
          return {
            analogVoltages: { AO: volts },
            pinDrives: {
              DO: alarm
                ? { mode: 'output_low', voltage: 0 }
                : { mode: 'output_high', voltage: vcc },
            },
            visual: {
              kind: 'sensor',
              readings: {
                powered: true,
                gasPpm: Math.round(gasPpm),
                voltageV: Math.round(volts * 1000) / 1000,
                alarm,
              },
            },
          }
        },
        reset() {
          // Stateless.
        },
      }
    },
  }
}

export const mq135Behaviour = mqBehaviour({
  partId: 'mq135',
  level: (gasPpm) => gasPpm,
  resistance: mq135ResistanceOhm,
  defaults: { r0: 76_000, rl: 10_000, a: 116.6, b: -2.77 },
})

export const mq2Behaviour = mqBehaviour({
  partId: 'mq2',
  level: (gasPpm) => Math.max(0, gasPpm - CLEAN_AIR_PPM),
  resistance: mq2ResistanceOhm,
  defaults: { r0: 10_000, rl: 5000, a: 3200, b: -2.27 },
})
