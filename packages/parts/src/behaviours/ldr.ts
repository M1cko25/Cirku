import type { PartBehaviourModule, PartBehaviourOutputs, PinElectricalState } from '../sdk'

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

function readNum(props: Readonly<Record<string, unknown>>, key: string, fallback: number): number {
  const v = props[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function isPowered(
  vcc: PinElectricalState | undefined,
  gnd: PinElectricalState | undefined,
): boolean {
  const vccOk = vcc ? (vcc.voltage !== null ? vcc.voltage >= 2.5 : vcc.digital === true) : false
  const gndOk = gnd ? gnd.level === 'low' || gnd.digital === false : false
  return vccOk && gndOk
}

/**
 * Standard CdS photoresistor (GL5528) resistance model:
 * `R(lux) = min(rDarkOhm, r10LuxOhm * (10 / max(lux, 0.01)) ^ gamma)`.
 */
export function computeLdrResistanceOhm(
  lightLux: number,
  r10LuxOhm = 10_000,
  rDarkOhm = 1_000_000,
  gamma = 0.7,
): number {
  if (!Number.isFinite(lightLux) || lightLux <= 0) return rDarkOhm
  const raw = r10LuxOhm * Math.pow(10 / Math.max(lightLux, 0.01), gamma)
  return clamp(raw, 100, rDarkOhm)
}

/**
 * Compute divider output voltage (`V_out = Vcc * R_fixed / (R_ldr + R_fixed)`).
 * Brighter light lowers `R_ldr`, producing a higher analog voltage (`0..Vcc`).
 */
export function computeLdrDividerVoltage(
  lightLux: number,
  vcc = 5,
  fixedResistorOhm = 10_000,
  r10LuxOhm = 10_000,
  rDarkOhm = 1_000_000,
  gamma = 0.7,
): number {
  const rLdr = computeLdrResistanceOhm(lightLux, r10LuxOhm, rDarkOhm, gamma)
  return clamp(vcc * (fixedResistorOhm / (rLdr + fixedResistorOhm)), 0, vcc)
}

/**
 * Deterministic LDR / Light Sensor Module behaviour (Part SDK v1).
 * - `ldr_module`: drives `AO` analog voltage (`0..Vcc`, monotonically increasing with lux)
 *   and `DO` digital comparator output against `properties.threshold`.
 * - `ldr` (bare photoresistor): exposes divider voltage on pin `2` when pin `1` is driven
 *   and reports exact `resistanceOhm` and `lightLux` readings.
 */
export const ldrBehaviour: PartBehaviourModule = {
  partIds: ['ldr', 'ldr_module'],
  fidelity: 'behavioural',
  create(ctx) {
    const isModule = ctx.partId === 'ldr_module'
    const r10Lux = readNum(ctx.properties, 'r_10lux_ohm', 10_000)
    const rDark = readNum(ctx.properties, 'r_dark_ohm', 1_000_000)
    const gamma = readNum(ctx.properties, 'gamma', 0.7)
    const fixedResistorOhm = 10_000

    return {
      step(inputs): PartBehaviourOutputs {
        const lux = Math.max(0, inputs.environment.lightLux)
        const resistanceOhm = computeLdrResistanceOhm(lux, r10Lux, rDark, gamma)

        if (isModule) {
          // The screw on the module can turn while running.
          const threshold = clamp(readNum(ctx.properties, 'threshold', 0.5), 0, 1)
          const powered = isPowered(inputs.pins.VCC, inputs.pins.GND)
          if (!powered) {
            return {
              visual: {
                kind: 'sensor',
                readings: { powered: false, lightLux: Math.round(lux) },
              },
            }
          }
          const vcc = inputs.pins.VCC?.voltage ?? 5
          const aoVoltage = computeLdrDividerVoltage(
            lux,
            vcc,
            fixedResistorOhm,
            r10Lux,
            rDark,
            gamma,
          )
          const ratio = vcc > 0 ? aoVoltage / vcc : 0
          const digitalHigh = ratio >= threshold

          return {
            analogVoltages: { AO: aoVoltage },
            pinDrives: {
              DO: {
                mode: digitalHigh ? 'output_high' : 'output_low',
                voltage: digitalHigh ? vcc : 0,
              },
            },
            visual: {
              kind: 'sensor',
              readings: {
                powered: true,
                lightLux: Math.round(lux * 10) / 10,
                lightNormalized: Math.round(inputs.environment.lightNormalized * 1000) / 1000,
                resistanceOhm: Math.round(resistanceOhm),
                voltageV: Math.round(aoVoltage * 1000) / 1000,
                digitalOut: digitalHigh,
              },
            },
          }
        }

        // Bare 2-pin LDR: compute voltage drop relative to pin 1 supply if present
        const v1 = inputs.pins['1']?.voltage ?? 5
        const outVoltage = computeLdrDividerVoltage(lux, v1, fixedResistorOhm, r10Lux, rDark, gamma)
        return {
          analogVoltages: { '2': outVoltage },
          visual: {
            kind: 'sensor',
            readings: {
              lightLux: Math.round(lux * 10) / 10,
              resistanceOhm: Math.round(resistanceOhm),
              voltageV: Math.round(outVoltage * 1000) / 1000,
            },
          },
        }
      },
      reset() {
        // Pure stateless environmental sensor
      },
    }
  },
}
