import { describe, expect, it } from 'vitest'
import { parsePlotterLine, SerialPlotterBuffer } from './serialPlotter'

describe('serialPlotter', () => {
  it('parses comma-, space-, and label-prefixed numeric serial lines', () => {
    expect(parsePlotterLine('24.6, 51')).toEqual({
      labels: [null, null],
      values: [24.6, 51],
    })
    expect(parsePlotterLine('Temp:24.6 Hum:51')).toEqual({
      labels: ['Temp', 'Hum'],
      values: [24.6, 51],
    })
    expect(parsePlotterLine('100 250 -42.5')).toEqual({
      labels: [null, null, null],
      values: [100, 250, -42.5],
    })
    expect(parsePlotterLine('hello world')).toBeNull()
  })

  it('tracks multi-channel samples, auto-scales Y bounds, and caps window size', () => {
    const buf = new SerialPlotterBuffer(10)
    for (let i = 0; i < 14; i++) {
      expect(buf.pushLine(`A:${i * 10} B:${100 - i * 5}`, BigInt(i) * 100_000_000n)).toBe(true)
    }
    const snap = buf.getSnapshot()
    expect(snap.samples).toHaveLength(10)
    expect(snap.series.map((s) => s.label)).toEqual(['A', 'B'])
    expect(snap.minVal).toBeLessThan(35)
    expect(snap.maxVal).toBeGreaterThan(130)

    buf.clear()
    expect(buf.getSnapshot().samples).toEqual([])
  })
})
