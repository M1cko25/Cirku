import type { PartBehaviourModule, PartBehaviourOutputs, PinElectricalState } from '../sdk'
import { clamp, pinDrive, readNumber } from './electrical'

/** Fraction of the rated voltage below which a brushed motor / fan does not start. */
const START_FRACTION = 0.3

interface MotorSpec {
  readonly ratedV: number
  readonly ratedRpm: number
  readonly stallA: number
  /** Fans only spin one way. */
  readonly reversible: boolean
  /** First-order spin-up / coast-down time constant in seconds. */
  readonly tauS: number
}

function specFor(partId: string, props: Readonly<Record<string, unknown>>): MotorSpec {
  switch (partId) {
    case 'fan_5v_40mm':
      return {
        ratedV: readNumber(props, 'v_nominal', 5),
        ratedRpm: readNumber(props, 'rpm', 6000),
        stallA: readNumber(props, 'current_a', 0.1),
        reversible: false,
        tauS: 0.35,
      }
    case 'tt_motor':
      return {
        ratedV: readNumber(props, 'v_nominal', 6),
        ratedRpm: readNumber(props, 'rpm_no_load', 200),
        stallA: readNumber(props, 'stall_a', 1),
        reversible: true,
        tauS: 0.12,
      }
    case 'pump_mini':
      return {
        ratedV: readNumber(props, 'v_nominal', 5),
        ratedRpm: readNumber(props, 'rpm', 3000),
        stallA: readNumber(props, 'current_a', 0.2),
        reversible: false,
        tauS: 0.25,
      }
    default:
      return {
        ratedV: readNumber(props, 'v_nominal', 3),
        ratedRpm: readNumber(props, 'rpm_no_load', 12000),
        stallA: readNumber(props, 'stall_a', 0.8),
        reversible: true,
        tauS: 0.1,
      }
  }
}

/**
 * Voltage across a two-terminal load (`positive` minus `negative`), averaged over PWM, or `0` when
 * either terminal is unconnected or floating (nothing completes the circuit).
 */
export function voltageAcross(
  pins: Readonly<Record<string, PinElectricalState>>,
  positive = 'positive',
  negative = 'negative',
): number {
  const p = pinDrive(pins[positive])
  const n = pinDrive(pins[negative])
  if (!p || !n) return 0
  return (p.voltage - n.voltage) * Math.min(p.pwmDuty, n.pwmDuty)
}

/**
 * Brushed DC motor / fan (`fan_5v_40mm`, `motor_130`, `tt_motor`, `pump_mini`): speed follows the
 * average voltage across `positive`/`negative` (PWM duty included) as a fraction of the rated
 * voltage, with a start threshold and a spin-up lag. Motors reverse with the polarity, fans and
 * pumps do not. Current is estimated from the stall current and the speed.
 */
export const dcMotorBehaviour: PartBehaviourModule = {
  partIds: ['fan_5v_40mm', 'motor_130', 'tt_motor', 'pump_mini'],
  fidelity: 'behavioural',
  create(ctx) {
    const spec = specFor(ctx.partId, ctx.properties)
    let speed = 0

    return {
      step(inputs): PartBehaviourOutputs {
        const volts = voltageAcross(inputs.pins)
        const forwardV = spec.reversible ? volts : Math.max(0, volts)
        const mag = Math.abs(forwardV)
        const target =
          mag >= spec.ratedV * START_FRACTION
            ? Math.sign(forwardV) * clamp(mag / spec.ratedV, 0, 1.25)
            : 0
        const dtS = Math.max(0, Number(inputs.dtNs) / 1_000_000_000)
        if (dtS > 0) {
          const k = 1 - Math.exp(-dtS / spec.tauS)
          speed += (target - speed) * k
          if (Math.abs(speed) < 1e-3 && target === 0) speed = 0
        }
        const current =
          mag > 0
            ? spec.stallA *
              Math.min(1, mag / spec.ratedV) *
              (1 - 0.75 * Math.min(1, Math.abs(speed)))
            : 0
        return {
          visual: {
            kind: 'motor',
            speed: Math.round(speed * 1000) / 1000,
            rpm: Math.round(speed * spec.ratedRpm),
            volts: Math.round(volts * 100) / 100,
            currentA: Math.round(current * 1000) / 1000,
          },
        }
      },
      reset() {
        speed = 0
      },
    }
  },
}
