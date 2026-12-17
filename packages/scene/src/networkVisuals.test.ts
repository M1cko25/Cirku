import { describe, expect, it } from 'vitest'
import { createNetworkOverlayGroup, rangeForRssi, signalColor } from './networkVisuals'

describe('network overlay', () => {
  it('range matches the sim-core radio model', () => {
    // 20 dBm - 55 dB - 30·log10(d) = -67 dBm  →  d = 10^(32/30) ≈ 11.7 m
    expect(rangeForRssi(20, -67)).toBeCloseTo(11.66, 1)
  })

  it('colours signal green → yellow → red', () => {
    expect(signalColor(-50)).toBe('#22c55e')
    expect(signalColor(-70)).toBe('#eab308')
    expect(signalColor(-95)).toBe('#ef4444')
  })

  it('draws rings only for the selected router and one line per link', () => {
    const g = createNetworkOverlayGroup({
      routers: [
        { id: 'a', position: [0, 1, 0], txPowerDbm: 20, selected: true, enabled: true },
        { id: 'b', position: [3, 1, 0], txPowerDbm: 20, selected: false, enabled: true },
      ],
      links: [{ from: [0, 1, 0], to: [1, 0.8, 1], rssiDbm: -50 }],
    })
    expect(g.children).toHaveLength(3)
  })
})
