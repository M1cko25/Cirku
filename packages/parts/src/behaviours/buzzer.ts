import type { PartBehaviourModule, PartBehaviourOutputs, PinElectricalState } from '../sdk'
import { pinDrive, readNumber } from './electrical'

const SILENCE_TIMEOUT_NS = 60_000_000n // 60 ms without toggles -> silent
const MIN_AUDIBLE_HZ = 20
const MAX_AUDIBLE_HZ = 20_000
/** Lowest supply that makes a buzzer sound, and the highest level that still counts as ground. */
const MIN_SUPPLY_V = 2
const MAX_GROUND_V = 0.5
/** A larger resistor in series leaves too little current to hear anything. */
const MAX_SERIES_OHM = 1000

type Terminal = 'positive' | 'negative'

/** Frequency of the level changes on one terminal, measured from rising edge to rising edge. */
class ToneMeter {
  #lastRiseNs: bigint | null = null
  #lastEdgeNs: bigint | null = null
  #freqHz = 0

  edge(timeNs: bigint, level: boolean): void {
    this.#lastEdgeNs = timeNs
    if (!level) return
    if (this.#lastRiseNs !== null && timeNs > this.#lastRiseNs) {
      const freq = 1_000_000_000 / Number(timeNs - this.#lastRiseNs)
      if (freq >= MIN_AUDIBLE_HZ && freq <= MAX_AUDIBLE_HZ) this.#freqHz = round1(freq)
    }
    this.#lastRiseNs = timeNs
  }

  /** The tone at `nowNs`, 0 when the terminal is steady. */
  read(nowNs: bigint): number {
    if (this.#lastEdgeNs === null || nowNs - this.#lastEdgeNs > SILENCE_TIMEOUT_NS) {
      this.#freqHz = 0
    }
    return this.#freqHz
  }

  reset(): void {
    this.#lastRiseNs = null
    this.#lastEdgeNs = null
    this.#freqHz = 0
  }
}

function round1(hz: number): number {
  return Math.round(hz * 10) / 10
}

function hasSupply(pin: PinElectricalState | undefined): boolean {
  const d = pinDrive(pin)
  return d !== null && d.voltage >= MIN_SUPPLY_V && d.resistanceOhm <= MAX_SERIES_OHM
}

function hasGround(pin: PinElectricalState | undefined): boolean {
  const d = pinDrive(pin)
  return d !== null && d.voltage < MAX_GROUND_V && d.resistanceOhm <= MAX_SERIES_OHM
}

/** Hardware PWM or `tone()` on a pin, when it is audible. */
function pwmTone(pin: PinElectricalState | undefined): { hz: number; volume: number } | null {
  const hz = pin?.frequencyHz
  const duty = pin?.pwmDuty
  if (hz === undefined || duty === undefined) return null
  if (hz < MIN_AUDIBLE_HZ || hz > MAX_AUDIBLE_HZ || duty <= 0.01 || duty >= 0.99) return null
  return { hz: round1(hz), volume: 1 - Math.abs(duty - 0.5) * 2 }
}

/**
 * Deterministic active and passive buzzer behaviour (Part SDK v1).
 * - `buzzer_active`: beeps at its internal oscillator frequency (`tone_hz`, default 2300 Hz)
 *   whenever there is a supply across it.
 * - `buzzer_passive`: sounds the frequency that switches either terminal (`tone()`, PWM or a sketch
 *   toggling the pin) while the other terminal is held at the supply or at ground.
 *
 * Either terminal may be the switched one: a pin on `positive`, or a transistor that pulls
 * `negative` to ground. The part bridge passes on what a pin does through a series resistor or a
 * transistor (`pinEdges`, `frequencyHz`).
 */
export const buzzerBehaviour: PartBehaviourModule = {
  partIds: ['buzzer_active', 'buzzer_passive'],
  fidelity: 'behavioural',
  create(ctx) {
    const isActive =
      ctx.partId === 'buzzer_active' || String(ctx.properties.kind ?? '').toLowerCase() === 'active'
    const fixedToneHz = readNumber(ctx.properties, 'tone_hz', 2300)
    const meters: Record<Terminal, ToneMeter> = {
      positive: new ToneMeter(),
      negative: new ToneMeter(),
    }

    const sound = (frequencyHz: number, volume: number): PartBehaviourOutputs => {
      const active = frequencyHz > 0 && volume > 0
      return {
        visual: {
          kind: 'buzzer',
          active,
          frequencyHz: active ? frequencyHz : 0,
          volume: active ? Math.min(1, volume) : 0,
        },
      }
    }

    return {
      step(inputs): PartBehaviourOutputs {
        const { positive, negative } = inputs.pins
        for (const edge of inputs.pinEdges ?? []) {
          if (edge.pinId === 'positive' || edge.pinId === 'negative') {
            meters[edge.pinId].edge(edge.timeNs, edge.level)
          }
        }
        const toggledHz = {
          positive: meters.positive.read(inputs.timeNs),
          negative: meters.negative.read(inputs.timeNs),
        }
        const supplied = hasSupply(positive)
        const grounded = hasGround(negative)

        if (isActive) {
          if (supplied && grounded) {
            const duty = Math.min(positive?.pwmDuty ?? 1, negative?.pwmDuty ?? 1)
            return sound(duty > 0.05 ? fixedToneHz : 0, duty)
          }
          const switched =
            (grounded && toggledHz.positive > 0) || (supplied && toggledHz.negative > 0)
          return sound(switched ? fixedToneHz : 0, 1)
        }

        if (grounded) {
          const pwm = pwmTone(positive)
          if (pwm) return sound(pwm.hz, pwm.volume)
          if (toggledHz.positive > 0) return sound(toggledHz.positive, 1)
        }
        if (supplied) {
          const pwm = pwmTone(negative)
          if (pwm) return sound(pwm.hz, pwm.volume)
          if (toggledHz.negative > 0) return sound(toggledHz.negative, 1)
        }
        return sound(0, 0)
      },
      reset() {
        meters.positive.reset()
        meters.negative.reset()
      },
    }
  },
}
