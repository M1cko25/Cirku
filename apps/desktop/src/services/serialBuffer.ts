export type SerialLineEnding = 'none' | '\n' | '\r\n'

export const SERIAL_BAUD_RATES = [
  300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200,
] as const

export interface SerialOutputLine {
  readonly id: number
  readonly timeNs: bigint
  readonly timestamp: string
  readonly text: string
}

/** Format virtual simulation time in nanoseconds as `"MM:SS.mmm"` (e.g. `"00:12.480"`). */
export function formatSimTime(timeNs: bigint): string {
  const totalMs = timeNs > 0n ? Number(timeNs / 1_000_000n) : 0
  const minutes = Math.floor(totalMs / 60_000)
  const seconds = Math.floor((totalMs % 60_000) / 1000)
  const millis = totalMs % 1000
  const mm = String(minutes).padStart(2, '0')
  const ss = String(seconds).padStart(2, '0')
  const mmm = String(millis).padStart(3, '0')
  return `${mm}:${ss}.${mmm}`
}

/** Encode outgoing user text + selected line ending into UTF-8 bytes for `sendUart`. */
export function encodeSerialTx(text: string, lineEnding: SerialLineEnding): Uint8Array {
  const suffix = lineEnding === 'none' ? '' : lineEnding
  const payload = `${text}${suffix}`
  return new TextEncoder().encode(payload)
}

export class SerialLineBuffer {
  readonly #maxLines: number
  #lines: SerialOutputLine[] = []
  #pendingText = ''
  #pendingTimeNs: bigint | null = null
  #nextId = 1

  constructor(maxLines = 2000) {
    this.#maxLines = Math.max(10, maxLines)
  }

  /** Append raw UART TX bytes emitted at `timeNs` and return a snapshot of display lines. */
  pushBytes(bytes: Uint8Array, timeNs: bigint): readonly SerialOutputLine[] {
    if (bytes.length === 0) return this.getDisplayLines()
    const chunk = new TextDecoder('utf-8', { fatal: false }).decode(bytes)

    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i]!
      if (ch === '\r') continue
      if (ch === '\n') {
        const ts = this.#pendingTimeNs ?? timeNs
        this.#lines.push({
          id: this.#nextId++,
          timeNs: ts,
          timestamp: formatSimTime(ts),
          text: this.#pendingText,
        })
        if (this.#lines.length > this.#maxLines) {
          this.#lines.splice(0, this.#lines.length - this.#maxLines)
        }
        this.#pendingText = ''
        this.#pendingTimeNs = null
      } else {
        if (this.#pendingTimeNs === null) {
          this.#pendingTimeNs = timeNs
        }
        this.#pendingText += ch
      }
    }

    return this.getDisplayLines()
  }

  getDisplayLines(): SerialOutputLine[] {
    if (this.#pendingText.length === 0) {
      return [...this.#lines]
    }
    const ts = this.#pendingTimeNs ?? 0n
    return [
      ...this.#lines,
      {
        id: this.#nextId,
        timeNs: ts,
        timestamp: formatSimTime(ts),
        text: this.#pendingText,
      },
    ]
  }

  clear(): void {
    this.#lines = []
    this.#pendingText = ''
    this.#pendingTimeNs = null
  }
}
