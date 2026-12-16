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
  const vccOk = vcc ? (vcc.voltage !== null ? vcc.voltage >= 3.5 : vcc.digital === true) : false
  const gndOk = gnd ? gnd.level === 'low' || gnd.digital === false : false
  return vccOk && gndOk
}

/** Map a servo control pulse width (µs) linearly into target angle `[0, rangeDeg]`. */
export function pulseUsToServoAngleDeg(
  pulseUs: number,
  minPulseUs = 500,
  maxPulseUs = 2400,
  rangeDeg = 180,
): number {
  if (!Number.isFinite(pulseUs) || maxPulseUs <= minPulseUs) return 0
  const t = clamp((pulseUs - minPulseUs) / (maxPulseUs - minPulseUs), 0, 1)
  return t * rangeDeg
}

/**
 * Deterministic hobby servo (SG90) behaviour (Part SDK v1).
 * Decodes 50 Hz servo control pulses (typically 500–2400 µs or 1000–2000 µs) from `SIG`
 * pin transitions or hardware PWM duty/frequency and slews the horn angle smoothly at
 * `speed_s_per_60deg`.
 */
export const servoBehaviour: PartBehaviourModule = {
  partIds: ['servo_sg90'],
  fidelity: 'behavioural',
  create(ctx) {
    const minPulseUs = readNum(ctx.properties, 'min_pulse_us', 500)
    const maxPulseUs = readNum(ctx.properties, 'max_pulse_us', 2400)
    const rangeDeg = Math.max(1, readNum(ctx.properties, 'range_deg', 180))
    const speedSPer60 = Math.max(0, readNum(ctx.properties, 'speed_s_per_60deg', 0.1))
    const maxDegPerSec = speedSPer60 > 0 ? 60 / speedSPer60 : Number.POSITIVE_INFINITY

    let riseNs: bigint | null = null
    let targetAngleDeg = rangeDeg / 2
    let currentAngleDeg = rangeDeg / 2

    return {
      step(inputs): PartBehaviourOutputs {
        const powered = isPowered(inputs.pins.VCC, inputs.pins.GND)
        if (!powered) {
          riseNs = null
          return {
            visual: { kind: 'servo', angleDeg: Math.round(currentAngleDeg * 100) / 100 },
          }
        }

        // 1. Decode exact pulse widths from sub-slice SIG edges (e.g. Arduino Servo.h Timer1 ISR)
        for (const edge of inputs.pinEdges ?? []) {
          if (edge.pinId !== 'SIG') continue
          if (edge.level) {
            riseNs = edge.timeNs
          } else if (riseNs !== null) {
            const pulseUs = Number(edge.timeNs - riseNs) / 1_000
            riseNs = null
            if (pulseUs >= 300 && pulseUs <= 3000) {
              targetAngleDeg = pulseUsToServoAngleDeg(pulseUs, minPulseUs, maxPulseUs, rangeDeg)
            }
          }
        }

        // 2. Fallback: decode hardware PWM carrier if configured around 40–65 Hz
        const sigPin = inputs.pins.SIG
        if (
          sigPin &&
          typeof sigPin.pwmDuty === 'number' &&
          typeof sigPin.frequencyHz === 'number' &&
          sigPin.frequencyHz >= 40 &&
          sigPin.frequencyHz <= 65 &&
          sigPin.pwmDuty > 0
        ) {
          const pulseUs = (sigPin.pwmDuty / sigPin.frequencyHz) * 1_000_000
          if (pulseUs >= 300 && pulseUs <= 3000) {
            targetAngleDeg = pulseUsToServoAngleDeg(pulseUs, minPulseUs, maxPulseUs, rangeDeg)
          }
        }

        // 3. Slew current angle toward target angle deterministically over dtNs
        const dtSec = Math.max(0, Number(inputs.dtNs) / 1_000_000_000)
        if (!Number.isFinite(maxDegPerSec) || dtSec === 0) {
          if (!Number.isFinite(maxDegPerSec)) currentAngleDeg = targetAngleDeg
        } else {
          const maxStep = maxDegPerSec * dtSec
          const delta = targetAngleDeg - currentAngleDeg
          if (Math.abs(delta) <= maxStep) {
            currentAngleDeg = targetAngleDeg
          } else {
            currentAngleDeg += Math.sign(delta) * maxStep
          }
        }

        return {
          visual: {
            kind: 'servo',
            angleDeg: Math.round(currentAngleDeg * 100) / 100,
          },
        }
      },
      reset() {
        riseNs = null
        targetAngleDeg = rangeDeg / 2
        currentAngleDeg = rangeDeg / 2
      },
    }
  },
}
