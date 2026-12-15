import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CurvePath,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Line,
  LineCurve3,
  LineDashedMaterial,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  TubeGeometry,
  Vector3,
} from 'three'
import type { Vec3, WireVisualStyle } from './camera'

const NOOP_RAYCAST = () => {}

/** Nominal wire cable radius in metres (~0.95 mm radius = 1.9 mm jumper wire OD). */
export const WIRE_RADIUS_M = 0.00095
export const WIRE_SELECTED_RADIUS_M = 0.00125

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

/** Build a 3D selectable wire mesh group (cable tube + jumper end boots + optional selection halo). */
export function createWireCableGroup(options: {
  wireId: string
  start: Vec3
  end: Vec3
  bends3d: readonly Vec3[]
  color: string
  style: WireVisualStyle
  selected: boolean
  highlighted: boolean
}): Group {
  const group = new Group()
  group.name = `wire-${options.wireId}`
  group.userData.wireId = options.wireId

  const controlPts = buildWireControlPoints(
    options.start,
    options.end,
    options.bends3d,
    options.style,
  )
  const vecs = toVec3List(controlPts)
  if (vecs.length < 2) return group

  const radius = options.selected || options.highlighted ? WIRE_SELECTED_RADIUS_M : WIRE_RADIUS_M
  let tubeGeo: TubeGeometry
  if (options.style === 'curved' && vecs.length >= 3) {
    const curve = new CatmullRomCurve3(vecs, false, 'centripetal', 0.45)
    const tubularSegments = Math.min(64, Math.max(18, vecs.length * 10))
    tubeGeo = new TubeGeometry(curve, tubularSegments, radius, 8, false)
  } else {
    const path = new CurvePath<Vector3>()
    for (let i = 1; i < vecs.length; i++) {
      path.add(new LineCurve3(vecs[i - 1]!, vecs[i]!))
    }
    const tubularSegments = Math.min(48, Math.max(8, vecs.length * 6))
    tubeGeo = new TubeGeometry(path, tubularSegments, radius, 8, false)
  }

  const cableMat = new MeshStandardMaterial({
    color: new Color(options.color),
    roughness: 0.45,
    metalness: 0.05,
    emissive: options.selected
      ? new Color('#e0501f')
      : options.highlighted
        ? new Color(options.color)
        : new Color('#000000'),
    emissiveIntensity: options.selected ? 0.45 : options.highlighted ? 0.35 : 0,
  })
  const cableMesh = new Mesh(tubeGeo, cableMat)
  cableMesh.castShadow = true
  cableMesh.receiveShadow = true
  cableMesh.userData.wireId = options.wireId
  cableMesh.userData.isWireMesh = true
  group.add(cableMesh)

  // Subtle dark jumper pin boots where the cable plugs into pins/holes
  const bootGeo = new CylinderGeometry(0.00125, 0.00125, 0.0036, 8)
  const bootMat = new MeshStandardMaterial({
    color: '#27272a',
    roughness: 0.65,
    metalness: 0.1,
  })
  for (const endpoint of [options.start, options.end]) {
    const boot = new Mesh(bootGeo, bootMat)
    boot.position.set(endpoint[0], endpoint[1] + 0.0018, endpoint[2])
    boot.userData.wireId = options.wireId
    boot.userData.isWireMesh = true
    group.add(boot)
  }

  if (options.selected) {
    const haloGeo = tubeGeo.clone()
    const haloMat = new MeshBasicMaterial({
      color: '#e0501f',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    })
    const halo = new Mesh(haloGeo, haloMat)
    halo.scale.setScalar(1)
    halo.raycast = NOOP_RAYCAST
    group.add(halo)
  }

  return group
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
