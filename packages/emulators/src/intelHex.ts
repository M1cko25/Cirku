/**
 * Strict Intel HEX (IHEX8 / IHEX32) parser and encoder for AVR flash images.
 * Supports record types 00 (Data), 01 (EOF), 02 (Extended Segment Address),
 * 03 (Start Segment Address), 04 (Extended Linear Address), and 05 (Start Linear Address).
 */

export class IntelHexError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'IntelHexError'
  }
}

function parseHexByte(hex: string, offset: number, lineNum: number): number {
  const slice = hex.slice(offset, offset + 2)
  if (slice.length !== 2 || !/^[0-9a-fA-F]{2}$/.test(slice)) {
    throw new IntelHexError(`Invalid hex byte "${slice}" on line ${lineNum}`)
  }
  return parseInt(slice, 16)
}

/**
 * Parse an Intel HEX string into `target` byte buffer.
 * Returns the highest byte address written + 1 (i.e. loaded byte length).
 */
export function parseIntelHexInto(hexText: string, target: Uint8Array): number {
  let segmentBase = 0
  let linearBase = 0
  let maxEnd = 0
  let sawEof = false

  const lines = hexText.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1
    const raw = lines[i]?.trim() ?? ''
    if (raw.length === 0) continue

    if (!raw.startsWith(':')) {
      throw new IntelHexError(`Expected ":" at start of line ${lineNum}`)
    }
    if (raw.length < 11) {
      throw new IntelHexError(`Record too short on line ${lineNum}`)
    }

    const byteCount = parseHexByte(raw, 1, lineNum)
    const expectedLen = 1 + (4 + byteCount + 1) * 2
    if (raw.length !== expectedLen) {
      throw new IntelHexError(
        `Record length mismatch on line ${lineNum}: expected ${expectedLen} chars, got ${raw.length}`,
      )
    }

    const addrHi = parseHexByte(raw, 3, lineNum)
    const addrLo = parseHexByte(raw, 5, lineNum)
    const recordType = parseHexByte(raw, 7, lineNum)
    const address = (addrHi << 8) | addrLo

    let sum = byteCount + addrHi + addrLo + recordType
    const data = new Uint8Array(byteCount)
    for (let b = 0; b < byteCount; b++) {
      const value = parseHexByte(raw, 9 + b * 2, lineNum)
      data[b] = value
      sum += value
    }
    const checksum = parseHexByte(raw, 9 + byteCount * 2, lineNum)
    if (((sum + checksum) & 0xff) !== 0) {
      throw new IntelHexError(`Checksum mismatch on line ${lineNum}`)
    }

    switch (recordType) {
      case 0x00: {
        const base = linearBase + segmentBase + address
        if (base + byteCount > target.length) {
          throw new IntelHexError(
            `Data at 0x${base.toString(16)}..0x${(base + byteCount).toString(16)} exceeds flash size ${target.length} bytes (line ${lineNum})`,
          )
        }
        target.set(data, base)
        if (base + byteCount > maxEnd) {
          maxEnd = base + byteCount
        }
        break
      }
      case 0x01:
        sawEof = true
        return maxEnd
      case 0x02:
        if (byteCount !== 2) {
          throw new IntelHexError(`Extended segment address must be 2 bytes (line ${lineNum})`)
        }
        segmentBase = ((data[0]! << 8) | data[1]!) << 4
        break
      case 0x03:
        // Start segment address (CS:IP) — unused on AVR.
        break
      case 0x04:
        if (byteCount !== 2) {
          throw new IntelHexError(`Extended linear address must be 2 bytes (line ${lineNum})`)
        }
        linearBase = ((data[0]! << 8) | data[1]!) << 16
        break
      case 0x05:
        // Start linear address — unused on AVR.
        break
      default:
        throw new IntelHexError(
          `Unsupported Intel HEX record type 0x${recordType.toString(16)} on line ${lineNum}`,
        )
    }
  }

  if (!sawEof) {
    throw new IntelHexError('Missing EOF (:00000001FF) record')
  }
  return maxEnd
}

/** Parse an Intel HEX string into a newly allocated flash byte buffer of `flashBytes` length. */
export function parseIntelHex(hexText: string, flashBytes: number): Uint8Array {
  const buffer = new Uint8Array(flashBytes)
  parseIntelHexInto(hexText, buffer)
  return buffer
}

/** Encode a byte array as an Intel HEX string (16 bytes per data record + EOF). */
export function encodeIntelHex(bytes: Uint8Array, baseAddress = 0): string {
  const lines: string[] = []
  const hex2 = (n: number): string => (n & 0xff).toString(16).toUpperCase().padStart(2, '0')
  const hex4 = (n: number): string => (n & 0xffff).toString(16).toUpperCase().padStart(4, '0')

  let currentUpper = -1
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const addr = baseAddress + offset
    const upper = (addr >>> 16) & 0xffff
    if (upper !== currentUpper && (upper !== 0 || currentUpper !== -1)) {
      currentUpper = upper
      const hi = (upper >> 8) & 0xff
      const lo = upper & 0xff
      const cs = -(2 + 0 + 0 + 4 + hi + lo) & 0xff
      lines.push(`:02000004${hex4(upper)}${hex2(cs)}`)
    }

    const chunkLen = Math.min(16, bytes.length - offset)
    const lowAddr = addr & 0xffff
    const addrHi = (lowAddr >> 8) & 0xff
    const addrLo = lowAddr & 0xff
    let sum = chunkLen + addrHi + addrLo
    let payload = ''
    for (let i = 0; i < chunkLen; i++) {
      const b = bytes[offset + i]!
      sum += b
      payload += hex2(b)
    }
    const cs = -sum & 0xff
    lines.push(`:${hex2(chunkLen)}${hex4(lowAddr)}00${payload}${hex2(cs)}`)
  }
  lines.push(':00000001FF')
  return lines.join('\n')
}
