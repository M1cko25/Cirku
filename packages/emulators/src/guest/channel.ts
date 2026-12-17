/**
 * Lockstep channel between the sim worker (host) and one guest runtime in its own worker
 * (Pyodide for a Raspberry Pi, a WASM sketch for the ESP32 HAL; ADR-045).
 *
 * The guest runs only between a host reply and its next request, so at any moment exactly one
 * side runs. Every request is a "system call" (GPIO, sleep, MQTT, ...) that the host answers at a
 * definite simulated time, so a guest's whole run is a deterministic function of the replies.
 *
 * Layout of the SharedArrayBuffer: Int32 [0] = whose turn it is, Int32 [1] = message length in
 * bytes, then the message (UTF-8 JSON). Both sides block with `Atomics.wait`, which is allowed in
 * workers (and on Node's main thread, where headless tests run the host).
 */

export const GUEST_CHANNEL_BYTES = 1 << 20
const HEADER_BYTES = 16
const TURN = 0
const LENGTH = 1
/** The guest is running (or about to send a request). */
export const TURN_GUEST = 0
/** A request is waiting for the host. */
export const TURN_HOST = 1

export type GuestMessage = Record<string, unknown>

/**
 * Before blocking in `Atomics.wait`, spin on the flag for a while: waking a blocked thread costs
 * ~100 µs or more on Windows. The host spins briefly (a guest answers within microseconds); a
 * guest spins longer, since its next reply usually comes at the start of the next slice, after the
 * other boards ran. A paced (real-time) simulation leaves the guests blocked, not spinning.
 */
const HOST_SPIN_MS = 0.2
const GUEST_SPIN_MS = 2

function spinWhile(i32: Int32Array, value: number, ms: number): boolean {
  const end = performance.now() + ms
  for (;;) {
    for (let i = 0; i < 256; i++) if (Atomics.load(i32, TURN) !== value) return true
    if (performance.now() >= end) return false
  }
}

export function createGuestChannelBuffer(bytes = GUEST_CHANNEL_BYTES): SharedArrayBuffer {
  return new SharedArrayBuffer(bytes)
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function write(sab: SharedArrayBuffer, msg: GuestMessage): void {
  const data = encoder.encode(JSON.stringify(msg))
  const capacity = sab.byteLength - HEADER_BYTES
  if (data.length > capacity) {
    throw new RangeError(`Guest message too large (${data.length} > ${capacity} bytes)`)
  }
  new Uint8Array(sab, HEADER_BYTES, data.length).set(data)
  new Int32Array(sab, 0, 4)[LENGTH] = data.length
}

function read(sab: SharedArrayBuffer): GuestMessage {
  const length = new Int32Array(sab, 0, 4)[LENGTH]!
  // TextDecoder refuses views on shared memory, so copy out first.
  const bytes = new Uint8Array(length)
  bytes.set(new Uint8Array(sab, HEADER_BYTES, length))
  return JSON.parse(decoder.decode(bytes)) as GuestMessage
}

/** Guest side: each `call` blocks until the host replies. */
export class GuestChannelClient {
  readonly #sab: SharedArrayBuffer
  readonly #i32: Int32Array

  constructor(sab: SharedArrayBuffer) {
    this.#sab = sab
    this.#i32 = new Int32Array(sab, 0, 4)
  }

  call(request: GuestMessage): GuestMessage {
    write(this.#sab, request)
    Atomics.store(this.#i32, TURN, TURN_HOST)
    Atomics.notify(this.#i32, TURN)
    if (!spinWhile(this.#i32, TURN_HOST, GUEST_SPIN_MS)) {
      while (Atomics.load(this.#i32, TURN) === TURN_HOST) Atomics.wait(this.#i32, TURN, TURN_HOST)
    }
    const reply = read(this.#sab)
    if (typeof reply.error === 'string' && reply.fatal === true) throw new Error(reply.error)
    return reply
  }

  /** Last message, sent without waiting for an answer (the guest is about to stop). */
  post(request: GuestMessage): void {
    write(this.#sab, request)
    Atomics.store(this.#i32, TURN, TURN_HOST)
    Atomics.notify(this.#i32, TURN)
  }
}

/** Host side: wait for the guest's next request, then answer it. */
export class GuestChannelHost {
  readonly #sab: SharedArrayBuffer
  readonly #i32: Int32Array

  constructor(sab: SharedArrayBuffer) {
    this.#sab = sab
    this.#i32 = new Int32Array(sab, 0, 4)
  }

  get sab(): SharedArrayBuffer {
    return this.#sab
  }

  /** The guest's request, or `null` if it sent none within `timeoutMs` of wall time. */
  waitRequest(timeoutMs: number): GuestMessage | null {
    if (spinWhile(this.#i32, TURN_GUEST, HOST_SPIN_MS)) return read(this.#sab)
    const deadline = Date.now() + timeoutMs
    while (Atomics.load(this.#i32, TURN) !== TURN_HOST) {
      const left = deadline - Date.now()
      if (left <= 0) return null
      Atomics.wait(this.#i32, TURN, TURN_GUEST, left)
    }
    return read(this.#sab)
  }

  /**
   * Like `waitRequest`, but yields to the event loop while it waits. A browser cannot start a
   * worker created by a thread that is blocked in `Atomics.wait`, so the first request (the boot)
   * must be awaited this way. Resolves `false` after `timeoutMs` of wall time.
   */
  async waitRequestAsync(timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs
    const waitAsync = (
      Atomics as unknown as {
        waitAsync?: (
          a: Int32Array,
          i: number,
          v: number,
          t: number,
        ) => { async: boolean; value: unknown }
      }
    ).waitAsync
    while (Atomics.load(this.#i32, TURN) !== TURN_HOST) {
      const left = deadline - Date.now()
      if (left <= 0) return false
      if (waitAsync) {
        const result = waitAsync(this.#i32, TURN, TURN_GUEST, left)
        if (result.async) await result.value
      } else {
        await new Promise((resolve) => setTimeout(resolve, Math.min(left, 5)))
      }
    }
    return true
  }

  reply(message: GuestMessage): void {
    write(this.#sab, message)
    Atomics.store(this.#i32, TURN, TURN_GUEST)
    Atomics.notify(this.#i32, TURN)
  }
}
