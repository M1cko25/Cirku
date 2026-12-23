import {
  overWaterItem,
  sameHoseEnd,
  SENSOR_HOLDER_CLEARANCE_M,
  tankCapacityL,
  tankDepthM,
  WATER_FLOW_PART_ID,
  WATER_PUMP_PART_ID,
  WATER_VALVE_PART_ID,
  type PlantPot,
  type WaterEnd,
  type WaterHose,
  type WaterItem,
  type WaterRain,
  type WaterTank,
  type WaterTap,
} from '@cirku/project-format'
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Group,
  LineBasicMaterial,
  LineSegments,
  type Material,
  type Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  PlaneGeometry,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three'
import type { Vec3 } from './camera'

/**
 * Tanks, plant pots, taps, hoses, puddles and rain in the 3D view (Water Simulation v1, ADR-104).
 * The simulation gives the numbers; nothing here changes them.
 */

export interface ViewportWaterItemState {
  readonly litres: number
  readonly ntu: number
  readonly saltPpt: number
  readonly soilMoisturePct: number
  readonly leak: 'off' | 'drip' | 'hole'
  readonly open: boolean
}

export interface ViewportWaterPuddle {
  readonly id: string
  readonly x: number
  readonly z: number
  readonly radiusM: number
}

export interface ViewportWaterState {
  readonly items: Readonly<Record<string, ViewportWaterItemState>>
  /** Litres per minute in each hose. */
  readonly hoses: Readonly<Record<string, number>>
  readonly puddles: readonly ViewportWaterPuddle[]
}

export interface ViewportWater {
  readonly items: readonly WaterItem[]
  readonly hoses: readonly WaterHose[]
  readonly rain: WaterRain
  /** The running simulation; null shows the start values. */
  readonly state: ViewportWaterState | null
  /** Falling rain and flowing water stand still while paused. */
  readonly paused: boolean
  readonly selectedItemId: string | null
  readonly selectedHoseId: string | null
  /** "Draw hose" is on; `from` is the end already picked. */
  readonly drawing: { readonly from: WaterEnd | null } | null
}

/** Where the parts of a hose are now, also while one is being dragged. */
export interface WaterPartPlace {
  readonly partId: string
  readonly matrix: Matrix4
}

const ACCENT = '#e0501f'
const WALL_M = 0.003
const HOSE_RADIUS_M = 0.005
const CLEAR_WATER = new Color('#38a3e0')
const DIRTY_WATER = new Color('#6e4f2c')
const DRY_SOIL = new Color('#a98560')
const WET_SOIL = new Color('#3b2718')
const TAP_OUTLET: Vec3 = [0.055, 0.19, 0]
/** Fraction of a pot's height the soil comes up to. */
const SOIL_LEVEL = 0.9

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

/** Clear blue to brown; the eye sees small amounts of dirt first. */
export function waterLook(ntu: number): { color: string; opacity: number } {
  const t = Math.pow(clamp(ntu / 3000, 0, 1), 0.45)
  return {
    color: `#${CLEAR_WATER.clone().lerp(DIRTY_WATER, t).getHexString()}`,
    opacity: 0.42 + 0.53 * t,
  }
}

export function soilColor(moisturePct: number): string {
  return `#${DRY_SOIL.clone()
    .lerp(WET_SOIL, clamp(moisturePct / 100, 0, 1))
    .getHexString()}`
}

// --- Hose geometry ---------------------------------------------------------------------------

interface HoseAnchor {
  readonly position: Vector3
  /** The hose leaves (or arrives) along this way. */
  readonly via: Vector3
  /** Where the water lands under an open end, or null for an end inside a part. */
  readonly landsAtY: number | null
}

/** Point `inM` inside the rim of a tank or pot, on the side of `towards`. */
function rimPoint(item: WaterTank | PlantPot, towards: Vector3, inM: number): Vector3 {
  const [x, y, z] = item.position
  let dx = towards.x - x
  let dz = towards.z - z
  if (Math.hypot(dx, dz) < 1e-4) dz = 1
  const len = Math.hypot(dx, dz)
  dx /= len
  dz /= len
  let reach: number
  if (item.kind === 'pot' || item.shape === 'round') reach = item.widthM / 2
  else {
    const rx = Math.abs(dx) > 1e-6 ? item.widthM / 2 / Math.abs(dx) : Infinity
    const rz = Math.abs(dz) > 1e-6 ? item.depthM / 2 / Math.abs(dz) : Infinity
    reach = Math.min(rx, rz)
  }
  const at = Math.max(0, reach - inM)
  return new Vector3(x + dx * at, y + item.heightM, z + dz * at)
}

function endCenter(
  end: WaterEnd,
  items: readonly WaterItem[],
  place: (id: string) => WaterPartPlace | null,
): Vector3 | null {
  if (end.kind === 'floor') return new Vector3(...end.position)
  if (end.kind === 'item') {
    const item = items.find((i) => i.id === end.id)
    return item ? new Vector3(...item.position) : null
  }
  const at = place(end.id)
  return at ? new Vector3().setFromMatrixPosition(at.matrix) : null
}

const PART_PORTS: Readonly<Record<string, { in?: Vec3; out: Vec3 }>> = {
  [WATER_PUMP_PART_ID]: { out: [0.0105, 0.032, 0] },
  [WATER_VALVE_PART_ID]: { in: [-0.038, 0.012, 0], out: [0.038, 0.012, 0] },
  [WATER_FLOW_PART_ID]: { in: [-0.039, 0.014, 0], out: [0.039, 0.014, 0] },
}

function partAnchor(
  at: WaterPartPlace,
  side: 'in' | 'out',
  items: readonly WaterItem[],
  towards: Vector3,
): HoseAnchor | null {
  const port = PART_PORTS[at.partId]?.[side]
  if (!port) return null
  const position = new Vector3(...port).applyMatrix4(at.matrix)
  if (at.partId !== WATER_PUMP_PART_ID) {
    const beyond = new Vector3(port[0] + Math.sign(port[0]) * 0.035, port[1], port[2])
    return { position, via: beyond.applyMatrix4(at.matrix), landsAtY: null }
  }
  // Out of the tank: up and over the rim.
  const tank = items.find(
    (i): i is WaterTank => i.kind === 'tank' && overWaterItem(i, position.x, position.z),
  )
  const via = tank
    ? rimPoint(tank, towards, -0.004).add(new Vector3(0, 0.025, 0))
    : position.clone().add(new Vector3(0, 0.04, 0))
  return { position, via, landsAtY: null }
}

function fromAnchor(
  hose: WaterHose,
  hoses: readonly WaterHose[],
  items: readonly WaterItem[],
  place: (id: string) => WaterPartPlace | null,
  towards: Vector3,
): HoseAnchor | null {
  const end = hose.from
  if (end.kind === 'part') {
    const at = place(end.id)
    return at ? partAnchor(at, 'out', items, towards) : null
  }
  if (end.kind !== 'item') return null
  const item = items.find((i) => i.id === end.id)
  if (!item) return null
  const base = new Vector3(...item.position)
  if (item.kind === 'tap') {
    const position = base.clone().add(new Vector3(...TAP_OUTLET))
    return { position, via: position.clone().add(new Vector3(0, -0.035, 0)), landsAtY: null }
  }
  // Outlets sit side by side at the bottom of the right wall.
  const outlets = hoses.filter((h) => sameHoseEnd(h.from, end))
  const n = Math.max(0, outlets.indexOf(hose))
  const position = base.add(tankOutlet(item as WaterTank, n))
  return { position, via: position.clone().add(new Vector3(0.035, 0, 0)), landsAtY: null }
}

/** Outlet `n` of a tank, from the middle of its bottom. */
function tankOutlet(tank: WaterTank, n: number): Vector3 {
  const side = n === 0 ? 0 : (n % 2 === 1 ? 1 : -1) * Math.ceil(n / 2) * 0.02
  return new Vector3(tank.widthM / 2 + WALL_M + 0.012, 0.012, side)
}

function toAnchor(
  end: WaterEnd,
  items: readonly WaterItem[],
  place: (id: string) => WaterPartPlace | null,
  towards: Vector3,
): HoseAnchor | null {
  if (end.kind === 'floor') {
    const position = new Vector3(
      end.position[0],
      end.position[1] + HOSE_RADIUS_M + 0.001,
      end.position[2],
    )
    const back = towards.clone().sub(position).setY(0)
    if (back.lengthSq() < 1e-8) back.set(-1, 0, 0)
    return {
      position,
      via: position.clone().add(back.normalize().multiplyScalar(0.03)),
      landsAtY: null,
    }
  }
  if (end.kind === 'part') {
    const at = place(end.id)
    return at ? partAnchor(at, 'in', items, towards) : null
  }
  const item = items.find((i) => i.id === end.id)
  if (!item || item.kind === 'tap') return null
  const position = rimPoint(item, towards, Math.min(0.022, item.widthM / 4))
  position.y += 0.006
  return {
    position,
    via: rimPoint(item, towards, 0).add(new Vector3(0, 0.026, 0)),
    landsAtY: item.position[1],
  }
}

export interface HosePath {
  readonly points: readonly Vector3[]
  readonly end: Vector3
  /** Bottom of the tank or pot under the open end. */
  readonly landsAtY: number | null
}

/** Points a hose is drawn through, or null when one of its ends is gone. */
export function hosePath(
  hose: WaterHose,
  hoses: readonly WaterHose[],
  items: readonly WaterItem[],
  place: (id: string) => WaterPartPlace | null,
): HosePath | null {
  const a = endCenter(hose.from, items, place)
  const b = endCenter(hose.to, items, place)
  if (!a || !b) return null
  const start = fromAnchor(hose, hoses, items, place, b)
  const stop = toAnchor(hose.to, items, place, start?.position ?? a)
  if (!start || !stop) return null
  return {
    points: [start.position, start.via, hang(start.via, stop.via), stop.via, stop.position],
    end: stop.position,
    landsAtY: stop.landsAtY,
  }
}

/** Middle of a hose between two points: it hangs down, but not through the floor. */
function hang(a: Vector3, b: Vector3): Vector3 {
  const mid = a.clone().add(b).multiplyScalar(0.5)
  const flat = Math.hypot(b.x - a.x, b.z - a.z)
  mid.y = Math.max(HOSE_RADIUS_M + 0.001, mid.y - Math.min(0.12, flat * 0.22))
  return mid
}

// --- Building blocks -------------------------------------------------------------------------

function disposeTree(root: Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as Mesh
    mesh.geometry?.dispose()
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of materials as (Material & { map?: { dispose(): void } | null })[]) {
      m?.map?.dispose()
      m?.dispose()
    }
  })
}

const noRaycast = () => {}

/** Litre marks for the front of a tank; null where there is no canvas (tests). */
function scaleTexture(tank: WaterTank): CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const capacity = tankCapacityL(tank)
  // 4 to 8 numbered marks: 1, 2 or 5 times a power of ten.
  const raw = capacity / 6
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? raw
  ctx.fillStyle = '#1f2937'
  ctx.font = '600 34px system-ui, sans-serif'
  ctx.textBaseline = 'middle'
  const y = (litres: number) => 512 - (litres / capacity) * 512
  for (let l = step / 2; l < capacity * 0.985; l += step / 2) {
    const major = Math.abs(l / step - Math.round(l / step)) < 1e-6
    ctx.fillRect(0, y(l) - 2, major ? 34 : 18, 4)
    if (major && y(l) > 20 && y(l) < 494) {
      ctx.fillText(`${Number(l.toPrecision(3))}`, 42, y(l))
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

interface ItemVisual {
  readonly key: string
  readonly group: Group
  readonly water?: Mesh
  readonly soil?: MeshStandardMaterial
  readonly leak?: Group
  readonly handle?: Object3D
}

function wallPanels(tank: WaterTank): Mesh[] {
  const { widthM: w, depthM: d, heightM: h } = tank
  const glass = new MeshStandardMaterial({
    color: '#d6e8f0',
    transparent: true,
    opacity: 0.2,
    roughness: 0.08,
    metalness: 0,
    side: DoubleSide,
    depthWrite: false,
  })
  const base = new MeshStandardMaterial({
    color: '#c3d4dd',
    transparent: true,
    opacity: 0.55,
    roughness: 0.3,
    depthWrite: false,
  })
  const rim = new MeshStandardMaterial({ color: '#8fa6b3', roughness: 0.45 })
  const meshes: Mesh[] = []
  const add = (
    geometry: BufferGeometry,
    material: MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
  ) => {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(x, y, z)
    if (material !== rim) mesh.renderOrder = 4
    meshes.push(mesh)
    return mesh
  }
  if (tank.shape === 'round') {
    const r = w / 2 + WALL_M
    add(new CylinderGeometry(r, r, h, 48, 1, true), glass, 0, h / 2, 0)
    add(new CylinderGeometry(r, r, WALL_M, 48), base, 0, WALL_M / 2, 0)
    add(new TorusGeometry(r, 0.0018, 8, 48), rim, 0, h, 0).rotation.x = Math.PI / 2
    return meshes
  }
  const t = WALL_M
  add(new BoxGeometry(w + 2 * t, h, t), glass, 0, h / 2, d / 2 + t / 2)
  add(new BoxGeometry(w + 2 * t, h, t), glass, 0, h / 2, -d / 2 - t / 2)
  add(new BoxGeometry(t, h, d), glass, w / 2 + t / 2, h / 2, 0)
  add(new BoxGeometry(t, h, d), glass, -w / 2 - t / 2, h / 2, 0)
  add(new BoxGeometry(w, t, d), base, 0, t / 2 - 0.001, 0)
  const bar = 0.0032
  for (const s of [-1, 1]) {
    add(new BoxGeometry(w + 2 * t + bar, bar, bar), rim, 0, h, s * (d / 2 + t / 2))
    add(new BoxGeometry(bar, bar, d + 2 * t), rim, s * (w / 2 + t / 2), h, 0)
    for (const sz of [-1, 1]) {
      add(
        new BoxGeometry(bar * 0.7, h, bar * 0.7),
        rim,
        s * (w / 2 + t / 2),
        h / 2,
        sz * (d / 2 + t / 2),
      )
    }
  }
  return meshes
}

function createTank(tank: WaterTank): Omit<ItemVisual, 'key'> {
  const group = new Group()
  group.add(...wallPanels(tank))
  const { widthM: w, heightM: h } = tank
  const d = tank.shape === 'round' ? w : tank.depthM

  const inset = 0.0006
  const waterGeometry =
    tank.shape === 'round'
      ? new CylinderGeometry(w / 2 - inset, w / 2 - inset, 1, 48)
      : new BoxGeometry(w - 2 * inset, 1, d - 2 * inset)
  waterGeometry.translate(0, 0.5, 0)
  const water = new Mesh(
    waterGeometry,
    new MeshStandardMaterial({
      color: CLEAR_WATER,
      transparent: true,
      opacity: 0.42,
      roughness: 0.12,
      metalness: 0.05,
      depthWrite: false,
    }),
  )
  water.renderOrder = 2
  water.position.y = 0.0004
  group.add(water)

  const texture = scaleTexture(tank)
  if (texture) {
    const width = Math.min(h * 0.25, w * 0.4)
    const scale = new Mesh(
      new PlaneGeometry(width, h),
      new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
    )
    const front = tank.shape === 'round' ? w / 2 + WALL_M + 0.0008 : d / 2 + WALL_M + 0.0006
    scale.position.set(tank.shape === 'round' ? 0 : -w / 2 + width / 2 + 0.004, h / 2, front)
    scale.renderOrder = 5
    scale.raycast = noRaycast
    group.add(scale)
  }

  if (tank.lid) {
    const lid = new Mesh(
      tank.shape === 'round'
        ? new CylinderGeometry(w / 2 + 0.006, w / 2 + 0.006, 0.004, 48)
        : new BoxGeometry(w + 0.012, 0.004, d + 0.012),
      new MeshStandardMaterial({
        color: '#7f95a3',
        transparent: true,
        opacity: 0.55,
        roughness: 0.4,
        depthWrite: false,
      }),
    )
    lid.position.y = h + 0.004
    lid.renderOrder = 6
    group.add(lid)
  }

  if (tank.sensorHolder !== false) {
    // A bridge over the rim; the HC-SR04 hangs under its middle, looking down.
    const plastic = new MeshStandardMaterial({ color: '#4b5b66', roughness: 0.6 })
    const top = h + SENSOR_HOLDER_CLEARANCE_M + 0.0035
    const beam = new Mesh(new BoxGeometry(w + 2 * WALL_M + 0.008, 0.003, 0.012), plastic)
    beam.position.set(0, top, 0.011)
    beam.castShadow = true
    group.add(beam)
    for (const s of [-1, 1]) {
      const post = new Mesh(new BoxGeometry(0.004, top - h + 0.012, 0.012), plastic)
      post.position.set(s * (w / 2 + WALL_M + 0.002), (top + h - 0.012) / 2, 0.011)
      post.castShadow = true
      group.add(post)
    }
  }

  // The leak: a dark hole in the front wall and the water that runs out of it.
  const leak = new Group()
  const holeY = clamp(tank.leakHeightM ?? 0.01, 0.003, h - 0.003)
  const front = d / 2 + WALL_M
  const hole = new Mesh(
    new CircleGeometry(0.0028, 16),
    new MeshBasicMaterial({ color: '#1f2937', side: DoubleSide }),
  )
  const holeX = w * 0.25
  const holeZ = tank.shape === 'round' ? Math.sqrt(Math.max(0, (w / 2) ** 2 - holeX ** 2)) : d / 2
  hole.position.set(holeX, holeY, holeZ + WALL_M + 0.0007)
  leak.add(hole)
  const drop = holeY + tank.position[1]
  const jet = new Mesh(
    new TubeGeometry(
      new CatmullRomCurve3([
        new Vector3(holeX, holeY, front - 0.002),
        new Vector3(holeX, holeY - drop * 0.2, front + 0.012),
        new Vector3(holeX, holeY - drop * 0.98, front + 0.024),
      ]),
      12,
      0.0016,
      8,
    ),
    waterMaterial(),
  )
  jet.name = 'jet'
  jet.renderOrder = 3
  leak.add(jet)
  leak.traverse((o) => (o.raycast = noRaycast))
  group.add(leak)

  return { group, water, leak }
}

function waterMaterial(): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: CLEAR_WATER,
    transparent: true,
    opacity: 0.7,
    roughness: 0.15,
    depthWrite: false,
  })
}

function createPot(pot: PlantPot): Omit<ItemVisual, 'key'> {
  const group = new Group()
  const r = pot.widthM / 2
  const h = pot.heightM
  const clay = new MeshStandardMaterial({ color: '#b5653f', roughness: 0.85, side: DoubleSide })
  const add = (mesh: Mesh) => {
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    return mesh
  }
  add(new Mesh(new CylinderGeometry(r, r * 0.72, h, 40, 1, true), clay)).position.y = h / 2
  add(new Mesh(new CylinderGeometry(r * 0.72, r * 0.72, 0.004, 40), clay)).position.y = 0.002
  add(new Mesh(new CylinderGeometry(r * 1.07, r * 1.05, h * 0.16, 40, 1, true), clay)).position.y =
    h * 0.92
  const ring = add(new Mesh(new TorusGeometry(r * 1.035, r * 0.04, 8, 40), clay))
  ring.rotation.x = Math.PI / 2
  ring.position.y = h
  const soil = new MeshStandardMaterial({ color: DRY_SOIL, roughness: 1 })
  add(new Mesh(new CylinderGeometry(r * 0.97, r * 0.9, h * 0.1, 40), soil)).position.y =
    h * (SOIL_LEVEL - 0.05)

  // A small plant at the back, so sensors and hoses have room in front.
  const green = new MeshStandardMaterial({ color: '#4f9a4a', roughness: 0.7, side: DoubleSide })
  const stemH = h * 0.8
  const plant = new Group()
  plant.position.set(-r * 0.35, h * SOIL_LEVEL, -r * 0.35)
  const stem = new Mesh(new CylinderGeometry(r * 0.03, r * 0.045, stemH, 8), green)
  stem.position.y = stemH / 2
  stem.castShadow = true
  plant.add(stem)
  for (let i = 0; i < 6; i++) {
    const leaf = new Mesh(new SphereGeometry(r * 0.3, 12, 8), green)
    leaf.scale.set(1, 0.12, 0.45)
    const turn = (i * Math.PI * 2 * 0.382) % (Math.PI * 2)
    const up = stemH * (0.35 + 0.13 * i)
    leaf.position.set(Math.cos(turn) * r * 0.26, up, Math.sin(turn) * r * 0.26)
    leaf.rotation.set(0, -turn, 0.45)
    leaf.castShadow = true
    plant.add(leaf)
  }
  group.add(plant)
  return { group, soil }
}

function createTap(): Omit<ItemVisual, 'key'> {
  const group = new Group()
  const steel = new MeshStandardMaterial({ color: '#b9c2c9', roughness: 0.3, metalness: 0.75 })
  const blue = new MeshStandardMaterial({ color: '#2f6fb3', roughness: 0.5 })
  const add = (geometry: BufferGeometry, material: MeshStandardMaterial, at: Vec3) => {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(...at)
    mesh.castShadow = true
    group.add(mesh)
    return mesh
  }
  const [ox, oy] = TAP_OUTLET
  add(new CylinderGeometry(0.035, 0.038, 0.008, 32), steel, [0, 0.004, 0])
  add(new CylinderGeometry(0.009, 0.009, 0.215, 20), steel, [0, 0.1075, 0])
  add(new CylinderGeometry(0.007, 0.007, ox, 20), steel, [ox / 2, oy + 0.022, 0]).rotation.z =
    Math.PI / 2
  add(new SphereGeometry(0.0072, 16, 12), steel, [ox, oy + 0.022, 0])
  add(new CylinderGeometry(0.007, 0.0065, 0.022, 20), steel, [ox, oy + 0.011, 0])
  add(new CylinderGeometry(0.004, 0.004, 0.018, 12), steel, [0.018, oy + 0.036, 0])
  const handle = add(new BoxGeometry(0.046, 0.005, 0.01), blue, [0.018, oy + 0.047, 0])
  return { group, handle }
}

/** Light and dark blue bands that run along a hose while water flows. */
function flowTexture(): DataTexture {
  const n = 32
  const data = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const wave = 0.5 + 0.5 * Math.sin((i / n) * Math.PI * 2)
    data.set([40 + 70 * wave, 140 + 60 * wave, 215 + 30 * wave, 255], i * 4)
  }
  const texture = new DataTexture(data, n, 1)
  texture.wrapS = RepeatWrapping
  texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

interface HoseVisual {
  readonly key: string
  readonly group: Group
  readonly flow: Mesh
  readonly stream: Mesh | null
  readonly texture: DataTexture
  readonly landsAtY: number | null
  readonly end: Vector3
}

function hoseMaterial(selected: boolean): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: selected ? ACCENT : '#dbe7ec',
    emissive: selected ? ACCENT : '#000000',
    emissiveIntensity: selected ? 0.35 : 0,
    transparent: true,
    opacity: selected ? 0.6 : 0.42,
    roughness: 0.2,
    depthWrite: false,
  })
}

function createHose(key: string, path: HosePath, hoseId: string, selected: boolean): HoseVisual {
  const curve = new CatmullRomCurve3([...path.points], false, 'centripetal')
  const lengthM = curve.getLength()
  const segments = clamp(Math.round(lengthM / 0.008), 24, 140)
  const group = new Group()
  const tube = new Mesh(
    new TubeGeometry(curve, segments, HOSE_RADIUS_M, 12),
    hoseMaterial(selected),
  )
  tube.userData.waterHoseId = hoseId
  tube.renderOrder = 7
  group.add(tube)
  const texture = flowTexture()
  texture.repeat.set(Math.max(1, Math.round(lengthM / 0.04)), 1)
  const flow = new Mesh(
    new TubeGeometry(curve, segments, HOSE_RADIUS_M * 0.72, 8),
    new MeshStandardMaterial({ map: texture, roughness: 0.3 }),
  )
  flow.raycast = noRaycast
  flow.visible = false
  group.add(flow)
  let stream: Mesh | null = null
  if (path.landsAtY !== null) {
    const geometry = new CylinderGeometry(0.0028, 0.0022, 1, 10)
    geometry.translate(0, -0.5, 0)
    stream = new Mesh(geometry, waterMaterial())
    stream.position.copy(path.end)
    stream.raycast = noRaycast
    stream.renderOrder = 3
    stream.visible = false
    group.add(stream)
  }
  return { key, group, flow, stream, texture, landsAtY: path.landsAtY, end: path.end }
}

/** Round, but not a perfect circle. */
function puddleGeometry(): BufferGeometry {
  const geometry = new CircleGeometry(1, 48)
  const pos = geometry.getAttribute('position')
  for (let i = 1; i < pos.count; i++) {
    const a = Math.atan2(pos.getY(i), pos.getX(i))
    const r = 1 + 0.07 * Math.sin(a * 3 + 0.8) + 0.04 * Math.sin(a * 5)
    pos.setXY(i, Math.cos(a) * r, Math.sin(a) * r)
  }
  geometry.rotateX(-Math.PI / 2)
  return geometry
}

const RAIN_SHARE: Readonly<Record<WaterRain, number>> = {
  off: 0,
  light: 0.3,
  medium: 0.6,
  heavy: 1,
}
const RAIN_AREA_M = 2.4
const RAIN_TOP_M = 1.6

// --- The view --------------------------------------------------------------------------------

export class WaterView {
  readonly root = new Group()
  /** The hose being drawn: editor furniture, not part of the room. */
  readonly draftRoot = new Group()
  #water: ViewportWater | null = null
  #items = new Map<string, ItemVisual>()
  #hoses = new Map<string, HoseVisual>()
  #puddles = new Map<string, Mesh>()
  #puddleGeometry = puddleGeometry()
  #puddleMaterial = new MeshStandardMaterial({
    color: '#4aa6d8',
    transparent: true,
    opacity: 0.5,
    roughness: 0.08,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  })
  #rain: LineSegments
  #rainLevel = 0
  #maxDrops: number
  #place: (id: string) => WaterPartPlace | null
  #drag: { id: string; delta: Vector3 } | null = null
  #outline: LineSegments | null = null

  constructor(place: (id: string) => WaterPartPlace | null, lowGraphics = false) {
    this.#place = place
    this.root.name = 'cirku-water-root'
    this.draftRoot.name = 'cirku-draft-hose'
    this.#maxDrops = lowGraphics ? 220 : 900
    this.#rain = this.#createRain()
    this.root.add(this.#rain)
  }

  #createRain(): LineSegments {
    const positions = new Float32Array(this.#maxDrops * 6)
    // Spread by the golden ratio: even, and the same every time.
    for (let i = 0; i < this.#maxDrops; i++) {
      const x = ((i * 0.618034) % 1) * RAIN_AREA_M - RAIN_AREA_M / 2
      const z = ((i * 0.754878) % 1) * RAIN_AREA_M - RAIN_AREA_M / 2
      const y = ((i * 0.569841) % 1) * RAIN_TOP_M
      positions.set([x, y, z, x, y + 0.022, z], i * 6)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    const rain = new LineSegments(
      geometry,
      new LineBasicMaterial({ color: '#6d93ad', transparent: true, opacity: 0.55 }),
    )
    rain.frustumCulled = false
    rain.raycast = noRaycast
    rain.visible = false
    return rain
  }

  setLowGraphics(low: boolean): void {
    const drops = low ? 220 : 900
    if (drops === this.#maxDrops) return
    this.#maxDrops = drops
    this.root.remove(this.#rain)
    disposeTree(this.#rain)
    this.#rain = this.#createRain()
    this.root.add(this.#rain)
    this.#applyRain()
  }

  /** Items where they are drawn now: the dragged one is not where the project has it. */
  items(): readonly WaterItem[] {
    const items = this.#water?.items ?? []
    const drag = this.#drag
    if (!drag) return items
    return items.map((i) =>
      i.id === drag.id
        ? {
            ...i,
            position: drag.delta
              .clone()
              .add(new Vector3(...i.position))
              .toArray(),
          }
        : i,
    )
  }

  /** Shows a tank `delta` away from its place while it is dragged. */
  setDrag(id: string | null, delta: Vector3 = new Vector3()): void {
    this.#drag = id ? { id, delta } : null
    this.#syncItems()
    this.#syncHoses()
  }

  update(water: ViewportWater | null): void {
    this.#water = water
    this.#syncItems()
    this.#syncHoses()
    this.#syncPuddles()
    this.#applyRain()
  }

  #applyRain(): void {
    this.#rainLevel = RAIN_SHARE[this.#water?.rain ?? 'off']
    this.#rain.visible = this.#rainLevel > 0
    this.#rain.geometry.setDrawRange(0, Math.round(this.#maxDrops * this.#rainLevel) * 2)
  }

  #syncItems(): void {
    const items = this.items()
    const seen = new Set<string>()
    for (const item of items) {
      seen.add(item.id)
      // Only what changes the shape rebuilds it; levels and colours are set below.
      const key = JSON.stringify(
        item.kind === 'tank'
          ? [
              item.kind,
              item.shape,
              item.widthM,
              item.depthM,
              item.heightM,
              item.lid,
              item.sensorHolder,
              item.leakHeightM,
              item.position[1],
            ]
          : item.kind === 'pot'
            ? [item.kind, item.widthM, item.heightM]
            : [item.kind],
      )
      let visual = this.#items.get(item.id)
      if (visual?.key !== key) {
        if (visual) this.#removeItem(item.id, visual)
        const made =
          item.kind === 'tank'
            ? createTank(item)
            : item.kind === 'pot'
              ? createPot(item)
              : createTap()
        made.group.name = `water-item-${item.id}`
        made.group.traverse((o) => (o.userData.waterItemId = item.id))
        visual = { key, ...made }
        this.#items.set(item.id, visual)
        this.root.add(made.group)
      }
      visual.group.position.set(...item.position)
      this.#applyItemState(item, visual)
    }
    for (const [id, visual] of [...this.#items]) if (!seen.has(id)) this.#removeItem(id, visual)
    this.#syncOutline(items)
  }

  #applyItemState(item: WaterItem, visual: ItemVisual): void {
    const live = this.#water?.state?.items[item.id]
    if (item.kind === 'tank') {
      const litres = live?.litres ?? item.litres
      const depth = tankDepthM(item, litres)
      const look = waterLook(live?.ntu ?? item.ntu ?? 0)
      const water = visual.water!
      water.visible = depth > 0.0002
      water.scale.y = Math.max(0.0002, depth)
      const material = water.material as MeshStandardMaterial
      material.color.set(look.color)
      material.opacity = look.opacity
      const leak = live?.leak ?? item.leak ?? 'off'
      visual.leak!.visible = leak !== 'off'
      const jet = visual.leak!.getObjectByName('jet') as Mesh
      jet.visible = live !== undefined && depth > (item.leakHeightM ?? 0.01)
      ;(jet.material as MeshStandardMaterial).color.set(look.color)
      ;(jet.material as MeshStandardMaterial).opacity = leak === 'drip' ? 0.35 : 0.75
    } else if (item.kind === 'pot') {
      visual.soil!.color.set(soilColor(live?.soilMoisturePct ?? item.soilMoisturePct))
    } else {
      // Along the pipe = open, across = closed.
      visual.handle!.rotation.y = (live?.open ?? item.open !== false) ? 0 : Math.PI / 2
    }
  }

  #syncOutline(items: readonly WaterItem[]): void {
    if (this.#outline) {
      this.root.remove(this.#outline)
      disposeTree(this.#outline)
      this.#outline = null
    }
    const item = items.find((i) => i.id === this.#water?.selectedItemId)
    if (!item) return
    const size =
      item.kind === 'tap'
        ? new Vector3(0.09, 0.25, 0.08)
        : new Vector3(
            item.widthM,
            item.heightM,
            item.kind === 'tank' && item.shape === 'box' ? item.depthM : item.widthM,
          )
    size.addScalar(0.016)
    const [hx, hz] = [size.x / 2, size.z / 2]
    const [y0, y1] = [0.002, size.y]
    const c: Vec3[] = [
      [-hx, y0, -hz],
      [hx, y0, -hz],
      [hx, y0, hz],
      [-hx, y0, hz],
      [-hx, y1, -hz],
      [hx, y1, -hz],
      [hx, y1, hz],
      [-hx, y1, hz],
    ]
    const edges = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7]
    const geometry = new BufferGeometry()
    geometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(edges.flatMap((i) => c[i]!)), 3),
    )
    this.#outline = new LineSegments(geometry, new LineBasicMaterial({ color: ACCENT }))
    this.#outline.raycast = noRaycast
    this.#outline.position.set(...item.position)
    this.root.add(this.#outline)
  }

  #removeItem(id: string, visual: ItemVisual): void {
    this.root.remove(visual.group)
    disposeTree(visual.group)
    this.#items.delete(id)
  }

  /** Rebuilds the hoses whose ends moved. Cheap when nothing did. */
  #syncHoses(): void {
    const water = this.#water
    const items = this.items()
    const hoses = water?.hoses ?? []
    const seen = new Set<string>()
    for (const hose of hoses) {
      const path = hosePath(hose, hoses, items, this.#place)
      if (!path) continue
      seen.add(hose.id)
      const selected = water!.selectedHoseId === hose.id
      const key = `${selected}|${path.landsAtY}|${path.points
        .map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`)
        .join('|')}`
      let visual = this.#hoses.get(hose.id)
      if (visual?.key !== key) {
        if (visual) this.#removeHose(hose.id, visual)
        visual = createHose(key, path, hose.id, selected)
        this.#hoses.set(hose.id, visual)
        this.root.add(visual.group)
      }
      this.#applyHoseState(hose, visual, items)
    }
    for (const [id, visual] of [...this.#hoses]) if (!seen.has(id)) this.#removeHose(id, visual)
  }

  #applyHoseState(hose: WaterHose, visual: HoseVisual, items: readonly WaterItem[]): void {
    const flowing = (this.#water?.state?.hoses[hose.id] ?? 0) > 0.001
    visual.flow.visible = flowing
    if (!visual.stream || visual.landsAtY === null) return
    visual.stream.visible = flowing
    if (!flowing) return
    const target = hose.to.kind === 'item' ? hose.to.id : null
    const item = items.find((i) => i.id === target)
    let surface = visual.landsAtY
    if (item?.kind === 'tank') {
      surface += tankDepthM(item, this.#water?.state?.items[item.id]?.litres ?? item.litres)
    } else if (item?.kind === 'pot') surface += item.heightM * SOIL_LEVEL
    visual.stream.scale.y = Math.max(0.002, visual.end.y - surface)
  }

  #removeHose(id: string, visual: HoseVisual): void {
    this.root.remove(visual.group)
    disposeTree(visual.group)
    this.#hoses.delete(id)
  }

  #syncPuddles(): void {
    const puddles = this.#water?.state?.puddles ?? []
    const seen = new Set<string>()
    for (const p of puddles) {
      if (p.radiusM < 0.004) continue
      seen.add(p.id)
      let mesh = this.#puddles.get(p.id)
      if (!mesh) {
        mesh = new Mesh(this.#puddleGeometry, this.#puddleMaterial)
        mesh.raycast = noRaycast
        mesh.renderOrder = 1
        this.#puddles.set(p.id, mesh)
        this.root.add(mesh)
      }
      mesh.position.set(p.x, 0.0012, p.z)
      mesh.scale.set(p.radiusM, 1, p.radiusM)
    }
    for (const [id, mesh] of [...this.#puddles]) {
      if (seen.has(id)) continue
      this.root.remove(mesh)
      this.#puddles.delete(id)
    }
  }

  /** Every frame: hoses follow dragged parts, water runs along them and rain falls. */
  tick(dtS: number, center: Vector3 | null): void {
    const water = this.#water
    if (!water) return
    if (water.hoses.length > 0) this.#syncHoses()
    if (water.paused) return
    for (const hose of water.hoses) {
      const visual = this.#hoses.get(hose.id)
      if (visual?.flow.visible) {
        // 1.7 L/min in an 8 mm hose is about half a metre per second.
        const speed = clamp((water.state?.hoses[hose.id] ?? 0) * 0.3, 0.1, 1.2)
        visual.texture.offset.x = (visual.texture.offset.x - speed * dtS * 12) % 1
      }
    }
    if (this.#rainLevel <= 0) return
    const attribute = this.#rain.geometry.getAttribute('position') as BufferAttribute
    const positions = attribute.array as Float32Array
    const count = Math.round(this.#maxDrops * this.#rainLevel)
    const fall = 3.2 * dtS
    for (let i = 0; i < count; i++) {
      const at = i * 6 + 1
      let y = positions[at]! - fall * (0.85 + 0.3 * ((i * 0.37) % 1))
      if (y < 0) y += RAIN_TOP_M
      positions[at] = y
      positions[at + 3] = y + 0.022
    }
    attribute.needsUpdate = true
    if (center) this.#rain.position.set(center.x, 0, center.z)
  }

  /** Things a click can hit. */
  targets(): Object3D[] {
    return [...this.#items.values(), ...this.#hoses.values()].map((v) => v.group)
  }

  /** The hose being drawn, from its first end to the pointer. */
  setDraft(from: WaterEnd | null, cursor: Vec3 | null): void {
    for (const child of [...this.draftRoot.children]) {
      this.draftRoot.remove(child)
      disposeTree(child)
    }
    if (!from || !cursor) return
    const hose: WaterHose = { id: '', from, to: { kind: 'floor', position: [...cursor] } }
    const path = hosePath(hose, [...(this.#water?.hoses ?? []), hose], this.items(), this.#place)
    if (!path) return
    const curve = new CatmullRomCurve3([...path.points], false, 'centripetal')
    const tube = new Mesh(new TubeGeometry(curve, 48, HOSE_RADIUS_M, 10), hoseMaterial(true))
    tube.raycast = noRaycast
    this.draftRoot.add(tube)
  }

  dispose(): void {
    this.setDraft(null, null)
    disposeTree(this.root)
    this.root.clear()
    this.#items.clear()
    this.#hoses.clear()
    this.#puddles.clear()
    this.#puddleGeometry.dispose()
    this.#puddleMaterial.dispose()
  }
}
