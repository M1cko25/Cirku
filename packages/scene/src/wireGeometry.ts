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
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  TubeGeometry,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { isBreadboardPartId } from './breadboardSnap'
import type { Intersection } from 'three'
import type { Vec3, WireVisualStyle } from './camera'

const NOOP_RAYCAST = () => {}

/** Nominal jumper cable radius in metres (0.65 mm radius = ~1.3 mm cable, Jumper Wires v1). */
export const WIRE_RADIUS_M = 0.00065
/** Orange used for the selected / hovered wire outline (same as part outlines). */
export const WIRE_OUTLINE_COLOR = '#e0501f'

/** Which kind of Dupont end a wire has: a metal pin (`male`) or a socket housing (`female`). */
export type WireEndType = 'male' | 'female'

const HOUSING_W_M = 0.0025
const HOUSING_LEN_M = 0.014
const PIN_W_M = 0.00064
const PIN_LEN_M = 0.006
/** A female housing slides this far down over the male pin it is plugged onto. */
const FEMALE_SEAT_M = 0.006
/** Straight cable run behind each housing before the cable may bend. */
const STRAIGHT_STUB_M = 0.004

/** Boards whose female headers take a male jumper pin (their ICSP pins are male). */
const FEMALE_HEADER_PART_IDS: ReadonlySet<string> = new Set(['uno', 'mega2560'])

/**
 * Pick the end a jumper needs automatically (Jumper Wires v1): a breadboard hole or a female
 * header takes a male pin; a male pin (module headers, ICSP) takes a female socket.
 */
export function defaultWireEndType(partId: string, pinId: string): WireEndType {
  if (isBreadboardPartId(partId)) return 'male'
  if (FEMALE_HEADER_PART_IDS.has(partId) && !pinId.startsWith('ICSP_')) return 'male'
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

/** Where one Dupont housing sits: `base` is its front face, `axis` points along it to the cable. */
export interface JumperEnd {
  readonly type: WireEndType
  readonly base: Vec3
  readonly axis: Vec3
  /** Back of the housing, where the cable enters. */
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

/**
 * Cable control points plus the two housings. The cable starts at the back of each housing and
 * runs straight for a few millimetres before it bends, as a real jumper does.
 */
export function buildJumperPath(
  start: Vec3,
  end: Vec3,
  bends: readonly Vec3[],
  style: WireVisualStyle,
  typeA: WireEndType,
  typeB: WireEndType,
): { points: Vec3[]; endA: JumperEnd; endB: JumperEnd } {
  const base = buildWireControlPoints(start, end, bends, style)
  const endA = computeJumperEnd(start, base[1] ?? end, typeA)
  const endB = computeJumperEnd(end, base[base.length - 2] ?? start, typeB)
  const stubA: Vec3 = [
    endA.back[0] + endA.axis[0] * STRAIGHT_STUB_M,
    endA.back[1] + endA.axis[1] * STRAIGHT_STUB_M,
    endA.back[2] + endA.axis[2] * STRAIGHT_STUB_M,
  ]
  const stubB: Vec3 = [
    endB.back[0] + endB.axis[0] * STRAIGHT_STUB_M,
    endB.back[1] + endB.axis[1] * STRAIGHT_STUB_M,
    endB.back[2] + endB.axis[2] * STRAIGHT_STUB_M,
  ]
  // Drop the generated lift points (they sit inside the housings); keep arch / user bends.
  let interior: Vec3[] = base.length > 4 ? base.slice(2, -2) : []
  if (style !== 'straight') {
    const minY = Math.max(stubA[1], stubB[1]) + 0.003
    interior = interior.map((p): Vec3 => [p[0], Math.max(p[1], minY), p[2]])
  }
  if (interior.length === 0 && style === 'curved') {
    interior = [
      [(stubA[0] + stubB[0]) / 2, Math.max(stubA[1], stubB[1]) + 0.006, (stubA[2] + stubB[2]) / 2],
    ]
  }
  return { points: [endA.back, stubA, ...interior, stubB, endB.back], endA, endB }
}

const SOLID_LIFT_M = 0.0015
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
    pts = roundCorners(pts)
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

function roundCorners(pts: Vec3[]): Vec3[] {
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
  const segs = Math.min(48, Math.max(8, vecs.length * 6))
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

  for (const wire of options.wires) {
    if (wire.style === 'straight' || wire.style === 'bent') {
      const jumper = buildSolderlessPath(wire.start, wire.end, wire.bends3d, wire.style)
      const tube = buildTube(jumper.points, 'straight', WIRE_RADIUS_M, low)
      if (!tube) continue
      addCable(tube, wire)
      for (const leg of jumper.legs) {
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
      if (options.outlinedIds.has(wire.id)) addHalo(jumper.points, 'straight')
      continue
    }
    const { points, endA, endB } = buildJumperPath(
      wire.start,
      wire.end,
      wire.bends3d,
      wire.style,
      wire.endA,
      wire.endB,
    )
    const tube = buildTube(points, wire.style, WIRE_RADIUS_M, low)
    if (!tube) continue
    addCable(tube, wire)

    for (const end of [endA, endB]) {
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

  if (outlineGroup.children.length > 0) group.add(outlineGroup)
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
