/** UTF-8 without `TextEncoder` (sim-core has no DOM or Node typings). */
export function utf8Encode(s: string): Uint8Array {
  const out: number[] = []
  for (const ch of s) {
    let c = ch.codePointAt(0)!
    if (c < 0x80) out.push(c)
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
    else {
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
      c = 0
    }
  }
  return Uint8Array.from(out)
}

export function utf8Decode(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i]!
    let c: number
    let n: number
    if (b < 0x80) [c, n] = [b, 1]
    else if (b < 0xe0) [c, n] = [b & 31, 2]
    else if (b < 0xf0) [c, n] = [b & 15, 3]
    else [c, n] = [b & 7, 4]
    for (let k = 1; k < n; k++) c = (c << 6) | ((bytes[i + k] ?? 0x80) & 63)
    s += String.fromCodePoint(c)
    i += n
  }
  return s
}

export function utf8Length(s: string): number {
  let n = 0
  for (const ch of s) {
    const c = ch.codePointAt(0)!
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4
  }
  return n
}
