/** Seeded pseudo-random generator (mulberry32). Same seed, same sequence, on every platform. */
export interface Rng {
  /** Next float in [0, 1). */
  next(): number
  /** Next integer in [min, max] (both inclusive). */
  int(min: number, max: number): number
}

export function createRng(seed: number): Rng {
  let state = seed >>> 0
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
  }
}
