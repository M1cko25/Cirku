import { describe, expect, it } from 'vitest'
import { encodeSerialTx, formatSimTime, SerialLineBuffer } from './serialBuffer'

describe('serialBuffer', () => {
  it('formats virtual timestamps in MM:SS.mmm', () => {
    expect(formatSimTime(0n)).toBe('00:00.000')
    expect(formatSimTime(5_012_000_000n)).toBe('00:05.012')
    expect(formatSimTime(72_480_000_000n)).toBe('01:12.480')
  })

  it('buffers incoming UART bytes into timestamped lines and handles CRLF + partial lines', () => {
    const buf = new SerialLineBuffer(5)
    const enc = new TextEncoder()

    let lines = buf.pushBytes(enc.encode('Temp: 24'), 5_012_000_000n)
    expect(lines).toHaveLength(1)
    expect(lines[0]!.timestamp).toBe('00:05.012')
    expect(lines[0]!.text).toBe('Temp: 24')

    lines = buf.pushBytes(enc.encode('.6 C\r\nNext'), 5_013_000_000n)
    expect(lines).toHaveLength(2)
    expect(lines[0]!.text).toBe('Temp: 24.6 C')
    expect(lines[0]!.timestamp).toBe('00:05.012')
    expect(lines[1]!.text).toBe('Next')
    expect(lines[1]!.timestamp).toBe('00:05.013')

    buf.clear()
    expect(buf.getDisplayLines()).toEqual([])
  })

  it('caps line history at maxLines', () => {
    const buf = new SerialLineBuffer(10)
    const enc = new TextEncoder()
    for (let i = 0; i < 15; i++) {
      buf.pushBytes(enc.encode(`line ${i}\n`), BigInt(i) * 1_000_000n)
    }
    const lines = buf.getDisplayLines()
    expect(lines).toHaveLength(10)
    expect(lines[0]!.text).toBe('line 5')
    expect(lines[9]!.text).toBe('line 14')
  })

  it('encodes outgoing TX payloads with the chosen line ending', () => {
    const dec = new TextDecoder()
    expect(dec.decode(encodeSerialTx('hello', 'none'))).toBe('hello')
    expect(dec.decode(encodeSerialTx('hello', '\n'))).toBe('hello\n')
    expect(dec.decode(encodeSerialTx('hello', '\r\n'))).toBe('hello\r\n')
  })
})
