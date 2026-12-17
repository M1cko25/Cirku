import { describe, expect, it } from 'vitest'
import { Mesh, type Material, type Object3D } from 'three'
import {
  createNetworkOverlayGroup,
  rangeForRssi,
  ROOM_OUTSIDE_OPACITY,
  roomFadeFactor,
  signalColor,
} from './networkVisuals'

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

  it('fades rings outside the room and keeps them full inside', () => {
    const room = { minX: -2, maxX: 2, minZ: -1.5, maxZ: 1.5 }
    expect(roomFadeFactor(0, 0, room)).toBe(1)
    expect(roomFadeFactor(2, 1.5, room)).toBe(1)
    expect(roomFadeFactor(2.25, 0, room)).toBeGreaterThan(ROOM_OUTSIDE_OPACITY)
    expect(roomFadeFactor(2.25, 0, room)).toBeLessThan(1)
    expect(roomFadeFactor(10, 0, room)).toBeCloseTo(ROOM_OUTSIDE_OPACITY)
    expect(roomFadeFactor(10, 0, null)).toBe(1)

    const materials = (g: Object3D) => {
      const out: Material[] = []
      g.traverse((o) => {
        if (o instanceof Mesh) out.push(o.material as Material)
      })
      return out
    }
    const router = {
      id: 'a',
      position: [0, 1, 0] as const,
      txPowerDbm: 20,
      selected: true,
      enabled: true,
    }
    const faded = createNetworkOverlayGroup({ routers: [router], links: [], roomBounds: room })
    expect(materials(faded).every((m) => m.userData.roomFade === room)).toBe(true)
    const plain = createNetworkOverlayGroup({ routers: [router], links: [] })
    expect(materials(plain).some((m) => m.userData.roomFade)).toBe(false)
  })
})
