import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
} from 'three'
import type { Vec3 } from './camera'
import { SCENE_DEFAULTS } from './defaults'

export interface ViewportDayNightState {
  /** Current solar hour in `[0, 24)`. */
  hourOfDay: number
  /** Whether day/night lighting overrides the default studio rig. */
  active: boolean
}

export interface ComputedSceneLighting {
  backgroundColor: string
  ambientIntensity: number
  hemiSkyColor: string
  hemiGroundColor: string
  hemiIntensity: number
  sunColor: string
  sunIntensity: number
  sunPosition: Vec3
}

export interface ViewportZoneItem {
  id: string
  name: string
  min: Vec3
  max: Vec3
  selected: boolean
  enabled: boolean
}

export interface ZoneHandleDescriptor {
  zoneId: string
  axis: 0 | 1 | 2
  sign: -1 | 1
}

/** Body of a moving object: a cylinder (person), sphere (ball) or box (car, own 3D file). */
export type ViewportBodyShape =
  | { kind: 'cylinder'; radiusM: number; heightM: number }
  | { kind: 'sphere'; radiusM: number }
  | { kind: 'box'; widthM: number; heightM: number; lengthM: number }

/** A moving object: a walking person unless `kind` says otherwise. */
export interface ViewportPersonItem {
  id: string
  name: string
  kind?: 'person' | 'car' | 'ball' | 'model'
  shape?: ViewportBodyShape
  /** Distance rolled so far (balls turn as they move). */
  rolledM?: number
  /** Imported file of a `model`. */
  modelId?: string
  glbBase64?: string
  position: Vec3
  yawRad: number
  waypoints: readonly Vec3[]
  loopMode: 'loop' | 'ping-pong' | 'once'
  visible: boolean
  selected: boolean
  isDrawingPath: boolean
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function lerpHexColor(aHex: string, bHex: string, t: number): string {
  const c = new Color(aHex).lerp(new Color(bHex), clamp(t, 0, 1))
  return `#${c.getHexString()}`
}

/**
 * Pure deterministic mapping from solar hour (`0..24`) to 3D scene lighting & sky backdrop.
 * When `active` is false, preserves Cirku's default neutral daylight studio lighting.
 */
export function computeDayNightLighting(hourOfDay: number, active: boolean): ComputedSceneLighting {
  if (!active) {
    return {
      backgroundColor: SCENE_DEFAULTS.background,
      ambientIntensity: 0.7,
      hemiSkyColor: '#ffffff',
      hemiGroundColor: '#d9dde6',
      hemiIntensity: 0.45,
      sunColor: '#ffffff',
      sunIntensity: 1.25,
      sunPosition: [0.8, 1.6, 0.9],
    }
  }

  const h = ((hourOfDay % 24) + 24) % 24
  // Sun elevation factor: 0 at night, peaks at 1.0 at 12:00, smooth twilight transition around 05:30-07:00 & 17:00-18:30
  let sunElev = 0
  if (h >= 6 && h <= 18) {
    sunElev = Math.sin(((h - 6) / 12) * Math.PI)
  }

  // Twilight warmth peaks near sunrise (6:00) and sunset (18:00)
  const dawnDist = Math.abs(h - 6)
  const duskDist = Math.abs(h - 18)
  const twilight = clamp(1 - Math.min(dawnDist, duskDist) / 1.75, 0, 1)

  // Azimuth arc from East (+X) at 06:00 through overhead at 12:00 to West (-X) at 18:00
  const sunAngle = ((h - 6) / 12) * Math.PI
  const arcRadius = 2.6
  const sunX = Math.cos(sunAngle) * arcRadius
  const sunY = Math.max(0.35, Math.sin(sunAngle) * arcRadius)
  const sunZ = 0.9

  const dayBg = '#f4f5f7'
  const twilightBg = '#e8c4a6'
  const nightBg = '#141c2e'

  let backgroundColor: string
  let sunColor: string
  let hemiSkyColor: string
  let hemiGroundColor: string

  if (sunElev > 0.05) {
    const dayFactor = clamp((sunElev - 0.05) / 0.45, 0, 1)
    backgroundColor = lerpHexColor(twilightBg, dayBg, dayFactor)
    sunColor = lerpHexColor('#ff9d5c', '#fffcf5', dayFactor)
    hemiSkyColor = lerpHexColor('#ffd2a6', '#ffffff', dayFactor)
    hemiGroundColor = lerpHexColor('#b89d8a', '#d9dde6', dayFactor)
  } else {
    backgroundColor = lerpHexColor(nightBg, twilightBg, twilight * 0.65)
    sunColor = lerpHexColor('#6c8cd5', '#ff9452', twilight)
    hemiSkyColor = lerpHexColor('#2a3b66', '#d8a582', twilight * 0.7)
    hemiGroundColor = lerpHexColor('#101524', '#6d5e57', twilight * 0.7)
  }

  const ambientIntensity = lerpNum(0.24, 0.72, sunElev) + twilight * 0.08
  const hemiIntensity = lerpNum(0.22, 0.48, sunElev)
  const sunIntensity = lerpNum(0.28, 1.35, sunElev) + twilight * 0.12

  return {
    backgroundColor,
    ambientIntensity,
    hemiSkyColor,
    hemiGroundColor,
    hemiIntensity,
    sunColor,
    sunIntensity,
    sunPosition: [
      Math.round(sunX * 1000) / 1000,
      Math.round(sunY * 1000) / 1000,
      Math.round(sunZ * 1000) / 1000,
    ],
  }
}

/**
 * Pure box resize helper: moves one face (`axis`, `sign`) of `[min, max]` to `newCoord`,
 * enforcing a minimum dimension (`minSizeM`) and clamping `min[1] >= 0` (floor plane).
 */
export function applyZoneHandleDrag(
  min: Vec3,
  max: Vec3,
  axis: 0 | 1 | 2,
  sign: -1 | 1,
  newCoord: number,
  minSizeM = 0.1,
): { min: Vec3; max: Vec3 } {
  const nextMin: Vec3 = [min[0], min[1], min[2]]
  const nextMax: Vec3 = [max[0], max[1], max[2]]

  const snapped = Math.round(newCoord * 100) / 100
  if (sign < 0) {
    let v = Math.min(snapped, nextMax[axis] - minSizeM)
    if (axis === 1) v = Math.max(0, v)
    nextMin[axis] = v
  } else {
    let v = Math.max(snapped, nextMin[axis] + minSizeM)
    if (axis === 1) v = Math.max(minSizeM, v)
    nextMax[axis] = v
  }

  return { min: nextMin, max: nextMax }
}

/**
 * Build a translucent 3D box with crisp edges and 6 face-center resize handles for a selected
 * environment zone (`World and Custom Parts v1` section A).
 */
export function createZoneVisualGroup(zone: ViewportZoneItem): Group {
  const group = new Group()
  group.name = `env-zone-${zone.id}`
  group.userData.zoneId = zone.id

  const minX = Math.min(zone.min[0], zone.max[0])
  const maxX = Math.max(zone.min[0], zone.max[0])
  const minY = Math.min(zone.min[1], zone.max[1])
  const maxY = Math.max(zone.min[1], zone.max[1])
  const minZ = Math.min(zone.min[2], zone.max[2])
  const maxZ = Math.max(zone.min[2], zone.max[2])

  const sx = Math.max(0.05, maxX - minX)
  const sy = Math.max(0.05, maxY - minY)
  const sz = Math.max(0.05, maxZ - minZ)
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const cz = (minZ + maxZ) / 2

  const accentHex = zone.enabled ? '#2563eb' : '#94a3b8'

  const boxGeom = new BoxGeometry(sx, sy, sz)
  const fillMat = new MeshBasicMaterial({
    color: accentHex,
    transparent: true,
    opacity: zone.selected ? 0.14 : 0.06,
    depthWrite: false,
  })
  const fillMesh = new Mesh(boxGeom, fillMat)
  fillMesh.position.set(cx, cy, cz)
  fillMesh.raycast = () => {}
  group.add(fillMesh)

  const edgesGeom = new EdgesGeometry(boxGeom)
  const edgesMat = new LineBasicMaterial({
    color: accentHex,
    transparent: true,
    opacity: zone.selected ? 0.9 : 0.45,
  })
  const edges = new LineSegments(edgesGeom, edgesMat)
  edges.position.set(cx, cy, cz)
  edges.raycast = () => {}
  group.add(edges)

  // 6 face-center resize handles when selected
  if (zone.selected) {
    const handleDefs: Array<{ axis: 0 | 1 | 2; sign: -1 | 1; pos: Vec3 }> = [
      { axis: 0, sign: -1, pos: [minX, cy, cz] },
      { axis: 0, sign: 1, pos: [maxX, cy, cz] },
      { axis: 1, sign: -1, pos: [cx, minY, cz] },
      { axis: 1, sign: 1, pos: [cx, maxY, cz] },
      { axis: 2, sign: -1, pos: [cx, cy, minZ] },
      { axis: 2, sign: 1, pos: [cx, cy, maxZ] },
    ]
    const handleSize = clamp(Math.min(sx, sy, sz) * 0.1, 0.035, 0.08)
    for (const def of handleDefs) {
      const hGeom = new SphereGeometry(handleSize, 14, 10)
      const hMat = new MeshBasicMaterial({ color: '#e0501f' })
      const handle = new Mesh(hGeom, hMat)
      handle.position.set(def.pos[0], def.pos[1], def.pos[2])
      handle.userData.zoneHandle = {
        zoneId: zone.id,
        axis: def.axis,
        sign: def.sign,
      } satisfies ZoneHandleDescriptor
      group.add(handle)
    }
  }

  return group
}

/**
 * Build a simple neutral-grey human figure (`World and Custom Parts v1` section B)
 * matching `WalkingPersonAgent` dimensions (height 1.70 m, radius 0.25 m, origin at feet).
 */
export function createPersonFigureGroup(personId: string, selected: boolean): Group {
  const group = new Group()
  group.name = `walking-person-${personId}`
  group.userData.personId = personId

  const bodyMat = new MeshStandardMaterial({
    color: selected ? '#6b7280' : '#8c929c',
    roughness: 0.72,
    metalness: 0.08,
  })
  const accentMat = new MeshStandardMaterial({
    color: selected ? '#e0501f' : '#525866',
    roughness: 0.55,
    metalness: 0.1,
  })

  // Legs (two cylinders from y=0 to y=0.78)
  for (const xOff of [-0.09, 0.09]) {
    const leg = new Mesh(new CylinderGeometry(0.055, 0.05, 0.78, 12), bodyMat)
    leg.position.set(xOff, 0.39, 0)
    leg.castShadow = true
    leg.receiveShadow = true
    leg.userData.personId = personId
    group.add(leg)
  }

  // Torso (y=0.76 to y=1.36)
  const torso = new Mesh(new CylinderGeometry(0.18, 0.14, 0.6, 16), bodyMat)
  torso.position.set(0, 1.06, 0)
  torso.castShadow = true
  torso.receiveShadow = true
  torso.userData.personId = personId
  group.add(torso)

  // Head (centered at y=1.55, radius 0.14 -> top at 1.69 m)
  const head = new Mesh(new SphereGeometry(0.14, 16, 12), bodyMat)
  head.position.set(0, 1.55, 0)
  head.castShadow = true
  head.receiveShadow = true
  head.userData.personId = personId
  group.add(head)

  // Forward facing indicator (small visor bar on +Z face)
  const visor = new Mesh(new BoxGeometry(0.13, 0.04, 0.04), accentMat)
  visor.position.set(0, 1.56, 0.13)
  visor.userData.personId = personId
  group.add(visor)

  // Subtle floor ring under feet
  const ring = new Mesh(new CylinderGeometry(0.24, 0.24, 0.008, 24), accentMat)
  ring.position.set(0, 0.004, 0)
  ring.userData.personId = personId
  group.add(ring)

  return group
}

function figureMesh(
  geometry: BufferGeometry,
  material: MeshStandardMaterial,
  objectId: string,
  position: Vec3 = [0, 0, 0],
): Mesh {
  const mesh = new Mesh(geometry, material)
  mesh.position.set(position[0], position[1], position[2])
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.userData.personId = objectId
  return mesh
}

/** Simple unbranded car, `lengthM` long, in the greys of the walking person. Front is +Z. */
export function createCarFigureGroup(objectId: string, selected: boolean, lengthM: number): Group {
  const group = new Group()
  group.name = `moving-object-${objectId}`
  group.userData.personId = objectId

  const paint = new MeshStandardMaterial({
    color: selected ? '#6b7280' : '#8c929c',
    roughness: 0.45,
    metalness: 0.2,
  })
  const glass = new MeshStandardMaterial({ color: '#2f3542', roughness: 0.2, metalness: 0.3 })
  const tyre = new MeshStandardMaterial({ color: '#23262d', roughness: 0.9 })
  const hub = new MeshStandardMaterial({ color: '#b8bdc7', roughness: 0.5, metalness: 0.4 })
  const headlight = new MeshStandardMaterial({
    color: '#fff7dc',
    emissive: '#fff1c2',
    emissiveIntensity: 0.6,
  })
  const tailLight = new MeshStandardMaterial({
    color: '#c62828',
    emissive: '#7f1d1d',
    emissiveIntensity: 0.6,
  })
  const accent = new MeshStandardMaterial({
    color: selected ? '#e0501f' : '#525866',
    roughness: 0.6,
  })

  // Wheels stick out a little, to the full 1.8 m width. Drawn 4.2 m long, 1.8 m wide and 1.5 m tall, then scaled.
  const body = new Group()
  const add = (geometry: BufferGeometry, material: MeshStandardMaterial, position: Vec3) =>
    body.add(figureMesh(geometry, material, objectId, position))
  add(new BoxGeometry(1.72, 0.5, 4.1), paint, [0, 0.58, 0])
  add(new BoxGeometry(1.68, 0.16, 4.2), accent, [0, 0.38, 0])

  // Cabin: a box with its top edges pulled in, so the windscreens slope.
  const cabin = new BoxGeometry(1.62, 0.6, 2.3)
  const pos = cabin.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) <= 0) continue
    pos.setX(i, pos.getX(i) * 0.84)
    pos.setZ(i, pos.getZ(i) * 0.66)
  }
  cabin.computeVertexNormals()
  add(cabin, glass, [0, 1.13, -0.25])
  add(new BoxGeometry(1.4, 0.07, 1.54), paint, [0, 1.465, -0.25])

  for (const x of [-0.62, 0.62]) {
    add(new BoxGeometry(0.36, 0.14, 0.04), headlight, [x, 0.66, 2.055])
    add(new BoxGeometry(0.36, 0.12, 0.04), tailLight, [x, 0.68, -2.055])
  }
  for (const x of [-0.8, 0.8]) {
    for (const z of [-1.3, 1.3]) {
      const wheel = figureMesh(new CylinderGeometry(0.33, 0.33, 0.2, 24), tyre, objectId)
      wheel.position.set(x, 0.33, z)
      wheel.rotation.z = Math.PI / 2
      body.add(wheel)
      const cap = figureMesh(new CylinderGeometry(0.17, 0.17, 0.205, 16), hub, objectId)
      cap.position.copy(wheel.position)
      cap.rotation.z = Math.PI / 2
      body.add(cap)
    }
  }
  body.scale.setScalar(lengthM / 4.2)
  group.add(body)
  return group
}

/** Ball with two stripes, so it is visible that it rolls. `userData.roller` turns with the distance. */
export function createBallFigureGroup(objectId: string, selected: boolean, radiusM: number): Group {
  const group = new Group()
  group.name = `moving-object-${objectId}`
  group.userData.personId = objectId
  const skin = new MeshStandardMaterial({ color: selected ? '#6b7280' : '#8c929c', roughness: 0.6 })
  const stripe = new MeshStandardMaterial({ color: '#e0501f', roughness: 0.6 })

  const roller = new Group()
  roller.position.y = radiusM
  roller.add(figureMesh(new SphereGeometry(radiusM, 32, 20), skin, objectId))
  for (const turn of [0, Math.PI / 2]) {
    const band = new CylinderGeometry(radiusM * 1.006, radiusM * 1.006, radiusM * 0.12, 32, 1, true)
    const mesh = figureMesh(band, stripe, objectId)
    mesh.rotation.set(0, turn, Math.PI / 2)
    roller.add(mesh)
  }
  group.add(roller)
  group.userData.roller = roller
  return group
}

/** Turn a ball figure to match the distance it rolled. */
export function rollBallFigure(group: Group, rolledM: number, radiusM: number): void {
  const roller = group.userData.roller as Group | undefined
  if (roller && radiusM > 0) roller.rotation.x = (rolledM / radiusM) % (Math.PI * 2)
}

/** Everything that decides what the figure of a moving object looks like (not where it is). */
export function movingFigureKey(item: ViewportPersonItem): string {
  const s = item.shape
  const size = !s
    ? ''
    : s.kind === 'box'
      ? `${s.widthM}x${s.heightM}x${s.lengthM}`
      : s.kind === 'sphere'
        ? `${s.radiusM}`
        : `${s.heightM}`
  const model = item.kind === 'model' ? `${item.modelId}:${item.glbBase64?.length ?? 0}` : ''
  return `${item.kind ?? 'person'}|${item.selected}|${size}|${model}`
}

/** Figure of a moving object. For an own 3D file this is only the holder: the model loads later. */
export function createMovingFigureGroup(item: ViewportPersonItem): Group {
  const shape = item.shape
  if (item.kind === 'car' && shape?.kind === 'box') {
    return createCarFigureGroup(item.id, item.selected, shape.lengthM)
  }
  if (item.kind === 'ball' && shape?.kind === 'sphere') {
    return createBallFigureGroup(item.id, item.selected, shape.radiusM)
  }
  if (item.kind === 'model') {
    const group = new Group()
    group.name = `moving-object-${item.id}`
    group.userData.personId = item.id
    return group
  }
  const person = createPersonFigureGroup(item.id, item.selected)
  if (shape?.kind === 'cylinder') person.scale.setScalar(shape.heightM / 1.7)
  return person
}

/**
 * Build the 3D dashed path line and interactive waypoint dots for a walking person
 * (`World and Custom Parts v1` section B).
 */
export function createPersonPathGroup(
  person: ViewportPersonItem,
  previewEnd: Vec3 | null = null,
): Group {
  const group = new Group()
  group.name = `walking-person-path-${person.id}`

  const lineColor = person.selected || person.isDrawingPath ? '#e0501f' : '#64748b'
  const yLift = 0.025

  // Build polyline points
  const pts: Vec3[] = person.waypoints.map((w) => [w[0], w[1] + yLift, w[2]])
  if (person.loopMode === 'loop' && pts.length >= 2 && !person.isDrawingPath) {
    pts.push(pts[0]!)
  }
  if (person.isDrawingPath && previewEnd) {
    pts.push([previewEnd[0], previewEnd[1] + yLift, previewEnd[2]])
  }

  if (pts.length >= 2) {
    const positions: number[] = []
    for (const p of pts) {
      positions.push(p[0], p[1], p[2])
    }
    const lineGeom = new BufferGeometry()
    lineGeom.setAttribute('position', new Float32BufferAttribute(positions, 3))
    const lineMat = new LineDashedMaterial({
      color: lineColor,
      dashSize: 0.08,
      gapSize: 0.05,
      transparent: true,
      opacity: person.selected || person.isDrawingPath ? 0.95 : 0.6,
    })
    const line = new Line(lineGeom, lineMat)
    line.computeLineDistances()
    line.raycast = () => {}
    group.add(line)
  }

  // Draggable / right-clickable waypoint dots
  for (let i = 0; i < person.waypoints.length; i++) {
    const wp = person.waypoints[i]!
    const dotGeom = new SphereGeometry(
      person.selected || person.isDrawingPath ? 0.055 : 0.038,
      14,
      10,
    )
    const dotMat = new MeshBasicMaterial({
      color: i === 0 ? '#e0501f' : person.selected || person.isDrawingPath ? '#f97316' : '#64748b',
    })
    const dot = new Mesh(dotGeom, dotMat)
    dot.position.set(wp[0], wp[1] + yLift, wp[2])
    dot.userData.personWaypoint = {
      personId: person.id,
      index: i,
    }
    group.add(dot)
  }

  return group
}
