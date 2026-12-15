import { describe, expect, it } from 'vitest'
import { VirtualClock, createRng } from './index'

describe('createRng', () => {
  it('gives the same sequence for the same seed', () => {
    const a = createRng(42)
    const b = createRng(42)
    const seqA = Array.from({ length: 5 }, () => a.next())
    const seqB = Array.from({ length: 5 }, () => b.next())
    expect(seqA).toEqual(seqB)
    expect(seqA.every((n) => n >= 0 && n < 1)).toBe(true)
  })

  it('keeps int() inside its bounds', () => {
    const rng = createRng(7)
    for (let i = 0; i < 1000; i++) {
      const n = rng.int(1, 6)
      expect(n).toBeGreaterThanOrEqual(1)
      expect(n).toBeLessThanOrEqual(6)
    }
  })
})

describe('VirtualClock', () => {
  it('advances and refuses to go backwards', () => {
    const clock = new VirtualClock()
    clock.advance(1_000n)
    expect(clock.nowNs).toBe(1_000n)
    expect(() => clock.advance(-1n)).toThrow(RangeError)
  })
})
