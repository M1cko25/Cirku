import type {
  PartBehaviourModule,
  PartBehaviourOutputs,
  PinDriveOutput,
  PinElectricalState,
} from '../sdk'
import { pinDrive, readNumber } from './electrical'

/** Logic level of an input pin: HIGH from 2 V; a floating or unwired input reads LOW. */
function isHigh(pin: PinElectricalState | undefined): boolean {
  const d = pinDrive(pin)
  return d !== null && d.voltage >= 2.0 && d.pwmDuty > 0
}

interface Channel {
  readonly inA: string
  readonly inB: string
  readonly en: string
  readonly outA: string
  readonly outB: string
}

const CHANNELS: readonly Channel[] = [
  { inA: 'IN1', inB: 'IN2', en: 'ENA', outA: 'OUT1', outB: 'OUT2' },
  { inA: 'IN3', inB: 'IN4', en: 'ENB', outA: 'OUT3', outB: 'OUT4' },
]

/** The L298N needs at least this much on the motor supply (VS) to drive its outputs. */
const MIN_SUPPLY_V = 5

/**
 * L298N dual H-bridge module (`l298n`). Each channel follows its two inputs and its enable pin:
 * IN1 high / IN2 low drives OUT1 high and OUT2 low (and the other way round); both inputs equal
 * brakes (both outputs low); enable low lets the motor coast (outputs not driven). The enable pin
 * is the speed: a PWM duty on ENA / ENB becomes the duty on the driven output. A high output is
 * the motor supply (VS) minus the bridge drop (`drop_v`, 2 V). With the enable jumpers on (the
 * module's default, `en_jumpers`) an unwired enable pin counts as always on. The logic supply
 * (the 5 V pin / on-board regulator) is not modelled: the board works once VS is powered.
 */
export const l298nBehaviour: PartBehaviourModule = {
  partIds: ['l298n'],
  fidelity: 'behavioural',
  create(ctx) {
    const dropV = readNumber(ctx.properties, 'drop_v', 2.0)
    const jumpers = ctx.properties.en_jumpers !== false

    return {
      step(inputs): PartBehaviourOutputs {
        const vs = pinDrive(inputs.pins.VS)
        const gnd = pinDrive(inputs.pins.GND)
        const powered = vs !== null && gnd !== null && vs.voltage - gnd.voltage >= MIN_SUPPLY_V
        const pinDrives: Record<string, PinDriveOutput> = {}
        const state = { a: 'coast', b: 'coast' } as { a: string; b: string }

        if (powered) {
          const highV = Math.max(0, vs.voltage - gnd.voltage - dropV)
          CHANNELS.forEach((ch, index) => {
            const enPin = inputs.pins[ch.en]
            const enDrive = pinDrive(enPin)
            // Floating enable with its jumper on: the module ties it to 5 V.
            let duty = enDrive === null ? (jumpers ? 1 : 0) : enDrive.voltage >= 2.0 ? enDrive.pwmDuty : 0
            if (duty < 0.005) duty = 0
            const a = isHigh(inputs.pins[ch.inA])
            const b = isHigh(inputs.pins[ch.inB])
            let result = 'coast'
            if (duty > 0) {
              if (a && !b) {
                pinDrives[ch.outA] = {
                  mode: 'output_high',
                  voltage: highV,
                  ...(duty < 1 ? { pwmDuty: duty } : {}),
                }
                pinDrives[ch.outB] = { mode: 'output_low' }
                result = 'forward'
              } else if (b && !a) {
                pinDrives[ch.outB] = {
                  mode: 'output_high',
                  voltage: highV,
                  ...(duty < 1 ? { pwmDuty: duty } : {}),
                }
                pinDrives[ch.outA] = { mode: 'output_low' }
                result = 'reverse'
              } else {
                pinDrives[ch.outA] = { mode: 'output_low' }
                pinDrives[ch.outB] = { mode: 'output_low' }
                result = 'brake'
              }
            }
            if (index === 0) state.a = result
            else state.b = result
          })
        }

        return {
          pinDrives,
          visual: { kind: 'driver', powered, channelA: state.a, channelB: state.b },
        }
      },
      reset() {},
    }
  },
}
