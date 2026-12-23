import {
  BackSide,
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Color,
  CurvePath,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Line,
  LineBasicMaterial,
  LineCurve3,
  LineDashedMaterial,
  LatheGeometry,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { WireJointKind } from '@cirku/parts/wire-joints'
import { isBreadboardPartId, isSocketPin } from './breadboardSnap'
import type { Intersection } from 'three'
import type { Vec3, WireVisualStyle } from './camera'
import { layoutWires, SOLID_LIFT_M, WIRE_RADIUS_M, type WireBendCorner } from './wireLayout'

const NOOP_RAYCAST = () => {}

export { WIRE_RADIUS_M }
/** Orange used for the selected / hovered wire outline (same as part outlines). */
export const WIRE_OUTLINE_COLOR = '#e0501f'

/** Which kind of Dupont end a wire has: a metal pin (`male`) or a socket housing (`female`). */
export type WireEndType = 'male' | 'female'

/** A pin on a loose lead or in a screw terminal: no Dupont end, the wire goes on along `dir`. */
export interface WireJoint {
  readonly kind: WireJointKind
  /** Unit vector the wire leaves the pin along (world space). */
  readonly dir: Vec3
}

const HOUSING_W_M = 0.0025
const HOUSING_LEN_M = 0.014
const PIN_W_M = 0.00064
const PIN_LEN_M = 0.006
/** A female housing slides this far down over the male pin it is plugged onto. */
const FEMALE_SEAT_M = 0.006
/** Straight cable run behind each housing before the cable may bend. */
const STRAIGHT_STUB_M = 0.004
/** Heat-shrink sleeve: from the lead's insulation, over its 4 mm bare tip, onto the jumper cable. */
const SLEEVE_BEHIND_M = 0.0055
const SLEEVE_AHEAD_M = 0.0065
const SLEEVE_LEN_M = SLEEVE_BEHIND_M + SLEEVE_AHEAD_M
/** Leads sit as close as 1.6 mm apart, so two sleeves side by side must stay under 0.8 mm. */
const SLEEVE_RADIUS_M = 0.00079
const SLEEVE_RIM_RADIUS_M = 0.00069
/** Stripped tip at a screw terminal: this much shows, the rest is inside the block. */
const BARE_TIP_OUT_M = 0.002
const BARE_TIP_IN_M = 0.003
const BARE_TIP_RADIUS_M = 0.0004
/** How steeply a cable climbs away from a joint (height per metre outwards). */
const JOINT_RISE = 0.7
/** How far a cable goes on, and rises, before it turns back over the part it leaves. */
const TURN_BACK_M = 0.005

/**
 * Pick the end a jumper needs automatically (Jumper Wires v1): a breadboard hole or a female
 * header takes a male pin; a male pin (module headers, ICSP) takes a female socket.
 */
export function defaultWireEndType(partId: string, pinId: string): WireEndType {
  if (isBreadboardPartId(partId)) return 'male'
  if (isSocketPin(partId, pinId)) return 'male'
  return 'female'
}

/**
 * Compute 3D polyline control points between `start` and `end`, honouring optional user bends
 * and visual style (`curved`, `straight`, `bent`). Pure math — unit tested without WebGL.
 */
export function buildWireControlPoints(
  start: Vec3,
  end: Vec3,
  bends: readonly Vec3[],
  style: WireVisualStyle,
): Vec3[] {
  const dx = end[0] - start[0]
  const dy = end[1] - start[1]
  const dz = end[2] - start[2]
  const dist = Math.hypot(dx, dy, dz)

  if (dist < 1e-5 && bends.length === 0) {
    return [start, [start[0], start[1] + 0.01, start[2]]]
  }

  if (style === 'straight') {
    const stub = Math.min(0.005, dist * 0.25 + 0.002)
    return [
      start,
      [start[0], start[1] + stub, start[2]],
      ...bends,
      [end[0], end[1] + stub, end[2]],
      end,
    ]
  }

  if (style === 'bent') {
    const clearanceY = Math.max(start[1], end[1], ...bends.map((b) => b[1])) + 0.012
    const pts: Vec3[] = [start, [start[0], clearanceY, start[2]]]
    let prev: Vec3 = [start[0], clearanceY, start[2]]
    const targets: Vec3[] = [
      ...bends.map((b): Vec3 => [b[0], Math.max(b[1], clearanceY), b[2]]),
      [end[0], clearanceY, end[2]],
    ]
    for (const target of targets) {
      if (Math.abs(target[0] - prev[0]) > 1e-4 && Math.abs(target[2] - prev[2]) > 1e-4) {
        pts.push([target[0], clearanceY, prev[2]])
      }
      pts.push(target)
      prev = target
    }
    pts.push(end)
    return pts
  }

  // Default: 'curved' — arched jumper cable that lifts out of sockets and arcs gently between ends
  const archLift = Math.min(0.042, Math.max(0.014, dist * 0.26))
  const stubY = Math.min(0.014, archLift * 0.55)
  const liftStart: Vec3 = [start[0], start[1] + stubY, start[2]]
  const liftEnd: Vec3 = [end[0], end[1] + stubY, end[2]]

  if (bends.length > 0) {
    return [start, liftStart, ...bends, liftEnd, end]
  }

  const mid: Vec3 = [
    (start[0] + end[0]) / 2,
    Math.max(start[1], end[1]) + archLift,
    (start[2] + end[2]) / 2,
  ]
  return [start, liftStart, mid, liftEnd, end]
}

/** Compute total path length in metres along a list of 3D points. */
export function computePolylineLengthM(points: readonly Vec3[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  }
  return total
}

function toVec3List(points: readonly Vec3[]): Vector3[] {
  const result: Vector3[] = []
  for (const p of points) {
    const v = new Vector3(p[0], p[1], p[2])
    const prev = result[result.length - 1]
    if (!prev || prev.distanceToSquared(v) > 1e-10) {
      result.push(v)
    }
  }
  return result
}

/**
 * Where one wire end sits. Dupont housing: `base` is its front face, `axis` points along it to the
 * cable. Sleeve or bare tip (Wire Joints v1): `base` is the pin, `axis` the way the wire leaves it.
 */
export interface JumperEnd {
  readonly type: WireEndType | WireJointKind
  readonly base: Vec3
  readonly axis: Vec3
  /** Where the cable starts: the back of the housing, or the joint. */
  readonly back: Vec3
}

/**
 * Place one housing. `endpoint` is the pin / hole position and `toward` the next cable control
 * point, so the housing points along the pin (a wire into a breadboard stands up first). A male
 * housing sits on top of the hole (pin hidden inside); a female one slides down over the pin.
 */
export function computeJumperEnd(endpoint: Vec3, toward: Vec3, type: WireEndType): JumperEnd {
  let ax = toward[0] - endpoint[0]
  let ay = toward[1] - endpoint[1]
  let az = toward[2] - endpoint[2]
  const len = Math.hypot(ax, ay, az)
  if (len < 1e-6) {
    ax = 0
    ay = 1
    az = 0
  } else {
    ax /= len
    ay /= len
    az /= len
  }
  const seat = type === 'female' ? FEMALE_SEAT_M : 0
  const base: Vec3 = [endpoint[0] - ax * seat, endpoint[1] - ay * seat, endpoint[2] - az * seat]
  const back: Vec3 = [
    base[0] + ax * HOUSING_LEN_M,
    base[1] + ay * HOUSING_LEN_M,
    base[2] + az * HOUSING_LEN_M,
  ]
  return { type, base, axis: [ax, ay, az], back }
}

/** Place a sleeve or a bare tip on a pin (Wire Joints v1). */
export function computeJointEnd(pin: Vec3, joint: WireJoint): JumperEnd {
  const out = joint.kind === 'screw' ? BARE_TIP_OUT_M : 0
  return { type: joint.kind, base: pin, axis: joint.dir, back: along(pin, joint.dir, out) }
}

/** Where the leg of a flat (Straight / Bent) jumper meets a joint: just clear of the part. */
export function flatWireJointPoint(pin: Vec3, joint: WireJoint | undefined): Vec3 {
  if (!joint) return pin
  return along(pin, joint.dir, joint.kind === 'screw' ? BARE_TIP_OUT_M : SLEEVE_AHEAD_M)
}

function along(p: Vec3, dir: Vec3, m: number): Vec3 {
  return [p[0] + dir[0] * m, p[1] + dir[1] * m, p[2] + dir[2] * m]
}

/** How far the cable runs straight on before it may bend. */
function straightRunM(end: JumperEnd): number {
  return end.type === 'lead' ? SLEEVE_AHEAD_M + 0.002 : STRAIGHT_STUB_M
}

/** The straight start of a cable at one end, plus a turn when the wire has to double back. */
function cableStart(end: JumperEnd, next: Vec3): Vec3[] {
  const isJoint = end.type === 'lead' || end.type === 'screw'
  const stub = along(end.back, end.axis, straightRunM(end))
  if (!isJoint) return [end.back, stub]
  const dx = next[0] - stub[0]
  const dz = next[2] - stub[2]
  const len = Math.hypot(dx, dz)
  if (len < 1e-6 || (dx * end.axis[0] + dz * end.axis[2]) / len > 0.2) return [end.back, stub]
  const turn = along(stub, end.axis, TURN_BACK_M)
  return [end.back, stub, [turn[0], turn[1] + TURN_BACK_M, turn[2]]]
}

/**
 * The free run of a cable with a joint at one or both ends: one smooth cubic that leaves each end
 * the way its cable points. A joint points sideways, so that side also rises a little, as a stiff
 * wire does, instead of lying on the table.
 */
function jointCableRun(a: JumperEnd, stubA: Vec3, b: JumperEnd, stubB: Vec3): Vec3[] {
  const dist = Math.hypot(stubB[0] - stubA[0], stubB[1] - stubA[1], stubB[2] - stubA[2])
  const reach = Math.min(0.035, Math.max(0.012, dist * 0.4))
  const pull = (end: JumperEnd, stub: Vec3): Vec3 => {
    const p = along(stub, end.axis, reach)
    const isJoint = end.type === 'lead' || end.type === 'screw'
    return isJoint ? [p[0], p[1] + reach * JOINT_RISE, p[2]] : p
  }
  const c1 = pull(a, stubA)
  const c2 = pull(b, stubB)
  return [1, 2, 3, 4, 5].map((i): Vec3 => {
    const t = i / 6
    const u = 1 - t
    const at = (k: 0 | 1 | 2) =>
      u * u * u * stubA[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * stubB[k]
    return [at(0), at(1), at(2)]
  })
}

/**
 * Cable control points plus the two ends. The cable starts at the back of each housing and
 * runs straight for a few millimetres before it bends, as a real jumper does.
 */
export function buildJumperPath(
  start: Vec3,
  end: Vec3,
  bends: readonly Vec3[],
  style: WireVisualStyle,
  typeA: WireEndType,
  typeB: WireEndType,
  joints: { readonly a?: WireJoint; readonly b?: WireJoint } = {},
): {
  points: Vec3[]
  interior: Vec3[]
  head: Vec3[]
  tail: Vec3[]
  endA: JumperEnd
  endB: JumperEnd
} {
  const base = buildWireControlPoints(start, end, bends, style)
  const endA = joints.a
    ? computeJointEnd(start, joints.a)
    : computeJumperEnd(start, base[1] ?? end, typeA)
  const endB = joints.b
    ? computeJointEnd(end, joints.b)
    : computeJumperEnd(end, base[base.length - 2] ?? start, typeB)
  if ((joints.a || joints.b) && style === 'curved' && bends.length === 0) {
    const head = [endA.back, along(endA.back, endA.axis, straightRunM(endA))]
    const tail = [along(endB.back, endB.axis, straightRunM(endB)), endB.back]
    const interior = jointCableRun(endA, head[1]!, endB, tail[0]!)
    return { points: [...head, ...interior, ...tail], interior, head, tail, endA, endB }
  }
  // Drop the generated lift points (they sit inside the housings); keep arch / user bends.
  let interior: Vec3[] = base.length > 4 ? base.slice(2, -2) : []
  const stubA = cableStart(endA, interior[0] ?? end).at(-1)!
  const stubB = cableStart(endB, interior.at(-1) ?? start).at(-1)!
  if (style !== 'straight') {
    const minY = Math.max(stubA[1], stubB[1]) + 0.003
    interior = interior.map((p): Vec3 => [p[0], Math.max(p[1], minY), p[2]])
  }
  if (interior.length === 0 && style === 'curved') {
    interior = [
      [(stubA[0] + stubB[0]) / 2, Math.max(stubA[1], stubB[1]) + 0.006, (stubA[2] + stubB[2]) / 2],
    ]
  }
  const head = cableStart(endA, interior[0] ?? end)
  const tail = cableStart(endB, interior.at(-1) ?? start).reverse()
  return { points: [...head, ...interior, ...tail], interior, head, tail, endA, endB }
}

const LEG_RADIUS_M = 0.0003
const CORNER_R_M = 0.002

/** A solderless jumper: flat cable points plus the two bare legs (Jumper Wires v1). */
export interface SolderlessJumper {
  readonly points: Vec3[]
  readonly legs: readonly { readonly top: Vec3; readonly bottom: Vec3 }[]
}

/**
 * Straight / bent wires are pre-formed solderless jumpers: the cable runs flat at the higher end
 * plus 1.5 mm (no sag) and a bare 0.6 mm leg bends 90 degrees down into each hole, longer at the
 * lower end. Bent wires turn at right angles through the bend points, with small rounded corners.
 */
export function buildSolderlessPath(
  start: Vec3,
  end: Vec3,
  bends: readonly Vec3[],
  style: WireVisualStyle,
): SolderlessJumper {
  const y = Math.max(start[1], end[1]) + SOLID_LIFT_M
  const flat = (p: Vec3): Vec3 => [p[0], y, p[2]]
  let pts: Vec3[] = [flat(start)]
  if (style === 'bent') {
    for (const t of [...bends.map(flat), flat(end)]) {
      const prev = pts[pts.length - 1]!
      if (Math.abs(t[0] - prev[0]) > 1e-4 && Math.abs(t[2] - prev[2]) > 1e-4) {
        pts.push([t[0], y, prev[2]])
      }
      pts.push(t)
    }
    pts = roundWireCorners(pts)
  } else {
    pts.push(flat(end))
  }
  return {
    points: pts,
    legs: [
      { top: flat(start), bottom: start },
      { top: flat(end), bottom: end },
    ],
  }
}

/** Round the right-angle corners of a flat polyline (2 mm radius). */
export function roundWireCorners(pts: Vec3[]): Vec3[] {
  const out: Vec3[] = [pts[0]!]
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1]!
    const b = pts[i]!
    const c = pts[i + 1]!
    const la = Math.hypot(b[0] - a[0], b[2] - a[2])
    const lc = Math.hypot(c[0] - b[0], c[2] - b[2])
    const r = Math.min(CORNER_R_M, la / 2, lc / 2)
    if (r < 1e-5) {
      out.push(b)
      continue
    }
    const p0: Vec3 = [b[0] + ((a[0] - b[0]) / la) * r, b[1], b[2] + ((a[2] - b[2]) / la) * r]
    const p2: Vec3 = [b[0] + ((c[0] - b[0]) / lc) * r, b[1], b[2] + ((c[2] - b[2]) / lc) * r]
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const u = 1 - t
      out.push([
        u * u * p0[0] + 2 * u * t * b[0] + t * t * p2[0],
        b[1],
        u * u * p0[2] + 2 * u * t * b[2] + t * t * p2[2],
      ])
    }
  }
  out.push(pts[pts.length - 1]!)
  return out
}

export interface WireBatchItem {
  readonly id: string
  readonly start: Vec3
  readonly end: Vec3
  readonly bends3d: readonly Vec3[]
  readonly color: string
  readonly style: WireVisualStyle
  readonly endA: WireEndType
  readonly endB: WireEndType
  /** Loose lead or screw terminal at that end; replaces the Dupont end (Wire Joints v1). */
  readonly jointA?: WireJoint
  readonly jointB?: WireJoint
  /** Bent wires only; absent = auto (Wire Hop-overs v1). */
  readonly bendCorner?: WireBendCorner
}

export interface WireBatchOptions {
  readonly wires: readonly WireBatchItem[]
  /** Wires drawn with the orange outline (selected or hovered). */
  readonly outlinedIds: ReadonlySet<string>
  /** Low graphics: 6-sided cable, plain boxes for the ends, no edge lines. */
  readonly low?: boolean
}

interface WireRange {
  readonly wireId: string
  readonly endIndex: number
}

const UP = new Vector3(0, 1, 0)

function buildTube(points: readonly Vec3[], style: WireVisualStyle, radius: number, low: boolean) {
  const vecs = toVec3List(points)
  if (vecs.length < 2) return null
  const sides = low ? 6 : 8
  if (style === 'curved' && vecs.length >= 3) {
    const curve = new CatmullRomCurve3(vecs, false, 'centripetal', 0.45)
    const segs = Math.min(64, Math.max(18, vecs.length * 10))
    return new TubeGeometry(curve, low ? Math.ceil(segs / 2) : segs, radius, sides, false)
  }
  const path = new CurvePath<Vector3>()
  for (let i = 1; i < vecs.length; i++) path.add(new LineCurve3(vecs[i - 1]!, vecs[i]!))
  const segs = Math.min(160, Math.max(8, vecs.length * 4))
  return new TubeGeometry(path, low ? Math.ceil(segs / 2) : segs, radius, sides, false)
}

function endMatrix(end: JumperEnd, alongM: number): Matrix4 {
  const axis = new Vector3(end.axis[0], end.axis[1], end.axis[2])
  const q = new Quaternion().setFromUnitVectors(UP, axis)
  const pos = new Vector3(end.base[0], end.base[1], end.base[2]).addScaledVector(axis, alongM)
  return new Matrix4().compose(pos, q, new Vector3(1, 1, 1))
}

function instanced(geo: BufferGeometry, mat: MeshStandardMaterial, matrices: Matrix4[]) {
  const mesh = new InstancedMesh(geo, mat, matrices.length)
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m))
  mesh.instanceMatrix.needsUpdate = true
  mesh.castShadow = true
  mesh.userData.isWireMesh = true
  return mesh
}

function transformedEdges(edges: BufferGeometry, matrices: readonly Matrix4[]): BufferGeometry {
  const src = edges.getAttribute('position')
  const out: number[] = []
  const v = new Vector3()
  for (const m of matrices) {
    for (let i = 0; i < src.count; i++) {
      v.fromBufferAttribute(src, i).applyMatrix4(m)
      out.push(v.x, v.y, v.z)
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(out, 3))
  return geo
}

/**
 * Build every wire of the scene in one go (Jumper Wires v1): one merged cable mesh with vertex
 * colours plus instanced housings, pins and socket holes, so hundreds of wires stay a handful of
 * draw calls. Use {@link resolveWireHit} to turn a raycast hit into a wire id.
 */
export function createWireBatch(options: WireBatchOptions): Group {
  const low = options.low === true
  const group = new Group()
  group.name = 'cirku-wire-batch'

  const tubes: BufferGeometry[] = []
  const ranges: WireRange[] = []
  const housingMats: Matrix4[] = []
  const housingWires: string[] = []
  const pinMats: Matrix4[] = []
  const pinWires: string[] = []
  const holeMats: Matrix4[] = []
  const holeWires: string[] = []
  const legMats: Matrix4[] = []
  const legWires: string[] = []
  const sleeveMats: Matrix4[] = []
  const sleeveWires: string[] = []
  const sleeveColors: Color[] = []
  const tipMats: Matrix4[] = []
  const tipWires: string[] = []
  const outlineMats: Matrix4[] = []
  const outlineGroup = new Group()
  outlineGroup.name = 'cirku-wire-outlines'
  let indexTotal = 0

  const addCable = (tube: BufferGeometry, wire: WireBatchItem) => {
    const color = new Color(wire.color)
    const count = tube.getAttribute('position').count
    const colors = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      colors[i * 3] = color.r
      colors[i * 3 + 1] = color.g
      colors[i * 3 + 2] = color.b
    }
    tube.setAttribute('color', new Float32BufferAttribute(colors, 3))
    tubes.push(tube)
    indexTotal += tube.index?.count ?? 0
    ranges.push({ wireId: wire.id, endIndex: indexTotal })
  }
  const addHalo = (pts: readonly Vec3[], style: WireVisualStyle) => {
    const halo = buildTube(pts, style, WIRE_RADIUS_M + 0.0004, low)
    if (!halo) return
    const mesh = new Mesh(
      halo,
      new MeshBasicMaterial({ color: WIRE_OUTLINE_COLOR, side: BackSide }),
    )
    mesh.raycast = NOOP_RAYCAST
    outlineGroup.add(mesh)
  }

  const addJoint = (end: JumperEnd, wire: WireBatchItem) => {
    if (end.type === 'screw') {
      tipMats.push(endMatrix(end, (BARE_TIP_OUT_M - BARE_TIP_IN_M) / 2))
      tipWires.push(wire.id)
      return
    }
    sleeveMats.push(endMatrix(end, (SLEEVE_AHEAD_M - SLEEVE_BEHIND_M) / 2))
    sleeveWires.push(wire.id)
    // A shade darker than the cable, so the sleeve reads as a separate piece.
    sleeveColors.push(new Color(wire.color).multiplyScalar(0.72))
    if (options.outlinedIds.has(wire.id)) {
      addHalo(
        [along(end.base, end.axis, -SLEEVE_BEHIND_M), along(end.base, end.axis, SLEEVE_AHEAD_M)],
        'straight',
      )
    }
  }

  const layout = layoutWires(options.wires)
  for (const wire of options.wires) {
    const laid = layout.get(wire.id)
    if (!laid) continue
    if (laid.kind === 'solderless') {
      const tube = buildTube(laid.points, 'straight', WIRE_RADIUS_M, low)
      if (!tube) continue
      addCable(tube, wire)
      for (const leg of laid.legs) {
        const len = leg.top[1] - leg.bottom[1] + WIRE_RADIUS_M
        legMats.push(
          new Matrix4().compose(
            new Vector3(leg.bottom[0], leg.bottom[1] + len / 2, leg.bottom[2]),
            new Quaternion(),
            new Vector3(1, len, 1),
          ),
        )
        legWires.push(wire.id)
      }
      for (const joint of laid.joints) addJoint(joint, wire)
      if (options.outlinedIds.has(wire.id)) addHalo(laid.points, 'straight')
      continue
    }
    const { points, endA, endB } = laid
    const tube = buildTube(points, wire.style, WIRE_RADIUS_M, low)
    if (!tube) continue
    addCable(tube, wire)

    for (const end of [endA, endB]) {
      if (end.type === 'lead' || end.type === 'screw') {
        addJoint(end, wire)
        continue
      }
      const housing = endMatrix(end, HOUSING_LEN_M / 2)
      housingMats.push(housing)
      housingWires.push(wire.id)
      if (options.outlinedIds.has(wire.id)) outlineMats.push(housing)
      if (end.type === 'male') {
        pinMats.push(endMatrix(end, -PIN_LEN_M / 2))
        pinWires.push(wire.id)
      } else if (!low) {
        holeMats.push(endMatrix(end, 0.0001))
        holeWires.push(wire.id)
      }
    }

    if (options.outlinedIds.has(wire.id)) addHalo(points, wire.style)
  }

  if (tubes.length > 0) {
    const merged = mergeGeometries(tubes, false)
    for (const t of tubes) t.dispose()
    if (merged) {
      const cable = new Mesh(
        merged,
        new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 }),
      )
      cable.castShadow = true
      cable.receiveShadow = true
      cable.userData.isWireMesh = true
      cable.userData.wireRanges = ranges
      group.add(cable)
    }
  }

  if (housingMats.length > 0) {
    const housing = instanced(
      new BoxGeometry(HOUSING_W_M, HOUSING_LEN_M, HOUSING_W_M),
      new MeshStandardMaterial({ color: '#1c1c1f', roughness: 0.6, metalness: 0.1 }),
      housingMats,
    )
    housing.userData.instanceWireIds = housingWires
    group.add(housing)

    if (!low) {
      const boxEdges = new EdgesGeometry(new BoxGeometry(HOUSING_W_M, HOUSING_LEN_M, HOUSING_W_M))
      const edges = new LineSegments(
        transformedEdges(boxEdges, housingMats),
        new LineBasicMaterial({ color: '#52525b' }),
      )
      edges.raycast = NOOP_RAYCAST
      group.add(edges)
      if (outlineMats.length > 0) {
        const outline = new LineSegments(
          transformedEdges(boxEdges, outlineMats),
          new LineBasicMaterial({ color: WIRE_OUTLINE_COLOR }),
        )
        outline.raycast = NOOP_RAYCAST
        outline.renderOrder = 4
        group.add(outline)
      }
      boxEdges.dispose()
    } else if (outlineMats.length > 0) {
      const boxEdges = new EdgesGeometry(new BoxGeometry(HOUSING_W_M, HOUSING_LEN_M, HOUSING_W_M))
      const outline = new LineSegments(
        transformedEdges(boxEdges, outlineMats),
        new LineBasicMaterial({ color: WIRE_OUTLINE_COLOR }),
      )
      outline.raycast = NOOP_RAYCAST
      group.add(outline)
      boxEdges.dispose()
    }
  }

  if (pinMats.length > 0) {
    const pins = instanced(
      new BoxGeometry(PIN_W_M, PIN_LEN_M, PIN_W_M),
      new MeshStandardMaterial({ color: '#d4d4d8', roughness: 0.3, metalness: 0.9 }),
      pinMats,
    )
    pins.userData.instanceWireIds = pinWires
    group.add(pins)
  }

  if (holeMats.length > 0) {
    const holes = instanced(
      new BoxGeometry(0.001, 0.0004, 0.001),
      new MeshStandardMaterial({ color: '#050505', roughness: 0.9, metalness: 0 }),
      holeMats,
    )
    holes.castShadow = false
    holes.userData.instanceWireIds = holeWires
    group.add(holes)
  }

  if (legMats.length > 0) {
    const legs = instanced(
      new CylinderGeometry(LEG_RADIUS_M, LEG_RADIUS_M, 1, low ? 4 : 8),
      new MeshStandardMaterial({ color: '#d4d4d8', roughness: 0.3, metalness: 0.9 }),
      legMats,
    )
    legs.userData.instanceWireIds = legWires
    group.add(legs)
  }

  if (sleeveMats.length > 0) {
    const h = SLEEVE_LEN_M / 2
    const profile = [
      new Vector2(SLEEVE_RIM_RADIUS_M, -h),
      new Vector2(SLEEVE_RADIUS_M, -h + 0.0012),
      new Vector2(SLEEVE_RADIUS_M, h - 0.0012),
      new Vector2(SLEEVE_RIM_RADIUS_M, h),
    ]
    const sleeves = instanced(
      new LatheGeometry(profile, low ? 6 : 12),
      new MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, metalness: 0 }),
      sleeveMats,
    )
    sleeveColors.forEach((c, i) => sleeves.setColorAt(i, c))
    sleeves.userData.instanceWireIds = sleeveWires
    group.add(sleeves)
  }

  if (tipMats.length > 0) {
    const tips = instanced(
      new CylinderGeometry(
        BARE_TIP_RADIUS_M,
        BARE_TIP_RADIUS_M,
        BARE_TIP_OUT_M + BARE_TIP_IN_M,
        low ? 4 : 8,
      ),
      new MeshStandardMaterial({ color: '#d4d4d8', roughness: 0.3, metalness: 0.9 }),
      tipMats,
    )
    tips.userData.instanceWireIds = tipWires
    group.add(tips)
  }

  if (outlineGroup.children.length > 0) group.add(outlineGroup)
  group.userData.wireLayout = layout
  return group
}

/** Wire id for a raycast hit on a batch built by {@link createWireBatch}, or `null`. */
export function resolveWireHit(hit: Pick<Intersection, 'object' | 'faceIndex' | 'instanceId'>) {
  const obj = hit.object
  const ids = obj.userData.instanceWireIds as string[] | undefined
  if (ids && typeof hit.instanceId === 'number') return ids[hit.instanceId] ?? null
  const ranges = obj.userData.wireRanges as WireRange[] | undefined
  if (ranges && typeof hit.faceIndex === 'number') {
    const idx = hit.faceIndex * 3
    for (const r of ranges) if (idx < r.endIndex) return r.wireId
  }
  return null
}

/** Build a dashed 3D preview line for a wire currently being drawn. */
export function createDraftWireVisual(
  start: Vec3,
  end: Vec3,
  bends3d: readonly Vec3[],
  color: string,
): Group {
  const group = new Group()
  group.name = 'cirku-draft-wire'

  const controlPts = buildWireControlPoints(start, end, bends3d, 'curved')
  const vecs = toVec3List(controlPts)
  if (vecs.length < 2) return group

  const sampled =
    vecs.length >= 3 ? new CatmullRomCurve3(vecs, false, 'centripetal', 0.45).getPoints(32) : vecs

  const positions: number[] = []
  for (const p of sampled) {
    positions.push(p.x, p.y, p.z)
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3))
  const mat = new LineDashedMaterial({
    color,
    dashSize: 0.004,
    gapSize: 0.0025,
    transparent: true,
    opacity: 0.95,
  })
  const line = new Line(geo, mat)
  line.computeLineDistances()
  line.renderOrder = 8
  line.raycast = NOOP_RAYCAST
  group.add(line)
  return group
}
