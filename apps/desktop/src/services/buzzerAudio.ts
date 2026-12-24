import type { PartVisualState } from '@cirku/parts/sdk'

/** One sounding buzzer. */
export interface BuzzerTone {
  readonly id: string
  readonly frequencyHz: number
  /** `[0, 1]`. */
  readonly volume: number
}

/** The buzzers that sound right now, from the parts' visual states. */
export function buzzerTones(visuals: Readonly<Record<string, PartVisualState>>): BuzzerTone[] {
  const tones: BuzzerTone[] = []
  for (const [id, v] of Object.entries(visuals)) {
    if (v.kind === 'buzzer' && v.active && v.frequencyHz >= 20 && v.volume > 0) {
      tones.push({ id, frequencyHz: v.frequencyHz, volume: v.volume })
    }
  }
  return tones
}

interface Voice {
  readonly osc: OscillatorNode
  readonly gain: GainNode
  frequencyHz: number
}

/** Gain of one buzzer at full volume; shared out when several sound, so the sum never clips. */
const VOICE_GAIN = 0.12
const MAX_TOTAL_GAIN = 0.5

/**
 * Web Audio tones for the buzzers in the desktop webview, one voice per buzzer. Does nothing where
 * `AudioContext` is unavailable (headless Node, jsdom).
 */
export class BuzzerAudioController {
  #ctx: AudioContext | null = null
  readonly #voices = new Map<string, Voice>()

  /** Call from a click: phone browsers only let sound start from one (shared project page). */
  unlock(): void {
    if (typeof AudioContext === 'undefined') return
    try {
      this.#ctx ??= new AudioContext()
      void this.#ctx.resume().catch(() => {})
    } catch (err) {
      console.warn('Buzzer sound is not available', err)
    }
  }

  update(tones: readonly BuzzerTone[]): void {
    if (typeof AudioContext === 'undefined') return
    if (tones.length === 0) {
      this.silence()
      return
    }
    try {
      const ctx = (this.#ctx ??= new AudioContext())
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
      const sounding = new Set(tones.map((t) => t.id))
      for (const [id, voice] of this.#voices) {
        if (!sounding.has(id)) voice.gain.gain.setValueAtTime(0, ctx.currentTime)
      }
      const perVoice = Math.min(VOICE_GAIN, MAX_TOTAL_GAIN / tones.length)
      for (const tone of tones) {
        const frequencyHz = Math.min(20_000, Math.max(20, tone.frequencyHz))
        const voice = this.#voices.get(tone.id) ?? this.#addVoice(ctx, tone.id)
        if (Math.abs(voice.frequencyHz - frequencyHz) > 0.5) {
          voice.osc.frequency.setValueAtTime(frequencyHz, ctx.currentTime)
          voice.frequencyHz = frequencyHz
        }
        voice.gain.gain.setValueAtTime(Math.min(1, tone.volume) * perVoice, ctx.currentTime)
      }
    } catch (err) {
      console.warn('Buzzer sound is not available', err)
    }
  }

  silence(): void {
    if (!this.#ctx) return
    for (const { gain } of this.#voices.values()) {
      gain.gain.setValueAtTime(0, this.#ctx.currentTime)
    }
  }

  #addVoice(ctx: AudioContext, id: string): Voice {
    const gain = ctx.createGain()
    gain.gain.value = 0
    gain.connect(ctx.destination)
    const osc = ctx.createOscillator()
    osc.type = 'square'
    osc.connect(gain)
    osc.start()
    const voice: Voice = { osc, gain, frequencyHz: 0 }
    this.#voices.set(id, voice)
    return voice
  }
}
