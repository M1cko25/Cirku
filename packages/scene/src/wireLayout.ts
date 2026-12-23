import { CatmullRomCurve3, Vector3 } from 'three'
import type { Vec3, WireVisualStyle } from './camera'
import {
  buildJumperPath,
  computeJointEnd,
  flatWireJointPoint,
  roundWireCorners,
  type JumperEnd,
  type WireEndType,
  type WireJoint,
} from './wireGeometry'

/**
 * Wire crossings (Wire Hop-overs v1). Wires are laid out in project order: a newer wire never
 * hides inside an older one. Where its path runs along an older wire it moves up one layer, and
 * where it crosses one it hops over in a small arch. Pure math, unit tested without WebGL.
 */

/** Nominal jumper cable radius in metres (0.65 mm radius = ~1.3 mm cable, Jumper Wires v1). */
export const WIRE_RADIUS_M = 0.00065

/** Which way a Bent wire turns between two points: auto, X first or Z first (top view). */
export type WireBendCorner = 'auto' | 'x' | 'z'

/** Height of a flat jumper above the higher of its two holes. */
export const SOLID_LIFT_M = 0.0015
/** One stacking layer: a cable diameter plus a small gap. */
export const WIRE_LAYER_STEP_M = 2 * WIRE_RADIUS_M + 0.0002
/** Centre-to-centre height a hop keeps above the wire it crosses. */
export const WIRE_HOP_CLEARANCE_M = 2 * WIRE_RADIUS_M + 0.0005
/** Half the length of a hop at its smallest. */
const HOP_HALF_MIN_M = 0.003
/** A hop never starts closer than this to a wire end, so the legs stay straight. */
const HOP_END_MARGIN_M = 0.002
/** Two cables closer than this in the top view touch. */
const TOUCH_DIST_M = 2 * WIRE_RADIUS_M
/** Parallel runs shorter than this are corners touching, not a shared path. */
const MIN_OVERLAP_M = 0.001
/** Most a curved wire is lifted to clear older wires. */
const MAX_CURVE_LIFT_M = 0.03
const CURVE_SAMPLES = 32

export interface WireLayoutInput {
  readonly id: string
  readonly start: Vec3
  readonly end: Vec3
  readonly bends3d: readonly Vec3[]
  readonly style: WireVisualStyle
  readonly endA: WireEndType
  readonly endB: WireEndType
  /** Loose lead or screw terminal at that end (Wire Joints v1). */
  readonly jointA?: WireJoint
  readonly jointB?: WireJoint
  /** Bent wires only; absent = auto. */
  readonly bendCorner?: WireBendCorner
}

/** A pre-formed solderless jumper (Straight / Bent): flat cable plus two bare legs. */
export interface LaidOutSolderless {
  readonly kind: 'solderless'
  /** Cable centre line, already a polyline (corners rounded, hops included). */
  readonly points: Vec3[]
  readonly legs: readonly { readonly top: Vec3; readonly bottom: Vec3 }[]
  /** Sleeves and bare tips at loose leads and screw terminals (Wire Joints v1). */
  readonly joints: readonly JumperEnd[]
  /** Height of the flat run (without hops). */
  readonly flatY: number
  /** Where each user bend sits on the cable, for the bend handles. */
  readonly handles: Vec3[]
}

/** A flexible Dupont jumper (Curved): spline control points plus two housings. */
export interface LaidOutJumper {
  readonly kind: 'jumper'
  /** Catmull-Rom control points of the cable. */
  readonly points: Vec3[]
  readonly endA: JumperEnd
  readonly endB: JumperEnd
  readonly handles: Vec3[]
}

export type LaidOutWire = LaidOutSolderless | LaidOutJumper

interface Seg {
  readonly ax: number
  readonly az: number
  readonly ay: number
  readonly bx: number
  readonly bz: number
  readonly by: number
}

interface Placed {
  readonly segs: Seg[]
  readonly minX: number
  readonly maxX: number
  readonly minZ: number
  readonly maxZ: number
}

function toSegs(poly: readonly Vec3[]): Seg[] {
  const segs: Seg[] = []
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1]!
    const b = poly[i]!
    if (Math.hypot(b[0] - a[0], b[2] - a[2]) < 1e-6) continue
    segs.push({ ax: a[0], ay: a[1], az: a[2], bx: b[0], by: b[1], bz: b[2] })
  }
  return segs
}

function toPlaced(poly: readonly Vec3[]): Placed {
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const p of poly) {
    minX = Math.min(minX, p[0])
    maxX = Math.max(maxX, p[0])
    minZ = Math.min(minZ, p[2])
    maxZ = Math.max(maxZ, p[2])
  }
  return { segs: toSegs(poly), minX, maxX, minZ, maxZ }
}

function boxesTouch(a: Placed, b: Placed): boolean {
  return (
    a.minX - TOUCH_DIST_M <= b.maxX &&
    b.minX - TOUCH_DIST_M <= a.maxX &&
    a.minZ - TOUCH_DIST_M <= b.maxZ &&
    b.minZ - TOUCH_DIST_M <= a.maxZ
  )
}

/** Proper crossing of two segments in the top view: parameters along each, or null. */
export function crossSegments2D(s: Seg, o: Seg): { t: number; u: number } | null {
  const rx = s.bx - s.ax
  const rz = s.bz - s.az
  const qx = o.bx - o.ax
  const qz = o.bz - o.az
  const den = rx * qz - rz * qx
  const lr = Math.hypot(rx, rz)
  const lq = Math.hypot(qx, qz)
  if (Math.abs(den) < 1e-3 * lr * lq) return null // parallel
  const wx = o.ax - s.ax
  const wz = o.az - s.az
  const t = (wx * qz - wz * qx) / den
  const u = (wx * rz - wz * rx) / den
  if (t < 0 || t > 1 || u < 0 || u > 1) return null
  return { t, u }
}

/**
 * Length over which two nearly parallel segments run on top of each other (closer than a cable
 * width) in the top view, and where along `s` that shared run is. Zero if they don't.
 */
export function parallelOverlap2D(s: Seg, o: Seg): { length: number; t0: number; t1: number } {
  const rx = s.bx - s.ax
  const rz = s.bz - s.az
  const len = Math.hypot(rx, rz)
  const none = { length: 0, t0: 0, t1: 0 }
  if (len < 1e-6) return none
  const ux = rx / len
  const uz = rz / len
  const qx = o.bx - o.ax
  const qz = o.bz - o.az
  const lq = Math.hypot(qx, qz)
  if (lq < 1e-6) return none
  if (Math.abs(ux * qz - uz * qx) / lq > 0.05) return none // not parallel (~3 degrees)
  // Perpendicular distance of o's start from s's line.
  const d = Math.abs((o.ax - s.ax) * uz - (o.az - s.az) * ux)
  if (d >= TOUCH_DIST_M) return none
  const p0 = (o.ax - s.ax) * ux + (o.az - s.az) * uz
  const p1 = (o.bx - s.ax) * ux + (o.bz - s.az) * uz
  const lo = Math.max(0, Math.min(p0, p1))
  const hi = Math.min(len, Math.max(p0, p1))
  if (hi - lo <= 0) return none
  return { length: hi - lo, t0: lo / len, t1: hi / len }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** Corner points of a Bent wire through the user bends, choosing each corner. */
function bentRoute(
  start: Vec3,
  end: Vec3,
  bends: readonly Vec3[],
  y: number,
  corner: WireBendCorner,
  placed: readonly Placed[],
): Vec3[] {
  const flat = (p: Vec3): Vec3 => [p[0], y, p[2]]
  const pts: Vec3[] = [flat(start)]
  for (const t of [...bends.map(flat), flat(end)]) {
    const prev = pts[pts.length - 1]!
    if (Math.abs(t[0] - prev[0]) > 1e-4 && Math.abs(t[2] - prev[2]) > 1e-4) {
      const xFirst: Vec3 = [t[0], y, prev[2]]
      const zFirst: Vec3 = [prev[0], y, t[2]]
      let pick = corner === 'z' ? zFirst : xFirst
      if (corner === 'auto') {
        const cx = countConflicts([prev, xFirst, t], placed)
        const cz = countConflicts([prev, zFirst, t], placed)
        pick = cz < cx ? zFirst : xFirst
      }
      pts.push(pick)
    }
    pts.push(t)
  }
  return pts
}

/** How many older-wire crossings and shared runs a candidate route has (auto corner). */
function countConflicts(route: readonly Vec3[], placed: readonly Placed[]): number {
  const mine = toPlaced(route)
  let n = 0
  for (const p of placed) {
    if (!boxesTouch(mine, p)) continue
    for (const s of mine.segs) {
      for (const o of p.segs) {
        if (crossSegments2D(s, o)) n += 1
        else if (parallelOverlap2D(s, o).length > MIN_OVERLAP_M) n += 3
      }
    }
  }
  return n
}

/** Lowest flat height at or above `y0` that doesn't share a path with an older wire. */
function stackHeight(route: readonly Vec3[], y0: number, placed: readonly Placed[]): number {
  const mine = toPlaced(route)
  const heights: number[] = []
  for (const p of placed) {
    if (!boxesTouch(mine, p)) continue
    for (const s of mine.segs) {
      for (const o of p.segs) {
        const ov = parallelOverlap2D(s, o)
        if (ov.length > MIN_OVERLAP_M) heights.push(Math.max(o.ay, o.by))
      }
    }
  }
  heights.sort((a, b) => a - b)
  let y = y0
  for (const h of heights) {
    if (Math.abs(y - h) < WIRE_LAYER_STEP_M - 1e-7) y = h + WIRE_LAYER_STEP_M
  }
  return y
}

interface Hop {
  /** Arc length (top view) of the crossing along the wire. */
  readonly s: number
  readonly height: number
}

function cumulative2D(pts: readonly Vec3[]): number[] {
  const out = [0]
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!
    const b = pts[i]!
    out.push(out[i - 1]! + Math.hypot(b[0] - a[0], b[2] - a[2]))
  }
  return out
}

/** Smooth 0 → 1 → 0 bump with a flat top over the middle fifth. */
function hopProfile(u: number): number {
  const v = u < 0.5 ? u / 0.4 : (1 - u) / 0.4
  const c = Math.min(1, Math.max(0, v))
  return c * c * c * (c * (c * 6 - 15) + 10)
}

/** Crossings of a flat route with older wires that are too close in height to pass. */
function findHops(route: readonly Vec3[], y: number, placed: readonly Placed[]): Hop[] {
  const mine = toPlaced(route)
  const cum = cumulative2D(route)
  const hops: Hop[] = []
  // mine.segs skips zero-length pieces; walk the route to keep arc lengths aligned.
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!
    const b = route[i]!
    const segLen = cum[i]! - cum[i - 1]!
    if (segLen < 1e-6) continue
    const s: Seg = { ax: a[0], ay: a[1], az: a[2], bx: b[0], by: b[1], bz: b[2] }
    for (const p of placed) {
      if (!boxesTouch(mine, p)) continue
      for (const o of p.segs) {
        const hit = crossSegments2D(s, o)
        if (!hit) continue
        const oy = lerp(o.ay, o.by, hit.u)
        if (Math.abs(oy - y) >= WIRE_HOP_CLEARANCE_M) continue
        hops.push({ s: cum[i - 1]! + hit.t * segLen, height: oy + WIRE_HOP_CLEARANCE_M })
      }
    }
  }
  return hops
}

/** The flat route with every hop lifted in, as a dense polyline. */
function applyHops(route: readonly Vec3[], y: number, hops: readonly Hop[]): Vec3[] {
  if (hops.length === 0) return [...route]
  const cum = cumulative2D(route)
  const total = cum[cum.length - 1]!
  const spans = hops
    .map((h) => {
      const half = Math.max(HOP_HALF_MIN_M, (h.height - y) * 2.2)
      return {
        lo: Math.max(HOP_END_MARGIN_M, h.s - half),
        hi: Math.min(total - HOP_END_MARGIN_M, h.s + half),
        height: h.height,
      }
    })
    .filter((sp) => sp.hi - sp.lo > 1e-4)
    .sort((a, b) => a.lo - b.lo)
  // Merge hops that overlap into one longer hop at the higher height.
  const merged: { lo: number; hi: number; height: number }[] = []
  for (const sp of spans) {
    const last = merged[merged.length - 1]
    if (last && sp.lo <= last.hi) {
      last.hi = Math.max(last.hi, sp.hi)
      last.height = Math.max(last.height, sp.height)
    } else merged.push({ ...sp })
  }
  if (merged.length === 0) return [...route]

  const samples = new Set<number>(cum)
  for (const sp of merged) {
    for (let k = 0; k <= 12; k++) samples.add(sp.lo + ((sp.hi - sp.lo) * k) / 12)
  }
  const sorted = [...samples].sort((a, b) => a - b)
  const out: Vec3[] = []
  let seg = 1
  for (const s of sorted) {
    while (seg < cum.length - 1 && cum[seg]! < s) seg += 1
    const a = route[seg - 1]!
    const b = route[seg]!
    const len = cum[seg]! - cum[seg - 1]!
    const t = len < 1e-9 ? 0 : Math.min(1, Math.max(0, (s - cum[seg - 1]!) / len))
    let lift = 0
    for (const sp of merged) {
      if (s <= sp.lo || s >= sp.hi) continue
      lift = Math.max(lift, (sp.height - y) * hopProfile((s - sp.lo) / (sp.hi - sp.lo)))
    }
    const p: Vec3 = [lerp(a[0], b[0], t), y + lift, lerp(a[2], b[2], t)]
    const prev = out[out.length - 1]
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]) > 1e-7) out.push(p)
  }
  return out
}

function layoutSolderless(wire: WireLayoutInput, placed: readonly Placed[]): LaidOutSolderless {
  // At a joint the leg comes down in front of the part, where the sleeve or bare tip ends.
  const w = {
    ...wire,
    start: flatWireJointPoint(wire.start, wire.jointA),
    end: flatWireJointPoint(wire.end, wire.jointB),
  }
  const joints: JumperEnd[] = []
  if (wire.jointA) joints.push(computeJointEnd(wire.start, wire.jointA))
  if (wire.jointB) joints.push(computeJointEnd(wire.end, wire.jointB))
  const y0 = Math.max(w.start[1], w.end[1]) + SOLID_LIFT_M
  const corner = w.bendCorner ?? 'auto'
  const routeAt = (y: number): Vec3[] =>
    w.style === 'bent'
      ? bentRoute(w.start, w.end, w.bends3d, y, corner, placed)
      : [
          [w.start[0], y, w.start[2]],
          [w.end[0], y, w.end[2]],
        ]
  const y = stackHeight(routeAt(y0), y0, placed)
  let route = routeAt(y)
  if (w.style === 'bent') route = roundWireCorners(route)
  const points = applyHops(route, y, findHops(route, y, placed))
  return {
    kind: 'solderless',
    points,
    joints,
    flatY: y,
    legs: [
      { top: [w.start[0], y, w.start[2]], bottom: w.start },
      { top: [w.end[0], y, w.end[2]], bottom: w.end },
    ],
    handles: w.style === 'bent' ? w.bends3d.map((b): Vec3 => [b[0], y, b[2]]) : [],
  }
}

/** The rendered centre line of a curved cable, as a polyline. */
export function sampleCurvedCable(points: readonly Vec3[], samples = CURVE_SAMPLES): Vec3[] {
  const vecs: Vector3[] = []
  for (const p of points) {
    const v = new Vector3(p[0], p[1], p[2])
    const prev = vecs[vecs.length - 1]
    if (!prev || prev.distanceToSquared(v) > 1e-10) vecs.push(v)
  }
  if (vecs.length < 3) return vecs.map((v): Vec3 => [v.x, v.y, v.z])
  return new CatmullRomCurve3(vecs, false, 'centripetal', 0.45)
    .getPoints(samples)
    .map((v): Vec3 => [v.x, v.y, v.z])
}

/** How far a curved cable dips into older wires where it crosses or runs along them. */
function curveDeficit(poly: readonly Vec3[], placed: readonly Placed[]): number {
  const mine = toPlaced(poly)
  let deficit = 0
  for (const p of placed) {
    if (!boxesTouch(mine, p)) continue
    for (const s of mine.segs) {
      for (const o of p.segs) {
        const hit = crossSegments2D(s, o)
        if (hit) {
          const my = lerp(s.ay, s.by, hit.t)
          const oy = lerp(o.ay, o.by, hit.u)
          if (Math.abs(my - oy) < WIRE_HOP_CLEARANCE_M) {
            deficit = Math.max(deficit, oy + WIRE_HOP_CLEARANCE_M - my)
          }
          continue
        }
        const ov = parallelOverlap2D(s, o)
        if (ov.length <= MIN_OVERLAP_M) continue
        const my = Math.max(lerp(s.ay, s.by, ov.t0), lerp(s.ay, s.by, ov.t1))
        const oy = Math.max(o.ay, o.by)
        if (Math.abs(my - oy) < WIRE_LAYER_STEP_M) {
          deficit = Math.max(deficit, oy + WIRE_LAYER_STEP_M - my)
        }
      }
    }
  }
  return deficit
}

function layoutJumper(w: WireLayoutInput, placed: readonly Placed[]): LaidOutJumper {
  const base = buildJumperPath(w.start, w.end, w.bends3d, w.style, w.endA, w.endB, {
    a: w.jointA,
    b: w.jointB,
  })
  const first = base.head
  const last = base.tail
  let interior = base.interior
  // A cable between joints bulges up in the middle, so it still leaves each joint level.
  const smooth = (w.jointA || w.jointB) && w.bends3d.length === 0
  const n = interior.length
  const share = (i: number) => (smooth ? Math.sin((Math.PI * (i + 1)) / (n + 1)) : 1)
  let lift = 0
  // Raise the arch until it clears the older wires it crosses (a few tries, capped).
  for (let k = 0; k < 4 && interior.length > 0; k++) {
    const deficit = curveDeficit(sampleCurvedCable([...first, ...interior, ...last]), placed)
    if (deficit <= 1e-6 || lift >= MAX_CURVE_LIFT_M) break
    const step = Math.min(deficit + 0.0005, MAX_CURVE_LIFT_M - lift)
    lift += step
    interior = interior.map((p, i): Vec3 => [p[0], p[1] + step * share(i), p[2]])
  }
  return {
    kind: 'jumper',
    points: [...first, ...interior, ...last],
    endA: base.endA,
    endB: base.endB,
    handles: w.bends3d.length > 0 ? interior.slice(0, w.bends3d.length) : [],
  }
}

/**
 * Lay out every wire of the scene in project order (older first). Each wire is checked only
 * against the wires before it, so adding a wire never moves the ones already there.
 */
export function layoutWires(wires: readonly WireLayoutInput[]): Map<string, LaidOutWire> {
  const out = new Map<string, LaidOutWire>()
  const placed: Placed[] = []
  for (const w of wires) {
    if (w.style === 'straight' || w.style === 'bent') {
      const laid = layoutSolderless(w, placed)
      out.set(w.id, laid)
      placed.push(toPlaced(laid.points))
    } else {
      const laid = layoutJumper(w, placed)
      out.set(w.id, laid)
      placed.push(toPlaced(sampleCurvedCable(laid.points)))
    }
  }
  return out
}

/**
 * Where a new bend goes in a wire's bend list: after the bend that starts the stretch of the
 * path (start → bends → end, top view) closest to `point`.
 */
export function bendInsertIndex(
  start: Vec3,
  end: Vec3,
  bends: readonly Vec3[],
  point: Vec3,
): number {
  const pts = [start, ...bends, end]
  let best = 0
  let bestD = Infinity
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!
    const b = pts[i]!
    const dx = b[0] - a[0]
    const dz = b[2] - a[2]
    const l2 = dx * dx + dz * dz
    const t =
      l2 < 1e-12
        ? 0
        : Math.min(1, Math.max(0, ((point[0] - a[0]) * dx + (point[2] - a[2]) * dz) / l2))
    const d = Math.hypot(point[0] - (a[0] + dx * t), point[2] - (a[2] + dz * t))
    if (d < bestD) {
      bestD = d
      best = i - 1
    }
  }
  return best
}
