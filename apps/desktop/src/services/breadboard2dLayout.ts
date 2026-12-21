import { partCatalog, type PartManifest } from '@cirku/parts'
import { mountHostPin } from '@cirku/parts/mounting'
import type { PartInstance, PinRef } from '@cirku/project-format'
import {
  BREADBOARD_PITCH_M,
  estimateStandInSize,
  getBreadboardGrid,
  isBreadboardPartId,
  KNOWN_THROUGH_HOLE_PINS,
  rotateXZ,
  yawRadFromQuat,
} from '@cirku/scene'

export interface Vec2Mm {
  readonly x: number
  readonly y: number
}

export interface Pin2DLayout {
  readonly pinId: string
  readonly label: string
  readonly type: string
  /** Local coordinates in millimetres relative to part center. */
  readonly lx: number
  readonly ly: number
  /** World 2D coordinates in millimetres. */
  readonly wx: number
  readonly wy: number
  /** Set on a mounted board's pin that sits on a pin of its host (the host draws that pin). */
  readonly onHost?: boolean
}

export interface Part2DLayout {
  readonly part: PartInstance
  readonly partId: string
  readonly widthMm: number
  readonly heightMm: number
  readonly cx: number
  readonly cy: number
  readonly yawDeg: number
  readonly isBreadboard: boolean
  readonly pins: readonly Pin2DLayout[]
  /** Set on a board mounted on another: drawn as an outline on top of its host (id of the host). */
  readonly mountedOn?: string
}

/** Exact Uno R3 pin coordinates in millimetres (matching `packages/parts/src/boards/uno/model.glb`). */
const UNO_PIN_MM: Readonly<Record<string, readonly [number, number]>> = {
  SCL: [-15.49, -24.13],
  SDA: [-12.95, -24.13],
  AREF: [-10.41, -24.13],
  GND_3: [-7.87, -24.13],
  D13: [-5.33, -24.13],
  D12: [-2.79, -24.13],
  D11: [-0.25, -24.13],
  D10: [2.29, -24.13],
  D9: [4.83, -24.13],
  D8: [7.37, -24.13],
  D7: [11.43, -24.13],
  D6: [13.97, -24.13],
  D5: [16.51, -24.13],
  D4: [19.05, -24.13],
  D3: [21.59, -24.13],
  D2: [24.13, -24.13],
  D1: [26.67, -24.13],
  D0: [29.21, -24.13],
  NC: [-6.35, 24.13],
  IOREF: [-3.81, 24.13],
  RESET: [-1.27, 24.13],
  '3V3': [1.27, 24.13],
  '5V': [3.81, 24.13],
  GND_1: [6.35, 24.13],
  GND_2: [8.89, 24.13],
  VIN: [11.43, 24.13],
  A0: [16.51, 24.13],
  A1: [19.05, 24.13],
  A2: [21.59, 24.13],
  A3: [24.13, 24.13],
  A4: [26.67, 24.13],
  A5: [29.21, 24.13],
}

const PITCH_MM = BREADBOARD_PITCH_M * 1000 // 2.54

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

function toWorld2d(part: PartInstance, lxMm: number, lyMm: number): Vec2Mm {
  const yawRad = yawRadFromQuat(part.transform.rotation)
  const [rx, rz] = rotateXZ(lxMm / 1000, lyMm / 1000, yawRad)
  return {
    x: round2((part.transform.position[0] + rx) * 1000),
    y: round2((part.transform.position[2] + rz) * 1000),
  }
}

function buildLocalPinsMm(
  partId: string,
  manifest: PartManifest | undefined,
  widthMm: number,
  heightMm: number,
): readonly { pinId: string; label: string; type: string; lx: number; ly: number }[] {
  // 1. Breadboards use exact grid holes
  const bbGrid = getBreadboardGrid(partId)
  if (bbGrid) {
    return bbGrid.holes.map((h) => ({
      pinId: h.holeId,
      label: h.holeId,
      type: 'anchor',
      lx: round2(h.x * 1000),
      ly: round2(h.z * 1000),
    }))
  }

  // 2. Uno uses exact header layout
  if (partId === 'uno' && manifest) {
    return manifest.pins
      .filter((p) => Object.hasOwn(UNO_PIN_MM, p.id))
      .map((p) => {
        const coords = UNO_PIN_MM[p.id]!
        return {
          pinId: p.id,
          label: p.label || p.id,
          type: p.type,
          lx: coords[0],
          ly: coords[1],
        }
      })
  }

  // 3. Through-hole components match exact GLB pin offsets
  const thPins = KNOWN_THROUGH_HOLE_PINS[partId]
  if (thPins) {
    return thPins.map((tp) => {
      const mPin = manifest?.pins.find((p) => p.id === tp.pinId)
      return {
        pinId: tp.pinId,
        label: mPin?.label || tp.pinId,
        type: mPin?.type ?? 'passive',
        lx: round2(tp.x * 1000),
        ly: round2(tp.z * 1000),
      }
    })
  }

  // 4. Generic boards / sensors / modules: arrange pins cleanly along top and bottom edges
  const pins = manifest?.pins ?? []
  if (pins.length === 0) return []

  const topCount = Math.ceil(pins.length / 2)
  const bottomCount = pins.length - topCount
  const result: { pinId: string; label: string; type: string; lx: number; ly: number }[] = []

  const edgeY = Math.max(4, heightMm / 2 - 2.2)
  const makeRowX = (count: number, idx: number): number => {
    if (count <= 1) return 0
    const maxSpan = Math.max(widthMm - 6, (count - 1) * PITCH_MM)
    const step = Math.min(PITCH_MM, maxSpan / (count - 1))
    return round2((idx - (count - 1) / 2) * step)
  }

  for (let i = 0; i < topCount; i++) {
    const p = pins[i]!
    result.push({
      pinId: p.id,
      label: p.label || p.id,
      type: p.type,
      lx: makeRowX(topCount, i),
      ly: round2(bottomCount > 0 ? -edgeY : 0),
    })
  }
  for (let i = 0; i < bottomCount; i++) {
    const p = pins[topCount + i]!
    result.push({
      pinId: p.id,
      label: p.label || p.id,
      type: p.type,
      lx: makeRowX(bottomCount, i),
      ly: round2(edgeY),
    })
  }
  return result
}

/** Build complete 2D SVG layout geometry for a placed part. */
export function buildPart2DLayout(
  part: PartInstance,
  catalog: ReadonlyMap<string, PartManifest> = partCatalog,
): Part2DLayout {
  const manifest = catalog.get(part.partId)
  const bbGrid = getBreadboardGrid(part.partId)
  const est = estimateStandInSize(part.partId, manifest?.category)

  const widthMm = bbGrid ? round2(bbGrid.halfWidth * 2000) : round2(est[0] * 1000)
  const heightMm = bbGrid ? round2(bbGrid.halfDepth * 2000) : round2(est[2] * 1000)
  const cx = round2(part.transform.position[0] * 1000)
  const cy = round2(part.transform.position[2] * 1000)
  const yawDeg = round2((yawRadFromQuat(part.transform.rotation) * 180) / Math.PI)

  const localPins = buildLocalPinsMm(part.partId, manifest, widthMm, heightMm)
  const pins: Pin2DLayout[] = localPins.map((lp) => {
    const w = toWorld2d(part, lp.lx, lp.ly)
    return {
      ...lp,
      wx: w.x,
      wy: w.y,
    }
  })

  return {
    part,
    partId: part.partId,
    widthMm,
    heightMm,
    cx,
    cy,
    yawDeg,
    isBreadboard: isBreadboardPartId(part.partId),
    pins,
  }
}

/**
 * A mounted board (Phase 9 UI v1, section B): drawn as an outline over its host. Its header pins
 * sit exactly on the host's pins, so a wire to a pass-through socket ends where the host's socket is.
 */
function buildMountedLayout(
  part: PartInstance,
  host: Part2DLayout,
  catalog: ReadonlyMap<string, PartManifest>,
): Part2DLayout {
  const base = buildPart2DLayout(part, catalog)
  const spec = catalog.get(part.partId)?.mount
  if (!spec) return base
  const header = new Set(spec.headerPins)
  const yaw = (base.yawDeg * Math.PI) / 180
  const pins = base.pins.map((pin) => {
    if (!header.has(pin.pinId)) return pin
    const hostPin = host.pins.find((p) => p.pinId === mountHostPin(spec, pin.pinId))
    if (!hostPin) return pin
    const [lx, ly] = rotateXZ(hostPin.wx - base.cx, hostPin.wy - base.cy, -yaw)
    return { ...pin, lx: round2(lx), ly: round2(ly), wx: hostPin.wx, wy: hostPin.wy, onHost: true }
  })
  return { ...base, pins, mountedOn: host.part.id }
}

/**
 * Layouts of all parts, in the order given. A mounted board gets an overlay layout on its host's
 * (hosts are laid out first, so a stack works); a board whose host is not in `parts` is drawn
 * as a normal part.
 */
export function buildPart2DLayouts(
  parts: readonly PartInstance[],
  catalog: ReadonlyMap<string, PartManifest> = partCatalog,
): Part2DLayout[] {
  const byId = new Map<string, Part2DLayout>()
  for (const part of parts) {
    if (!part.mount) byId.set(part.id, buildPart2DLayout(part, catalog))
  }
  let pending = parts.filter((p) => p.mount)
  while (pending.length > 0) {
    const next: PartInstance[] = []
    for (const part of pending) {
      const host = byId.get(part.mount!.hostId)
      if (host) byId.set(part.id, buildMountedLayout(part, host, catalog))
      else next.push(part)
    }
    if (next.length === pending.length) {
      for (const part of next) byId.set(part.id, buildPart2DLayout(part, catalog))
      break
    }
    pending = next
  }
  return parts.flatMap((p) => {
    const layout = byId.get(p.id)
    return layout ? [layout] : []
  })
}

/** Resolve world 2D SVG coordinates (mm) for a specific pin reference. */
export function resolve2DPinCoords(layouts: readonly Part2DLayout[], ref: PinRef): Vec2Mm | null {
  const layout = layouts.find((l) => l.part.id === ref.partInstanceId)
  if (!layout) return null
  const pin = layout.pins.find((p) => p.pinId === ref.pinId)
  if (!pin) return { x: layout.cx, y: layout.cy }
  return { x: pin.wx, y: pin.wy }
}

/**
 * Build a smooth SVG path `d` attribute for a wire polyline with rounded bends (Wiring and Running v1).
 */
export function buildRoundedWireSvgPath(
  start: Vec2Mm,
  end: Vec2Mm,
  bends: readonly (readonly [number, number])[],
  cornerRadiusMm = 3.2,
): string {
  const pts: Vec2Mm[] = [start, ...bends.map(([x, y]) => ({ x: round2(x), y: round2(y) })), end]

  if (pts.length === 2) {
    // Gentle quadratic curve when no manual bends exist so overlapping wires remain legible
    const dx = end.x - start.x
    const dy = end.y - start.y
    const dist = Math.hypot(dx, dy)
    if (dist < 1) return `M ${start.x} ${start.y} L ${end.x} ${end.y}`
    const bendOffset = Math.min(8, dist * 0.12)
    const mx = round2((start.x + end.x) / 2 - (dy / dist) * bendOffset * 0.35)
    const my = round2((start.y + end.y) / 2 + (dx / dist) * bendOffset * 0.35)
    return `M ${start.x} ${start.y} Q ${mx} ${my} ${end.x} ${end.y}`
  }

  let d = `M ${pts[0]!.x} ${pts[0]!.y}`
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]!
    const curr = pts[i]!
    const next = pts[i + 1]!

    const v1x = prev.x - curr.x
    const v1y = prev.y - curr.y
    const v2x = next.x - curr.x
    const v2y = next.y - curr.y
    const len1 = Math.hypot(v1x, v1y)
    const len2 = Math.hypot(v2x, v2y)

    if (len1 < 0.2 || len2 < 0.2) {
      d += ` L ${curr.x} ${curr.y}`
      continue
    }

    const r = Math.min(cornerRadiusMm, len1 * 0.45, len2 * 0.45)
    const p1x = round2(curr.x + (v1x / len1) * r)
    const p1y = round2(curr.y + (v1y / len1) * r)
    const p2x = round2(curr.x + (v2x / len2) * r)
    const p2y = round2(curr.y + (v2y / len2) * r)

    d += ` L ${p1x} ${p1y} Q ${curr.x} ${curr.y} ${p2x} ${p2y}`
  }
  const last = pts[pts.length - 1]!
  d += ` L ${last.x} ${last.y}`
  return d
}

export interface SvgViewBox {
  x: number
  y: number
  width: number
  height: number
}

/** Compute an initial centered SVG viewBox (mm) framing all placed parts with generous padding. */
export function computeAutoFitViewBox(layouts: readonly Part2DLayout[]): SvgViewBox {
  if (layouts.length === 0) {
    return { x: -110, y: -75, width: 220, height: 150 }
  }
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  for (const l of layouts) {
    const rad = (l.yawDeg * Math.PI) / 180
    const hw =
      Math.abs(Math.cos(rad)) * (l.widthMm / 2) + Math.abs(Math.sin(rad)) * (l.heightMm / 2)
    const hh =
      Math.abs(Math.sin(rad)) * (l.widthMm / 2) + Math.abs(Math.cos(rad)) * (l.heightMm / 2)
    minX = Math.min(minX, l.cx - hw)
    maxX = Math.max(maxX, l.cx + hw)
    minY = Math.min(minY, l.cy - hh)
    maxY = Math.max(maxY, l.cy + hh)
  }

  const pad = 28
  const width = Math.max(120, maxX - minX + pad * 2)
  const height = Math.max(85, maxY - minY + pad * 2)
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2

  return {
    x: round2(cx - width / 2),
    y: round2(cy - height / 2),
    width: round2(width),
    height: round2(height),
  }
}

/**
 * Where the small dark housing rectangles of a jumper go in the 2D view (Jumper Wires v1): one at
 * each wire end, lying along the first / last wire segment (millimetres, angle in degrees).
 */
export function wireEndMarkers2D(
  start: Vec2Mm,
  end: Vec2Mm,
  bendsMm: readonly (readonly [number, number])[],
): { x: number; y: number; angleDeg: number }[] {
  const first = bendsMm[0] ? { x: bendsMm[0][0], y: bendsMm[0][1] } : end
  const last = bendsMm.length > 0 ? bendsMm[bendsMm.length - 1]! : null
  const prev = last ? { x: last[0], y: last[1] } : start
  const place = (from: Vec2Mm, toward: Vec2Mm) => {
    const dx = toward.x - from.x
    const dy = toward.y - from.y
    const len = Math.hypot(dx, dy)
    const angle = len < 1e-6 ? 0 : Math.atan2(dy, dx)
    // Centre the 3.6 mm housing just behind the pin so the cable leaves its back.
    const ux = len < 1e-6 ? 1 : dx / len
    const uy = len < 1e-6 ? 0 : dy / len
    return { x: from.x + ux * 1.8, y: from.y + uy * 1.8, angleDeg: (angle * 180) / Math.PI }
  }
  return [place(start, first), place(end, prev)]
}

/** Radius of the little half-circle jump where a wire crosses an older one (Wire Hop-overs v1). */
export const WIRE_HOP_RADIUS_MM = 1.6

/**
 * The wire as drawn by {@link buildRoundedWireSvgPath}, sampled into a polyline (millimetres):
 * the gentle curve when there are no bends, otherwise straight runs with rounded corners.
 */
export function sampleWire2D(
  start: Vec2Mm,
  end: Vec2Mm,
  bends: readonly (readonly [number, number])[],
  cornerRadiusMm = 3.2,
): Vec2Mm[] {
  const pts: Vec2Mm[] = [start, ...bends.map(([x, y]) => ({ x: round2(x), y: round2(y) })), end]
  const quad = (a: Vec2Mm, c: Vec2Mm, b: Vec2Mm, n: number): Vec2Mm[] => {
    const out: Vec2Mm[] = []
    for (let k = 1; k <= n; k++) {
      const t = k / n
      const u = 1 - t
      out.push({
        x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
        y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
      })
    }
    return out
  }
  if (pts.length === 2) {
    const dx = end.x - start.x
    const dy = end.y - start.y
    const dist = Math.hypot(dx, dy)
    if (dist < 1) return [start, end]
    const bendOffset = Math.min(8, dist * 0.12)
    const mid = {
      x: round2((start.x + end.x) / 2 - (dy / dist) * bendOffset * 0.35),
      y: round2((start.y + end.y) / 2 + (dx / dist) * bendOffset * 0.35),
    }
    return [start, ...quad(start, mid, end, 24)]
  }
  const out: Vec2Mm[] = [pts[0]!]
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]!
    const curr = pts[i]!
    const next = pts[i + 1]!
    const v1x = prev.x - curr.x
    const v1y = prev.y - curr.y
    const v2x = next.x - curr.x
    const v2y = next.y - curr.y
    const len1 = Math.hypot(v1x, v1y)
    const len2 = Math.hypot(v2x, v2y)
    if (len1 < 0.2 || len2 < 0.2) {
      out.push(curr)
      continue
    }
    const r = Math.min(cornerRadiusMm, len1 * 0.45, len2 * 0.45)
    const p1 = { x: round2(curr.x + (v1x / len1) * r), y: round2(curr.y + (v1y / len1) * r) }
    const p2 = { x: round2(curr.x + (v2x / len2) * r), y: round2(curr.y + (v2y / len2) * r) }
    out.push(p1, ...quad(p1, curr, p2, 6))
  }
  out.push(pts[pts.length - 1]!)
  return out
}

function crossing2D(a: Vec2Mm, b: Vec2Mm, c: Vec2Mm, d: Vec2Mm): number | null {
  const rx = b.x - a.x
  const ry = b.y - a.y
  const qx = d.x - c.x
  const qy = d.y - c.y
  const den = rx * qy - ry * qx
  if (Math.abs(den) < 1e-3 * Math.hypot(rx, ry) * Math.hypot(qx, qy)) return null
  const wx = c.x - a.x
  const wy = c.y - a.y
  const t = (wx * qy - wy * qx) / den
  const u = (wx * ry - wy * rx) / den
  if (t < 0 || t > 1 || u < 0 || u > 1) return null
  return t
}

/**
 * SVG paths for every wire in project order. Where a wire crosses an older one it jumps over it
 * with a small half circle, so you can tell the two apart (Wire Hop-overs v1). Wires without a
 * crossing keep the exact path of {@link buildRoundedWireSvgPath}.
 */
export function buildWireSvgPathsWithHops(
  wires: readonly {
    start: Vec2Mm
    end: Vec2Mm
    bends: readonly (readonly [number, number])[]
  }[],
  hopRadiusMm = WIRE_HOP_RADIUS_MM,
): string[] {
  const polys: Vec2Mm[][] = []
  return wires.map((w) => {
    const poly = sampleWire2D(w.start, w.end, w.bends)
    const cum = [0]
    for (let i = 1; i < poly.length; i++) {
      cum.push(cum[i - 1]! + Math.hypot(poly[i]!.x - poly[i - 1]!.x, poly[i]!.y - poly[i - 1]!.y))
    }
    const total = cum[cum.length - 1]!
    const hits: number[] = []
    for (let i = 1; i < poly.length; i++) {
      for (const other of polys) {
        for (let j = 1; j < other.length; j++) {
          const t = crossing2D(poly[i - 1]!, poly[i]!, other[j - 1]!, other[j]!)
          if (t !== null) hits.push(cum[i - 1]! + t * (cum[i]! - cum[i - 1]!))
        }
      }
    }
    polys.push(poly)
    const spans: { lo: number; hi: number }[] = []
    for (const s of hits.sort((a, b) => a - b)) {
      const lo = s - hopRadiusMm
      const hi = s + hopRadiusMm
      // Too close to a pin to jump (this also skips two wires meeting at a shared pin).
      if (lo < 0.5 || hi > total - 0.5) continue
      const last = spans[spans.length - 1]
      if (last && lo <= last.hi) last.hi = hi
      else spans.push({ lo, hi })
    }
    if (spans.length === 0) return buildRoundedWireSvgPath(w.start, w.end, w.bends)

    const at = (s: number): Vec2Mm => {
      let i = 1
      while (i < cum.length - 1 && cum[i]! < s) i++
      const len = cum[i]! - cum[i - 1]!
      const t = len < 1e-9 ? 0 : (s - cum[i - 1]!) / len
      return {
        x: round2(poly[i - 1]!.x + (poly[i]!.x - poly[i - 1]!.x) * t),
        y: round2(poly[i - 1]!.y + (poly[i]!.y - poly[i - 1]!.y) * t),
      }
    }
    let d = `M ${poly[0]!.x} ${poly[0]!.y}`
    let k = 1
    for (const sp of spans) {
      while (k < poly.length && cum[k]! <= sp.lo) {
        d += ` L ${round2(poly[k]!.x)} ${round2(poly[k]!.y)}`
        k++
      }
      const a = at(sp.lo)
      const b = at(sp.hi)
      const r = round2(Math.hypot(b.x - a.x, b.y - a.y) / 2)
      // Bulge towards the top of the screen (or the left on a vertical run).
      const dx = b.x - a.x
      const sweep = Math.abs(dx) > 1e-6 ? (dx > 0 ? 1 : 0) : b.y > a.y ? 1 : 0
      d += ` L ${a.x} ${a.y} A ${r} ${r} 0 0 ${sweep} ${b.x} ${b.y}`
      while (k < poly.length && cum[k]! < sp.hi) k++
    }
    for (; k < poly.length; k++) d += ` L ${round2(poly[k]!.x)} ${round2(poly[k]!.y)}`
    return d
  })
}
