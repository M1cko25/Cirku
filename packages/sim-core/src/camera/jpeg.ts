/**
 * Baseline JPEG encoder (JFIF, 4:4:4, standard Huffman tables) for camera frames (9.3, ADR-095).
 * Pure integer/float maths with no host randomness or clocks: the same RGBA, size, quality and flips
 * always give the same bytes, so frame hashes are repeatable (9.6). Written for small camera frames
 * (QQVGA to UXGA), not for speed on photographs.
 */

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20,
  13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52,
  45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
]

const LUMA_Q = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113,
  92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
]
const CHROMA_Q = [
  17,
  18,
  24,
  47,
  99,
  99,
  99,
  99,
  18,
  21,
  26,
  66,
  99,
  99,
  99,
  99,
  24,
  26,
  56,
  99,
  99,
  99,
  99,
  99,
  47,
  66,
  99,
  99,
  99,
  99,
  99,
  99,
  ...new Array<number>(32).fill(99),
]

const DC_LUMA_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0]
const DC_CHROMA_BITS = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]
const DC_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
const AC_LUMA_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d]
// prettier-ignore
const AC_LUMA_VALS = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
  0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
  0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
  0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
]
const AC_CHROMA_BITS = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77]
// prettier-ignore
const AC_CHROMA_VALS = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
  0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
  0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
  0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
  0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
  0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
  0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
  0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
  0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
  0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
]

interface HuffTable {
  readonly bits: readonly number[]
  readonly vals: readonly number[]
  readonly code: Int32Array
  readonly size: Uint8Array
}

function buildHuffman(bits: readonly number[], vals: readonly number[]): HuffTable {
  const code = new Int32Array(256)
  const size = new Uint8Array(256)
  let c = 0
  let k = 0
  for (let len = 1; len <= 16; len++) {
    for (let i = 0; i < bits[len - 1]!; i++) {
      const v = vals[k++]!
      code[v] = c++
      size[v] = len
    }
    c <<= 1
  }
  return { bits, vals, code, size }
}

const DC_LUMA = buildHuffman(DC_LUMA_BITS, DC_VALS)
const DC_CHROMA = buildHuffman(DC_CHROMA_BITS, DC_VALS)
const AC_LUMA = buildHuffman(AC_LUMA_BITS, AC_LUMA_VALS)
const AC_CHROMA = buildHuffman(AC_CHROMA_BITS, AC_CHROMA_VALS)

/** cos((2x+1) u pi / 16) * c(u) / 2, so a separable 2D DCT is two passes of this matrix. */
const DCT = (() => {
  const m = new Float64Array(64)
  for (let u = 0; u < 8; u++) {
    for (let x = 0; x < 8; x++) {
      const cu = u === 0 ? Math.SQRT1_2 : 1
      m[u * 8 + x] = 0.5 * cu * Math.cos(((2 * x + 1) * u * Math.PI) / 16)
    }
  }
  return m
})()

function quantTable(base: readonly number[], quality: number): Int32Array {
  const q = Math.min(100, Math.max(1, Math.round(quality)))
  const scale = q < 50 ? 5000 / q : 200 - q * 2
  const out = new Int32Array(64)
  for (let i = 0; i < 64; i++) {
    out[i] = Math.min(255, Math.max(1, Math.floor((base[i]! * scale + 50) / 100)))
  }
  return out
}

class BitWriter {
  readonly bytes: number[] = []
  #acc = 0
  #n = 0
  put(code: number, size: number): void {
    if (size === 0) return
    this.#acc = (this.#acc << size) | (code & ((1 << size) - 1))
    this.#n += size
    while (this.#n >= 8) {
      const b = (this.#acc >> (this.#n - 8)) & 0xff
      this.bytes.push(b)
      if (b === 0xff) this.bytes.push(0)
      this.#n -= 8
    }
    this.#acc &= (1 << this.#n) - 1
  }
  flush(): void {
    if (this.#n > 0) this.put(0x7f, 8 - this.#n)
  }
}

function category(v: number): number {
  let a = Math.abs(v)
  let n = 0
  while (a > 0) {
    n++
    a >>= 1
  }
  return n
}

export interface JpegOptions {
  /** 1..100 (higher = better). The ESP32 camera's `quality` is 0..63 where lower is better; see `jpegQualityFromEsp`. */
  readonly quality?: number
  /** Mirror vertically (`sensor_t::set_vflip`). */
  readonly flipV?: boolean
  /** Mirror horizontally (`sensor_t::set_hmirror`). */
  readonly flipH?: boolean
  /** Greyscale picture (`set_special_effect(2)`), kept as colour JPEG with neutral chroma. */
  readonly grayscale?: boolean
}

/** esp32-camera `jpeg_quality` (0 best .. 63 smallest) to the 1..100 scale used here. */
export function jpegQualityFromEsp(espQuality: number): number {
  const q = Math.min(63, Math.max(0, Math.round(espQuality)))
  return Math.round(100 - (q * 95) / 63)
}

/** Encodes `width * height` RGBA pixels (top row first) as a baseline JPEG. */
export function encodeJpeg(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  options: JpegOptions = {},
): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError(`Bad JPEG size ${width}x${height}`)
  }
  if (rgba.length < width * height * 4) throw new RangeError('RGBA buffer is too small')
  const qLuma = quantTable(LUMA_Q, options.quality ?? 80)
  const qChroma = quantTable(CHROMA_Q, options.quality ?? 80)
  const out: number[] = []
  const w16 = (v: number) => out.push((v >> 8) & 0xff, v & 0xff)
  const marker = (m: number) => out.push(0xff, m)

  marker(0xd8)
  marker(0xe0) // JFIF
  w16(16)
  out.push(0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0)
  for (const [id, table] of [
    [0, qLuma],
    [1, qChroma],
  ] as const) {
    marker(0xdb)
    w16(67)
    out.push(id)
    for (let i = 0; i < 64; i++) out.push(table[ZIGZAG[i]!]!)
  }
  marker(0xc0) // baseline, 8 bit, 3 components 1x1
  w16(17)
  out.push(8)
  w16(height)
  w16(width)
  out.push(3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1)
  for (const [cls, id, t] of [
    [0, 0, DC_LUMA],
    [1, 0, AC_LUMA],
    [0, 1, DC_CHROMA],
    [1, 1, AC_CHROMA],
  ] as const) {
    marker(0xc4)
    w16(19 + t.vals.length)
    out.push((cls << 4) | id, ...t.bits, ...t.vals)
  }
  marker(0xda)
  w16(12)
  out.push(3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0)

  const bw = new BitWriter()
  const prevDc = [0, 0, 0]
  const block = new Float64Array(64)
  const tmp = new Float64Array(64)
  const coef = new Int32Array(64)
  const planes: [Float64Array, Float64Array, Float64Array] = [
    new Float64Array(64),
    new Float64Array(64),
    new Float64Array(64),
  ]
  const grey = options.grayscale === true
  for (let by = 0; by < height; by += 8) {
    for (let bx = 0; bx < width; bx += 8) {
      for (let y = 0; y < 8; y++) {
        const sy = Math.min(height - 1, by + y)
        const py = options.flipV ? height - 1 - sy : sy
        for (let x = 0; x < 8; x++) {
          const sx = Math.min(width - 1, bx + x)
          const px = options.flipH ? width - 1 - sx : sx
          const i = (py * width + px) * 4
          const r = rgba[i]!
          const g = rgba[i + 1]!
          const b = rgba[i + 2]!
          const yy = 0.299 * r + 0.587 * g + 0.114 * b
          planes[0][y * 8 + x] = yy - 128
          planes[1][y * 8 + x] = grey ? 0 : -0.168736 * r - 0.331264 * g + 0.5 * b
          planes[2][y * 8 + x] = grey ? 0 : 0.5 * r - 0.418688 * g - 0.081312 * b
        }
      }
      for (let c = 0; c < 3; c++) {
        block.set(planes[c]!)
        // rows
        for (let y = 0; y < 8; y++) {
          for (let u = 0; u < 8; u++) {
            let s = 0
            for (let x = 0; x < 8; x++) s += block[y * 8 + x]! * DCT[u * 8 + x]!
            tmp[y * 8 + u] = s
          }
        }
        // columns
        const q = c === 0 ? qLuma : qChroma
        for (let u = 0; u < 8; u++) {
          for (let v = 0; v < 8; v++) {
            let s = 0
            for (let y = 0; y < 8; y++) s += tmp[y * 8 + u]! * DCT[v * 8 + y]!
            coef[v * 8 + u] = Math.round(s / q[v * 8 + u]!)
          }
        }
        const dc = c === 0 ? DC_LUMA : DC_CHROMA
        const ac = c === 0 ? AC_LUMA : AC_CHROMA
        const diff = coef[0]! - prevDc[c]!
        prevDc[c] = coef[0]!
        const dcCat = category(diff)
        bw.put(dc.code[dcCat]!, dc.size[dcCat]!)
        if (dcCat > 0) bw.put(diff < 0 ? diff - 1 : diff, dcCat)
        let run = 0
        for (let k = 1; k < 64; k++) {
          const v = coef[ZIGZAG[k]!]!
          if (v === 0) {
            run++
            continue
          }
          while (run > 15) {
            bw.put(ac.code[0xf0]!, ac.size[0xf0]!)
            run -= 16
          }
          const cat = category(v)
          const sym = (run << 4) | cat
          bw.put(ac.code[sym]!, ac.size[sym]!)
          bw.put(v < 0 ? v - 1 : v, cat)
          run = 0
        }
        if (run > 0) bw.put(ac.code[0]!, ac.size[0]!)
      }
    }
  }
  bw.flush()
  const body = bw.bytes
  const result = new Uint8Array(out.length + body.length + 2)
  result.set(out, 0)
  result.set(body, out.length)
  result[result.length - 2] = 0xff
  result[result.length - 1] = 0xd9
  return result
}
