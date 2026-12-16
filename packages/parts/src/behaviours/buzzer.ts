import type { PartBehaviourModule, PartBehaviourOutputs } from '../sdk'

function readNum(props: Readonly<Record<string, unknown>>, key: string, fallback: number): number {
  const v = props[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

const PASSIVE_SILENCE_TIMEOUT_NS = 60_000_000n // 60 ms without toggles -> silent

/**
 * Deterministic active and passive buzzer behaviour (Part SDK v1).
 * - `buzzer_active`: beeps at its internal oscillator frequency (`tone_hz`, default 2300 Hz)
 *   whenever `positive` is HIGH and `negative` is LOW.
 * - `buzzer_passive`: measures toggle/tone frequency on `positive` from sub-slice pin edges
 *   (e.g. Arduino `tone()`) or hardware PWM carrier frequency.
 */
export const buzzerBehaviour: PartBehaviourModule = {
  partIds: ['buzzer_active', 'buzzer_passive'],
  fidelity: 'behavioural',
  create(ctx) {
    const isActive =
      ctx.partId === 'buzzer_active' || String(ctx.properties.kind ?? '').toLowerCase() === 'active'
    const fixedToneHz = readNum(ctx.properties, 'tone_hz', 2300)

    let lastRiseNs: bigint | null = null
    let lastEdgeNs: bigint | null = null
    let measuredFreqHz = 0

    return {
      step(inputs): PartBehaviourOutputs {
        const pos = inputs.pins.positive
        const neg = inputs.pins.negative
        const grounded = neg ? neg.level === 'low' || neg.digital === false : false

        if (!grounded) {
          lastRiseNs = null
          lastEdgeNs = null
          measuredFreqHz = 0
          return {
            visual: { kind: 'buzzer', active: false, frequencyHz: 0, volume: 0 },
          }
        }

        if (isActive) {
          const drivenHigh = pos
            ? pos.digital === true || (pos.voltage !== null && pos.voltage >= 2.0)
            : false
          const duty = typeof pos?.pwmDuty === 'number' ? pos.pwmDuty : drivenHigh ? 1 : 0
          const sounding = drivenHigh && duty > 0.05
          return {
            visual: {
              kind: 'buzzer',
              active: sounding,
              frequencyHz: sounding ? fixedToneHz : 0,
              volume: sounding ? Math.min(1, duty) : 0,
            },
          }
        }

        // Passive buzzer: decode rising-edge period from pinEdges or PWM frequency
        for (const edge of inputs.pinEdges ?? []) {
          if (edge.pinId !== 'positive') continue
          lastEdgeNs = edge.timeNs
          if (edge.level) {
            if (lastRiseNs !== null) {
              const periodNs = edge.timeNs - lastRiseNs
              if (periodNs > 0n) {
                const freq = 1_000_000_000 / Number(periodNs)
                if (freq >= 20 && freq <= 20_000) {
                  measuredFreqHz = Math.round(freq * 10) / 10
                }
              }
            }
            lastRiseNs = edge.timeNs
          }
        }

        let active = false
        let frequencyHz = 0
        let volume = 0

        if (
          pos &&
          typeof pos.frequencyHz === 'number' &&
          pos.frequencyHz >= 20 &&
          pos.frequencyHz <= 20_000 &&
          typeof pos.pwmDuty === 'number' &&
          pos.pwmDuty > 0.01 &&
          pos.pwmDuty < 0.99
        ) {
          active = true
          frequencyHz = Math.round(pos.frequencyHz * 10) / 10
          volume = 1 - Math.abs(pos.pwmDuty - 0.5) * 2
        } else if (
          measuredFreqHz > 0 &&
          lastEdgeNs !== null &&
          inputs.timeNs - lastEdgeNs <= PASSIVE_SILENCE_TIMEOUT_NS
        ) {
          active = true
          frequencyHz = measuredFreqHz
          volume = 1
        } else {
          measuredFreqHz = 0
        }

        return {
          visual: {
            kind: 'buzzer',
            active,
            frequencyHz,
            volume: Math.min(1, Math.max(0, volume)),
          },
        }
      },
      reset() {
        lastRiseNs = null
        lastEdgeNs = null
        measuredFreqHz = 0
      },
    }
  },
}
