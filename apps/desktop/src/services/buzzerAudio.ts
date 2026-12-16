/**
 * Optional lightweight Web Audio tone controller for active/passive buzzers in the desktop webview.
 * Safely no-ops in headless Node / jsdom environments where `AudioContext` is unavailable.
 */
export class BuzzerAudioController {
  #ctx: AudioContext | null = null
  #osc: OscillatorNode | null = null
  #gain: GainNode | null = null
  #activeFreqHz = 0

  update(active: boolean, frequencyHz: number, volume = 1): void {
    if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return
    const clampedFreq = Math.min(20_000, Math.max(20, frequencyHz))
    const clampedGain = active && frequencyHz >= 20 ? Math.min(1, Math.max(0, volume)) * 0.06 : 0

    if (clampedGain <= 0.0001) {
      this.silence()
      return
    }

    try {
      if (!this.#ctx) {
        this.#ctx = new AudioContext()
      }
      if (this.#ctx.state === 'suspended') {
        void this.#ctx.resume()
      }
      if (!this.#osc || !this.#gain) {
        this.#gain = this.#ctx.createGain()
        this.#gain.gain.value = clampedGain
        this.#gain.connect(this.#ctx.destination)

        this.#osc = this.#ctx.createOscillator()
        this.#osc.type = 'square'
        this.#osc.frequency.value = clampedFreq
        this.#osc.connect(this.#gain)
        this.#osc.start()
        this.#activeFreqHz = clampedFreq
      } else {
        if (Math.abs(this.#activeFreqHz - clampedFreq) > 0.5) {
          this.#osc.frequency.setValueAtTime(clampedFreq, this.#ctx.currentTime)
          this.#activeFreqHz = clampedFreq
        }
        this.#gain.gain.setValueAtTime(clampedGain, this.#ctx.currentTime)
      }
    } catch {
      // Ignore Web Audio autoplay/policy errors in restricted environments
    }
  }

  silence(): void {
    if (this.#gain && this.#ctx) {
      try {
        this.#gain.gain.setValueAtTime(0, this.#ctx.currentTime)
      } catch {
        // Ignore
      }
    }
  }

  dispose(): void {
    try {
      this.#osc?.stop()
      this.#osc?.disconnect()
      this.#gain?.disconnect()
      void this.#ctx?.close()
    } catch {
      // Ignore
    }
    this.#osc = null
    this.#gain = null
    this.#ctx = null
    this.#activeFreqHz = 0
  }
}
