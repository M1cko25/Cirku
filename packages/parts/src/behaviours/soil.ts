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
 * Compute analog output voltage for a resistive soil moisture sensor (YL-69 / FC-28 convention):
 * - Bone-dry soil (`moisture = 0`) -> `AO ≈ Vcc` (high probe resistance)
 * - Saturated soil (`moisture = 1`) -> `AO ≈ 0 V` (low probe resistance)
 */
export function computeSoilMoistureVoltage(soilMoisture: number, vcc = 5): number {
  const m = clamp(Number.isFinite(soilMoisture) ? soilMoisture : 0, 0, 1)
  return clamp(vcc * (1 - m), 0, vcc)
}

/** Log-interpolated probe resistance between `dryOhm` (moisture = 0) and `wetOhm` (moisture = 1). */
export function computeSoilProbeResistanceOhm(
  soilMoisture: number,
  dryOhm = 100_000,
  wetOhm = 1_000,
): number {
  const m = clamp(Number.isFinite(soilMoisture) ? soilMoisture : 0, 0, 1)
  const d = Math.max(1, dryOhm)
  const w = Math.max(1, wetOhm)
  return d * Math.pow(w / d, m)
}

interface SoilWirePart {
  readonly id: string
  readonly partId: string
  readonly transform: { readonly position: readonly [number, number, number] }
}

/**
 * Where a soil sensor feels the soil: a comparator module with a fork probe wired to it reads at the
 * probe (which stands in the pot), every other part at its own place.
 */
export function soilSensePosition(
  part: SoilWirePart,
  parts: readonly SoilWirePart[],
  wires: readonly {
    readonly from: { readonly partInstanceId: string; readonly pinId: string }
    readonly to: { readonly partInstanceId: string; readonly pinId: string }
  }[],
): readonly [number, number, number] {
  if (part.partId !== 'soil_module') return part.transform.position
  for (const w of wires) {
    for (const [here, there] of [
      [w.from, w.to],
      [w.to, w.from],
    ] as const) {
      if (here.partInstanceId !== part.id || !here.pinId.startsWith('probe_')) continue
      const probe = parts.find((p) => p.id === there.partInstanceId && p.partId === 'soil_probe')
      if (probe) return probe.transform.position
    }
  }
  return part.transform.position
}

/**
 * Deterministic soil moisture sensor behaviour (`soil_module` & `soil_probe`, Part SDK v1).
 * Samples `inputs.environment.soilMoisture` at the sensor's 3D world position and outputs
 * analog voltage on `AO` (`Vcc * (1 - moisture)`) plus digital threshold comparator on `DO`.
 */
export const soilBehaviour: PartBehaviourModule = {
  partIds: ['soil_module', 'soil_probe'],
  fidelity: 'behavioural',
  create(ctx) {
    const isModule = ctx.partId === 'soil_module'
    const dryOhm = readNum(ctx.properties, 'dry_ohm', 100_000)
    const wetOhm = readNum(ctx.properties, 'wet_ohm', 1_000)

    return {
      step(inputs): PartBehaviourOutputs {
        const moisture = clamp(inputs.environment.soilMoisture, 0, 1)
        const resistanceOhm = computeSoilProbeResistanceOhm(moisture, dryOhm, wetOhm)

        if (isModule) {
          // The screw on the module can turn while running.
          const threshold = clamp(readNum(ctx.properties, 'threshold', 0.5), 0, 1)
          const powered = isPowered(inputs.pins.VCC, inputs.pins.GND)
          if (!powered) {
            return {
              visual: {
                kind: 'sensor',
                readings: { powered: false, soilMoisturePct: Math.round(moisture * 100) },
              },
            }
          }
          const vcc = inputs.pins.VCC?.voltage ?? 5
          const aoVoltage = computeSoilMoistureVoltage(moisture, vcc)
          const wetDetected = moisture >= threshold

          return {
            analogVoltages: { AO: aoVoltage },
            pinDrives: {
              DO: {
                mode: wetDetected ? 'output_high' : 'output_low',
                voltage: wetDetected ? vcc : 0,
              },
            },
            visual: {
              kind: 'sensor',
              readings: {
                powered: true,
                soilMoisturePct: Math.round(moisture * 1000) / 10,
                resistanceOhm: Math.round(resistanceOhm),
                voltageV: Math.round(aoVoltage * 1000) / 1000,
                digitalOut: wetDetected,
              },
            },
          }
        }

        const v1 = inputs.pins['1']?.voltage ?? 5
        const outVoltage = computeSoilMoistureVoltage(moisture, v1)
        return {
          analogVoltages: { '2': outVoltage },
          visual: {
            kind: 'sensor',
            readings: {
              soilMoisturePct: Math.round(moisture * 1000) / 10,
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
