import type { PartBehaviourModule, PartBehaviourOutputs, PinElectricalState } from '../sdk'

function isPowered(
  vcc: PinElectricalState | undefined,
  gnd: PinElectricalState | undefined,
): boolean {
  const vccOk = vcc ? (vcc.voltage !== null ? vcc.voltage >= 3.0 : vcc.digital === true) : false
  const gndOk = gnd ? gnd.level === 'low' || gnd.digital === false : false
  return vccOk && gndOk
}

/**
 * Deterministic 1-channel 5 V relay module behaviour (Part SDK v1).
 * Switches dynamic internal contact connectivity between `COM <-> NC` (de-energized) and
 * `COM <-> NO` (energized), supporting both active-high and active-low trigger polarity.
 */
export const relayBehaviour: PartBehaviourModule = {
  partIds: ['relay_1ch'],
  fidelity: 'behavioural',
  create(ctx) {
    const activeLow = String(ctx.properties.trigger ?? 'high').toLowerCase() === 'low'
    let energized = false

    return {
      step(inputs): PartBehaviourOutputs {
        const powered = isPowered(inputs.pins.VCC, inputs.pins.GND)
        const inPin = inputs.pins.IN
        if (!powered || !inPin || inPin.digital === null) {
          energized = false
        } else {
          energized = activeLow ? !inPin.digital : inPin.digital
        }

        const activeContact: 'NO' | 'NC' = energized ? 'NO' : 'NC'
        return {
          bridges: [{ pinA: 'COM', pinB: activeContact, resistanceOhm: 0.05 }],
          visual: {
            kind: 'relay',
            energized,
            activeContact,
          },
        }
      },
      reset() {
        energized = false
      },
    }
  },
}
