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

/**
 * MQ-135 air quality module: `AO` follows the gas level, `DO` goes LOW above `threshold_ppm` (the
 * LM393 on the board; its trimmer sets the threshold). The heater counts as warm from the start.
 */
export const mq135Behaviour: PartBehaviourModule = {
  partIds: ['mq135'],
  fidelity: 'behavioural',
  create(ctx) {
    const r0 = readNumber(ctx.properties, 'r0_ohm', 76_000)
    const rl = readNumber(ctx.properties, 'rl_ohm', 10_000)
    const curve = (ctx.properties.curve ?? {}) as Record<string, unknown>
    const a = readNumber(curve, 'a', 116.6)
    const b = readNumber(curve, 'b', -2.77)
    return {
      step(inputs): PartBehaviourOutputs {
        const threshold = readNumber(ctx.properties, 'threshold_ppm', 1000) // can turn while running
        const gasPpm = Math.max(0, inputs.environment.gasPpm)
        if (!isSupplied(inputs.pins.VCC, inputs.pins.GND, 3)) {
          return {
            analogVoltages: { AO: 0 },
            visual: { kind: 'sensor', readings: { powered: false, gasPpm: Math.round(gasPpm) } },
          }
        }
        const vcc = pinDrive(inputs.pins.VCC)?.voltage ?? 5
        const volts = mq135Voltage(gasPpm, vcc, (ppm) => mq135ResistanceOhm(ppm, r0, a, b), rl)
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
