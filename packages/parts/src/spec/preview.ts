import { zlibSync } from 'fflate'
import type { SpecGeometry, SpecPrimitive, SpecVec3 } from './geometry'
import { CYLINDER_SEGMENTS } from './geometry'

/**
 * Headless preview of a spec's geometry (step 6.8): a small software rasteriser (orthographic,
 * z-buffer, flat shading) and a PNG encoder. Pure and deterministic: no WebGL, no DOM, so MCP
 * clients get a picture of an AI-made part and tests can check it in plain Node. The app's card
 * redraws the same view at a few angles for its turntable.
 */

export interface PreviewOptions {
  readonly width?: number
  readonly height?: number
  /** Turntable angle around the vertical axis, degrees. 0 looks at the front edge (+Z side). */
  readonly yawDeg?: number
  /** Camera elevation above the board, degrees (0 = side view, 90 = top view). */
  readonly pitchDeg?: number
  /** Draw a dot at every pin. Default true. */
  readonly pinDots?: boolean
}

export interface PreviewPin {
  readonly id: string
  /** Pixel position in the image. */
  readonly x: number
  readonly y: number
}

export interface PreviewImage {
  readonly width: number
  readonly height: number
  /** RGBA, row by row, top first. */
  readonly rgba: Uint8Array
  readonly pins: readonly PreviewPin[]
  /** Pixels covered by the part (not background): a quick "did anything draw" check. */
  readonly coveredPixels: number
}

const BACKGROUND: readonly [number, number, number] = [30, 34, 46]
const PIN_DOT: readonly [number, number, number] = [255, 208, 64]
const LIGHT = normalise([-0.45, 0.8, 0.4])

function normalise(v: readonly [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

function parseColor(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

interface Tri {
  readonly a: SpecVec3
  readonly b: SpecVec3
  readonly c: SpecVec3
  readonly color: readonly [number, number, number]
}

function rotY(p: SpecVec3, rad: number): SpecVec3 {
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]
}

function addVec(a: SpecVec3, b: SpecVec3): SpecVec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

/** World-space triangles of one primitive (a box or a 16-sided cylinder). */
function primitiveTriangles(p: SpecPrimitive): Tri[] {
  const color = parseColor(p.color)
  const toWorld = (local: SpecVec3): SpecVec3 => addVec(p.center, rotY(local, p.rotationY))
  const tris: Tri[] = []
  const quad = (a: SpecVec3, b: SpecVec3, c: SpecVec3, d: SpecVec3) => {
    tris.push({ a: toWorld(a), b: toWorld(b), c: toWorld(c), color })
    tris.push({ a: toWorld(a), b: toWorld(c), c: toWorld(d), color })
  }
  const [sx, sy, sz] = p.size
  const hy = sy / 2
  if (p.shape === 'box') {
    const hx = sx / 2
    const hz = sz / 2
    const v = (x: number, y: number, z: number): SpecVec3 => [x * hx, y * hy, z * hz]
    quad(v(-1, 1, -1), v(-1, 1, 1), v(1, 1, 1), v(1, 1, -1)) // top
    quad(v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1), v(-1, -1, 1)) // bottom
    quad(v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1)) // +z
    quad(v(-1, -1, -1), v(-1, 1, -1), v(1, 1, -1), v(1, -1, -1)) // -z
    quad(v(1, -1, -1), v(1, 1, -1), v(1, 1, 1), v(1, -1, 1)) // +x
    quad(v(-1, -1, -1), v(-1, -1, 1), v(-1, 1, 1), v(-1, 1, -1)) // -x
    return tris
  }
  const rx = sx / 2
  const rz = sz / 2
  for (let i = 0; i < CYLINDER_SEGMENTS; i++) {
    const a0 = (i / CYLINDER_SEGMENTS) * Math.PI * 2
    const a1 = ((i + 1) / CYLINDER_SEGMENTS) * Math.PI * 2
    const x0 = Math.cos(a0) * rx
    const z0 = Math.sin(a0) * rz
    const x1 = Math.cos(a1) * rx
    const z1 = Math.sin(a1) * rz
    quad([x0, -hy, z0], [x1, -hy, z1], [x1, hy, z1], [x0, hy, z0])
    tris.push({
      a: toWorld([0, hy, 0]),
      b: toWorld([x1, hy, z1]),
      c: toWorld([x0, hy, z0]),
      color,
    })
    tris.push({
      a: toWorld([0, -hy, 0]),
      b: toWorld([x0, -hy, z0]),
      c: toWorld([x1, -hy, z1]),
      color,
    })
  }
  return tris
}

/**
 * Render the geometry at one turntable angle. The view is fitted to the part, so the same call
 * works for a 20 mm sensor and a 100 mm board.
 */
export function renderSpecPreview(
  geometry: SpecGeometry,
  options: PreviewOptions = {},
): PreviewImage {
  const width = options.width ?? 320
  const height = options.height ?? 220
  const yaw = ((options.yawDeg ?? 30) * Math.PI) / 180
  const pitch = ((options.pitchDeg ?? 38) * Math.PI) / 180

  const [bw, bh, bd] = geometry.boundsM
  const centre: SpecVec3 = [0, bh / 2, 0]
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)

  // Camera space: x right, y up, z towards the viewer (larger = nearer).
  const toView = (p: SpecVec3): SpecVec3 => {
    const x = p[0] - centre[0]
    const y = p[1] - centre[1]
    const z = p[2] - centre[2]
    const x1 = x * cy + z * sy
    const z1 = -x * sy + z * cy
    return [x1, y * cp - z1 * sp, y * sp + z1 * cp]
  }

  const tris = geometry.primitives.flatMap(primitiveTriangles)
  const viewTris = tris.map((t) => ({
    a: toView(t.a),
    b: toView(t.b),
    c: toView(t.c),
    color: t.color,
  }))

  const radius = Math.max(Math.hypot(bw, bh, bd) / 2, 1e-6)
  const scale = (Math.min(width, height) * 0.46) / radius
  const px = (v: SpecVec3): [number, number, number] => [
    width / 2 + v[0] * scale,
    height / 2 - v[1] * scale,
    v[2],
  ]

  const rgba = new Uint8Array(width * height * 4)
  const depth = new Float32Array(width * height).fill(-Infinity)
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = BACKGROUND[0]
    rgba[i * 4 + 1] = BACKGROUND[1]
    rgba[i * 4 + 2] = BACKGROUND[2]
    rgba[i * 4 + 3] = 255
  }

  let covered = 0
  for (const t of viewTris) {
    const a = px(t.a)
    const b = px(t.b)
    const c = px(t.c)
    // Face normal in camera space for flat shading (two-sided).
    const ux = t.b[0] - t.a[0]
    const uy = t.b[1] - t.a[1]
    const uz = t.b[2] - t.a[2]
    const vx = t.c[0] - t.a[0]
    const vy = t.c[1] - t.a[1]
    const vz = t.c[2] - t.a[2]
    let n = normalise([uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx])
    if (n[2] < 0) n = [-n[0], -n[1], -n[2]]
    const shade = 0.45 + 0.55 * Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2])
    const r = Math.min(255, Math.round(t.color[0] * shade))
    const g = Math.min(255, Math.round(t.color[1] * shade))
    const bl = Math.min(255, Math.round(t.color[2] * shade))

    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])))
    const maxX = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0], c[0])))
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])))
    const maxY = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1], c[1])))
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if (Math.abs(area) < 1e-9) continue
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const sx = x + 0.5
        const sy2 = y + 0.5
        const w0 = ((b[0] - sx) * (c[1] - sy2) - (b[1] - sy2) * (c[0] - sx)) / area
        const w1 = ((c[0] - sx) * (a[1] - sy2) - (c[1] - sy2) * (a[0] - sx)) / area
        const w2 = 1 - w0 - w1
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue
        const z = w0 * a[2] + w1 * b[2] + w2 * c[2]
        const idx = y * width + x
        if (z <= depth[idx]!) continue
        if (depth[idx] === -Infinity) covered++
        depth[idx] = z
        rgba[idx * 4] = r
        rgba[idx * 4 + 1] = g
        rgba[idx * 4 + 2] = bl
      }
    }
  }

  const pins: PreviewPin[] = geometry.pins.map((pin) => {
    const p = px(toView(pin.position))
    return { id: pin.id, x: Math.round(p[0] * 10) / 10, y: Math.round(p[1] * 10) / 10 }
  })
  if (options.pinDots ?? true) {
    const r = Math.max(1.5, Math.min(width, height) / 90)
    for (const pin of pins) {
      for (let y = Math.floor(pin.y - r); y <= Math.ceil(pin.y + r); y++) {
        for (let x = Math.floor(pin.x - r); x <= Math.ceil(pin.x + r); x++) {
          if (x < 0 || y < 0 || x >= width || y >= height) continue
          if ((x + 0.5 - pin.x) ** 2 + (y + 0.5 - pin.y) ** 2 > r * r) continue
          const i = (y * width + x) * 4
          rgba[i] = PIN_DOT[0]
          rgba[i + 1] = PIN_DOT[1]
          rgba[i + 2] = PIN_DOT[2]
        }
      }
    }
  }
  return { width, height, rgba, pins, coveredPixels: covered }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 255]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** Encode RGBA pixels as a PNG (8-bit, no interlace). Deterministic. */
export function encodePng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const stride = width * 4
  const raw = new Uint8Array((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  }
  const header = new Uint8Array(13)
  const hv = new DataView(header.buffer)
  hv.setUint32(0, width)
  hv.setUint32(4, height)
  header[8] = 8 // bit depth
  header[9] = 6 // RGBA
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlibSync(raw, { level: 6 })),
    chunk('IEND', new Uint8Array(0)),
  ]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}

/** One call: render and encode. */
export function renderSpecPng(
  geometry: SpecGeometry,
  options: PreviewOptions = {},
): { png: Uint8Array; image: PreviewImage } {
  const image = renderSpecPreview(geometry, options)
  return { png: encodePng(image.width, image.height, image.rgba), image }
}
