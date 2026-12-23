import type { PartBehaviourModule, PartBehaviourOutputs } from '../sdk'
import { clamp, readNumber } from './electrical'
import { voltageAcross } from './dcMotor'

/**
 * 12 V solenoid lock (`solenoid_lock_12v`): the coil pulls the latch in when the voltage across
 * it reaches `pull_in_v` (default 75 % of `v_nominal`, i.e. 9 V) in either polarity, and releases
 * below `drop_out_v` (30 %). The latch slides over `response_s` (default 50 ms). `fail` is
 * `locked_when_off` (latch out without power, default) or `unlocked_when_off`.
 * The 12 V water valve (`water_valve_12v`) works the same way: closed without power, `position` 1
 * is open.
 */
export const solenoidBehaviour: PartBehaviourModule = {
  partIds: ['solenoid_lock_12v', 'water_valve_12v'],
  fidelity: 'behavioural',
  create(ctx) {
    const ratedV = readNumber(ctx.properties, 'v_nominal', 12)
    const pullInV = readNumber(ctx.properties, 'pull_in_v', ratedV * 0.75)
    const dropOutV = Math.min(pullInV, readNumber(ctx.properties, 'drop_out_v', ratedV * 0.3))
    const responseS = Math.max(0, readNumber(ctx.properties, 'response_s', 0.05))
    const coilA = readNumber(ctx.properties, 'current_a', 0.6)
    const failSecure = String(ctx.properties.fail ?? 'locked_when_off') !== 'unlocked_when_off'

    let energised = false
    let position = 0 // 0 = latch out, 1 = fully pulled in

    return {
      step(inputs): PartBehaviourOutputs {
        const volts = Math.abs(voltageAcross(inputs.pins))
        if (energised ? volts < dropOutV : volts >= pullInV) energised = !energised

        const target = energised ? 1 : 0
        const dtS = Math.max(0, Number(inputs.dtNs) / 1_000_000_000)
        if (responseS === 0) position = target
        else if (dtS > 0) {
          const step = dtS / responseS
          position = clamp(position + Math.sign(target - position) * step, 0, 1)
          if (Math.abs(target - position) < step) position = target
        }
        const open = failSecure ? position : 1 - position
        return {
          visual: {
            kind: 'solenoid',
            retracted: open >= 0.5,
            position: Math.round(open * 1000) / 1000,
            volts: Math.round(volts * 100) / 100,
            currentA: energised ? coilA * clamp(volts / ratedV, 0, 1.25) : 0,
          },
        }
      },
      reset() {
        energised = false
        position = 0
      },
    }
  },
}
