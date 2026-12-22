import type { PartBehaviourModule, PartBehaviourOutputs, PinElectricalState } from '../sdk'

function readNum(props: Readonly<Record<string, unknown>>, key: string, fallback: number): number {
  const v = props[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function isPowered(
  vcc: PinElectricalState | undefined,
  gnd: PinElectricalState | undefined,
): boolean {
  const vccOk = vcc ? (vcc.voltage !== null ? vcc.voltage >= 3.0 : vcc.digital === true) : false
  const gndOk = gnd ? gnd.level === 'low' || gnd.digital === false : false
  return vccOk && gndOk
}

/**
 * Deterministic PIR motion sensor (HC-SR501) behaviour (Part SDK v1).
 * Queries `inputs.world.senseMotion(...)` along the sensor's 3D forward vector, asserts `OUT`
 * HIGH when a warm moving agent enters its FOV & range, and holds `OUT` HIGH for `delay_s`
 * (retriggerable when `retrigger` is true).
 */
export const pirBehaviour: PartBehaviourModule = {
  partIds: ['pir_hcsr501'],
  fidelity: 'behavioural',
  create(ctx) {
    const retrigger = ctx.properties.retrigger !== false
    const fovDeg = Math.min(360, Math.max(10, readNum(ctx.properties, 'fov_deg', 110)))

    let holdUntilNs: bigint | null = null

    return {
      step(inputs): PartBehaviourOutputs {
        const powered = isPowered(inputs.pins.VCC, inputs.pins.GND)
        if (!powered) {
          holdUntilNs = null
          return {
            pinDrives: { OUT: { mode: 'output_low', voltage: 0 } },
            visual: {
              kind: 'sensor',
              readings: { powered: false, motion: false },
            },
          }
        }

        // The two screws on the module can turn while running.
        const delayS = Math.max(0, readNum(ctx.properties, 'delay_s', 5))
        const delayNs = BigInt(Math.round(delayS * 1_000_000_000))
        const rangeM = Math.max(0.1, readNum(ctx.properties, 'range_m', 7))

        const sample = inputs.world.senseMotion(
          ctx.position,
          ctx.forward,
          fovDeg,
          rangeM,
          inputs.timeNs,
        )

        const currentlyHigh = holdUntilNs !== null && inputs.timeNs <= holdUntilNs
        if (sample.detected) {
          if (!currentlyHigh || retrigger) {
            holdUntilNs = inputs.timeNs + delayNs
          }
        }

        const active = holdUntilNs !== null && inputs.timeNs <= holdUntilNs
        const vcc = inputs.pins.VCC?.voltage ?? 5
        const outVoltage = active ? Math.min(3.3, vcc) : 0

        return {
          pinDrives: {
            OUT: {
              mode: active ? 'output_high' : 'output_low',
              voltage: outVoltage,
            },
          },
          visual: {
            kind: 'sensor',
            readings: {
              powered: true,
              motion: active,
              detectedNow: sample.detected,
              nearestDistanceM:
                sample.nearestDistanceM !== null
                  ? Math.round(sample.nearestDistanceM * 100) / 100
                  : -1,
            },
          },
        }
      },
      reset() {
        holdUntilNs = null
      },
    }
  },
}
