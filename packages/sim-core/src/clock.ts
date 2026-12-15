/** Virtual simulation clock in nanoseconds. Never reads wall time. */
export class VirtualClock {
  #nowNs = 0n

  get nowNs(): bigint {
    return this.#nowNs
  }

  advance(ns: bigint): void {
    if (ns < 0n) throw new RangeError('Cannot move the clock backwards')
    this.#nowNs += ns
  }

  reset(): void {
    this.#nowNs = 0n
  }
}
