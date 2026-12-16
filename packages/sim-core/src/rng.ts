/** Seeded pseudo-random generator (mulberry32). Same seed, same sequence, on every platform. */
export interface Rng {
  /** Next float in [0, 1). */
  next(): number
  /** Next integer in [min, max] (both inclusive). */
  int(min: number, max: number): number
  /** Next integer in [0, maxExclusive). */
  nextInt(maxExclusive: number): number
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
    nextInt: (maxExclusive) => Math.floor(next() * Math.max(1, maxExclusive)),
  }
}

/**
 * Derive a deterministic 32-bit child seed from a base seed and an identifier string
 * (FNV-1a 32-bit). Lets each device own an independent, reproducible RNG stream.
 */
export function deriveSeed(baseSeed: number, key: string): number {
  let hash = (0x811c9dc5 ^ (baseSeed >>> 0)) >>> 0
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}
