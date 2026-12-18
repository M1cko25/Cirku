import type { PartBehaviourModule, PartBehaviourOutputs } from '../sdk'
import { pinDrive, readNumber } from './electrical'

/** Base current (A) that counts as "driven into saturation" for a small load. */
const MIN_BASE_CURRENT_A = 0.0003

/**
 * Bipolar transistor as a switch (`npn_2n2222`, `tip120`, `pnp_2n2907`): the collector-emitter path
 * closes when the base-emitter voltage reaches ~0.65 V (1.4 V for the TIP120 darlington) and the
 * base resistor lets at least 0.3 mA in. The base is read through its series resistor. Closing the
 * path merges the collector and emitter nets, so a load on the collector sees ground (NPN) or the
 * supply (PNP).
 */
export const bjtSwitchBehaviour: PartBehaviourModule = {
  partIds: ['npn_2n2222', 'tip120', 'pnp_2n2907'],
  fidelity: 'behavioural',
  create(ctx) {
    const pnp = String(ctx.properties.type ?? 'npn') === 'pnp'
    const vbe = ctx.partId === 'tip120' ? 1.4 : 0.65
    return {
      step(inputs): PartBehaviourOutputs {
        const base = pinDrive(inputs.pins.B)
        const emitter = pinDrive(inputs.pins.E)
        let on = false
        if (base) {
          const ve = emitter ? emitter.voltage : pnp ? 5 : 0
          const drive = pnp ? ve - base.voltage : base.voltage - ve
          if (drive >= vbe) {
            const ib = base.resistanceOhm > 0 ? (drive - vbe) / base.resistanceOhm : Infinity
            on = ib * base.pwmDuty >= MIN_BASE_CURRENT_A
          }
        }
        return {
          ...(on ? { bridges: [{ pinA: 'C', pinB: 'E', resistanceOhm: 0.2 }] } : {}),
          visual: { kind: 'transistor', on },
        }
      },
      reset() {},
    }
  },
}

/**
 * Logic-level N-channel MOSFET as a switch (`mosfet_irlz44n`): the drain-source path closes when
 * the gate-source voltage reaches `vgs_th` (default 2.0 V; a gate resistor carries no current).
 */
export const mosfetSwitchBehaviour: PartBehaviourModule = {
  partIds: ['mosfet_irlz44n'],
  fidelity: 'behavioural',
  create(ctx) {
    const vth = readNumber(ctx.properties, 'vgs_th', 2.0)
    const rds = Math.max(0, readNumber(ctx.properties, 'rds_on_ohm', 0.022))
    return {
      step(inputs): PartBehaviourOutputs {
        const gate = pinDrive(inputs.pins.G)
        const source = pinDrive(inputs.pins.S)
        const on = gate !== null && gate.voltage - (source ? source.voltage : 0) >= vth
        return {
          ...(on ? { bridges: [{ pinA: 'D', pinB: 'S', resistanceOhm: rds }] } : {}),
          visual: { kind: 'transistor', on },
        }
      },
      reset() {},
    }
  },
}
