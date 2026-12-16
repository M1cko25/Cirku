export interface PlotSample {
  readonly timeMs: number
  readonly values: readonly number[]
}

export interface PlotSeriesMeta {
  readonly index: number
  readonly label: string
  readonly color: string
}

export const PLOTTER_SERIES_COLORS = [
  '#e0501f',
  '#2563eb',
  '#16a34a',
  '#d97706',
  '#9333ea',
  '#0891b2',
] as const

export interface ParsedPlotLine {
  readonly labels: readonly (string | null)[]
  readonly values: readonly number[]
}

/**
 * Parse a numeric serial line emitted by an Arduino sketch for the Serial Plotter (2.7).
 * Supports comma-, space-, or tab-separated numbers, with optional `label:value` or `label=value`
 * prefixes (standard Arduino Serial Plotter syntax). Returns `null` if no valid numbers are found.
 */
export function parsePlotterLine(text: string): ParsedPlotLine | null {
  const trimmed = text.trim()
  if (!trimmed) return null

  const tokens = trimmed.split(/[\s,]+/).filter(Boolean)
  if (tokens.length === 0) return null

  const labels: (string | null)[] = []
  const values: number[] = []

  for (const token of tokens) {
    // Support `Label:24.6` or `Label=24.6`
    const kvMatch = /^([A-Za-z_][\w.-]*)[:=]([-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)$/.exec(token)
    if (kvMatch) {
      const num = Number(kvMatch[2]!)
      if (Number.isFinite(num)) {
        labels.push(kvMatch[1]!)
        values.push(num)
      }
      continue
    }

    // Plain numeric token
    if (/^[-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?$/.test(token)) {
      const num = Number(token)
      if (Number.isFinite(num)) {
        labels.push(null)
        values.push(num)
      }
    }
  }

  if (values.length === 0) return null
  return { labels, values }
}

export interface PlotterSnapshot {
  readonly series: readonly PlotSeriesMeta[]
  readonly samples: readonly PlotSample[]
  readonly minVal: number
  readonly maxVal: number
  readonly minTimeMs: number
  readonly maxTimeMs: number
}

/** Sliding-window numeric time-series buffer for the Serial Plotter. */
export class SerialPlotterBuffer {
  readonly #maxSamples: number
  #samples: PlotSample[] = []
  #labels: string[] = []

  constructor(maxSamples = 200) {
    this.#maxSamples = Math.max(10, maxSamples)
  }

  pushLine(text: string, timeNs: bigint): boolean {
    const parsed = parsePlotterLine(text)
    if (!parsed) return false

    const timeMs = Number(timeNs) / 1_000_000
    parsed.labels.forEach((lbl, idx) => {
      if (lbl) {
        this.#labels[idx] = lbl
      } else if (!this.#labels[idx]) {
        this.#labels[idx] = `Channel ${idx + 1}`
      }
    })

    this.#samples.push({ timeMs, values: parsed.values })
    if (this.#samples.length > this.#maxSamples) {
      this.#samples.splice(0, this.#samples.length - this.#maxSamples)
    }
    return true
  }

  getSnapshot(): PlotterSnapshot {
    const maxSeries = this.#samples.reduce((m, s) => Math.max(m, s.values.length), 0)
    const series: PlotSeriesMeta[] = []
    for (let i = 0; i < maxSeries; i++) {
      series.push({
        index: i,
        label: this.#labels[i] ?? `Channel ${i + 1}`,
        color: PLOTTER_SERIES_COLORS[i % PLOTTER_SERIES_COLORS.length]!,
      })
    }

    if (this.#samples.length === 0) {
      return {
        series,
        samples: [],
        minVal: 0,
        maxVal: 100,
        minTimeMs: 0,
        maxTimeMs: 1000,
      }
    }

    let minVal = Number.POSITIVE_INFINITY
    let maxVal = Number.NEGATIVE_INFINITY
    for (const sample of this.#samples) {
      for (const v of sample.values) {
        if (v < minVal) minVal = v
        if (v > maxVal) maxVal = v
      }
    }
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
      minVal = 0
      maxVal = 100
    } else if (Math.abs(maxVal - minVal) < 1e-6) {
      const pad = Math.max(1, Math.abs(minVal) * 0.1)
      minVal -= pad
      maxVal += pad
    } else {
      const span = maxVal - minVal
      minVal -= span * 0.08
      maxVal += span * 0.08
    }

    const minTimeMs = this.#samples[0]!.timeMs
    const maxTimeMs = Math.max(minTimeMs + 1, this.#samples[this.#samples.length - 1]!.timeMs)

    return {
      series,
      samples: [...this.#samples],
      minVal,
      maxVal,
      minTimeMs,
      maxTimeMs,
    }
  }

  clear(): void {
    this.#samples = []
    this.#labels = []
  }
}
