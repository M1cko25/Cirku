import type {
  PartBehaviourModule,
  PartBehaviourOutputs,
  PinElectricalState,
  ScheduledPinPulse,
} from '../sdk'

/** Nominal speed of sound in air at ~20 °C (m/s). */
export const SPEED_OF_SOUND_MPS = 343.0

/** Burst-to-echo turnaround delay after TRIG falling edge (200 µs). */
export const HCSR04_BURST_DELAY_NS = 200_000n

function readNum(props: Readonly<Record<string, unknown>>, key: string, fallback: number): number {
  const v = props[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function isPowered(
  vcc: PinElectricalState | undefined,
  gnd: PinElectricalState | undefined,
): boolean {
  const vccOk = vcc ? (vcc.voltage !== null ? vcc.voltage >= 4.0 : vcc.digital === true) : false
  const gndOk = gnd ? gnd.level === 'low' || gnd.digital === false : false
  return vccOk && gndOk
}

/** Convert round-trip target distance (m) to HC-SR04 ECHO pulse duration in nanoseconds. */
export function distanceToEchoPulseNs(distanceM: number): bigint {
  if (!Number.isFinite(distanceM) || distanceM <= 0) return 0n
  const seconds = (2 * distanceM) / SPEED_OF_SOUND_MPS
  return BigInt(Math.round(seconds * 1_000_000_000))
}

/** Convert HC-SR04 ECHO pulse width (µs) back to distance in metres. */
export function echoPulseUsToDistanceM(pulseUs: number): number {
  if (!Number.isFinite(pulseUs) || pulseUs <= 0) return 0
  return (pulseUs * 1e-6 * SPEED_OF_SOUND_MPS) / 2
}

/**
 * Deterministic HC-SR04 ultrasonic distance sensor behaviour (Part SDK v1).
 * Detects a >= 5 µs HIGH trigger pulse on `TRIG`, raycasts along the sensor's 3D forward axis
 * via `inputs.world.raycast(...)`, and schedules an exact microsecond `ECHO` HIGH/LOW pulse
 * proportional to round-trip sound travel time.
 */
export const ultrasonicBehaviour: PartBehaviourModule = {
  partIds: ['ultrasonic_hcsr04'],
  fidelity: 'behavioural',
  create(ctx) {
    const rangeMinM = Math.max(0.01, readNum(ctx.properties, 'range_min_m', 0.02))
    const rangeMaxM = Math.max(rangeMinM, readNum(ctx.properties, 'range_max_m', 4.0))

    let trigRiseNs: bigint | null = null
    let lastDistanceM: number | null = null
    let lastEchoUs = 0

    return {
      step(inputs): PartBehaviourOutputs {
        const powered = isPowered(inputs.pins.VCC, inputs.pins.GND)
        if (!powered) {
          trigRiseNs = null
          return {
            pinDrives: { ECHO: { mode: 'output_low', voltage: 0 } },
            visual: {
              kind: 'sensor',
              readings: { powered: false, distanceM: -1, inRange: false },
            },
          }
        }

        const pulses: ScheduledPinPulse[] = []

        for (const edge of inputs.pinEdges ?? []) {
          if (edge.pinId !== 'TRIG') continue
          if (edge.level) {
            trigRiseNs = edge.timeNs
          } else if (trigRiseNs !== null) {
            const trigUs = Number(edge.timeNs - trigRiseNs) / 1_000
            trigRiseNs = null
            if (trigUs >= 5) {
              const hit = inputs.world.raycast(ctx.position, ctx.forward, rangeMaxM, edge.timeNs)
              if (hit && hit.distanceM >= rangeMinM && hit.distanceM <= rangeMaxM) {
                lastDistanceM = hit.distanceM
                const echoNs = distanceToEchoPulseNs(hit.distanceM)
                lastEchoUs = Number(echoNs) / 1_000
                const riseAt = edge.timeNs + HCSR04_BURST_DELAY_NS
                pulses.push(
                  { pinId: 'ECHO', atNs: riseAt, level: true, mode: 'output_high' },
                  { pinId: 'ECHO', atNs: riseAt + echoNs, level: false, mode: 'output_low' },
                )
              } else {
                lastDistanceM = null
                lastEchoUs = 0
              }
            }
          }
        }

        return {
          pulses: pulses.length > 0 ? pulses : undefined,
          visual: {
            kind: 'sensor',
            readings: {
              powered: true,
              distanceM: lastDistanceM !== null ? Math.round(lastDistanceM * 1000) / 1000 : -1,
              echoUs: Math.round(lastEchoUs),
              inRange: lastDistanceM !== null,
            },
          },
        }
      },
      reset() {
        trigRiseNs = null
        lastDistanceM = null
        lastEchoUs = 0
      },
    }
  },
}
