import type { SimVec3 } from '@cirku/parts/sdk'

export type PathLoopMode = 'loop' | 'ping-pong' | 'once'

/** Body of a moving object. Its origin is on the floor, under the middle; the front is +Z. */
export type MovingBodyShape =
  | { readonly kind: 'cylinder'; readonly radiusM: number; readonly heightM: number }
  | { readonly kind: 'sphere'; readonly radiusM: number }
  | {
      readonly kind: 'box'
      readonly widthM: number
      readonly heightM: number
      readonly lengthM: number
    }

/** Cylindrical + AABB bounding volume for a walking-person agent in world space. */
export interface PersonCollider {
  /** Base/feet world position `[x, y, z]` in metres. */
  readonly basePosition: SimVec3
  /** Horizontal radius of the vertical body cylinder in metres. */
  readonly radiusM: number
  /** Full standing height in metres. */
  readonly heightM: number
  /** Axis-aligned bounding box minimum corner `[x, y, z]`. */
  readonly aabbMin: SimVec3
  /** Axis-aligned bounding box maximum corner `[x, y, z]`. */
  readonly aabbMax: SimVec3
  /** Warm torso center point used for PIR cone checks. */
  readonly torsoCenter: SimVec3
}

/** Evaluated kinematic & spatial state of a walking person at virtual time `timeNs`. */
export interface WalkingPersonState {
  readonly id: string
  readonly name: string
  readonly enabled: boolean
  readonly paused: boolean
  /** Feet world position `[x, y, z]` in metres. */
  readonly position: SimVec3
  /** Instantaneous velocity vector `[vx, vy, vz]` in m/s. */
  readonly velocity: SimVec3
  /** Instantaneous scalar speed in m/s (`0` when paused, disabled, or finished). */
  readonly speedMps: number
  /** True when the agent is enabled, unpaused, and moving with speed > 0.02 m/s. */
  readonly isMoving: boolean
  /** Facing yaw angle in radians (`0` = +Z, `+PI/2` = +X). */
  readonly yawRad: number
  /** Distance rolled so far in metres, for the look of a ball. */
  readonly rolledM: number
  /** Current collider volume in world space. */
  readonly collider: PersonCollider
}

export interface WalkingPersonOptions {
  readonly id: string
  readonly name?: string
  /** Ordered 3D world waypoints in metres (`y` is feet elevation, usually `0`). */
  readonly waypoints: readonly SimVec3[]
  /** Walking speed in m/s (default: `1.2` m/s). */
  readonly speedMps?: number
  /** Path traversal mode (default: `'ping-pong'`). */
  readonly loopMode?: PathLoopMode
  /** Cylindrical body radius in metres (default: `0.25` m). */
  readonly radiusM?: number
  /** Standing height in metres (default: `1.70` m). */
  readonly heightM?: number
  /** Category reported to sensors (default: `'person'`). */
  readonly kind?: string
  /** Body used by distance sensors (default: the cylinder of `radiusM` and `heightM`). */
  readonly shape?: MovingBodyShape
  /** Gives off heat, so PIR sensors see it move (default: `true`). */
  readonly warm?: boolean
  /** Back-and-forth paths: turn around, or keep facing the same way and reverse. */
  readonly wayBack?: 'turn' | 'reverse'
  /** Start paused (default: `false`). */
  readonly paused?: boolean
  /** Whether the agent is present in the world (default: `true`). */
  readonly enabled?: boolean
}

/** Sensible default demo path: walks back and forth 1 m in front of the workbench along X. */
export const DEFAULT_WALKING_PERSON_PATH: readonly SimVec3[] = [
  [-1.5, 0, 1.0],
  [1.5, 0, 1.0],
]

const NANOS_PER_SECOND = 1_000_000_000
const MIN_MOVING_SPEED_MPS = 0.02

interface PathSegment {
  readonly from: SimVec3
  readonly to: SimVec3
  readonly lengthM: number
  readonly dir: SimVec3
  readonly startDistM: number
  readonly endDistM: number
}

function buildSegments(
  waypoints: readonly SimVec3[],
  closedLoop: boolean,
): {
  segments: PathSegment[]
  totalLengthM: number
} {
  const segments: PathSegment[] = []
  let accum = 0
  if (waypoints.length < 2) return { segments, totalLengthM: 0 }

  const count = closedLoop ? waypoints.length : waypoints.length - 1
  for (let i = 0; i < count; i++) {
    const a = waypoints[i]!
    const b = waypoints[(i + 1) % waypoints.length]!
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const dz = b[2] - a[2]
    const len = Math.hypot(dx, dy, dz)
    if (len < 1e-8) continue
    segments.push({
      from: a,
      to: b,
      lengthM: len,
      dir: [dx / len, dy / len, dz / len],
      startDistM: accum,
      endDistM: accum + len,
    })
    accum += len
  }

  return { segments, totalLengthM: accum }
}

function makeCollider(position: SimVec3, radiusM: number, heightM: number): PersonCollider {
  const [x, y, z] = position
  return {
    basePosition: position,
    radiusM,
    heightM,
    aabbMin: [x - radiusM, y, z - radiusM],
    aabbMax: [x + radiusM, y + heightM, z + radiusM],
    torsoCenter: [x, y + heightM * 0.55, z],
  }
}

/**
 * Deterministic waypoint-following agent: a walking person, or any other moving object (ADR-103).
 * Pure & UI-free: given any virtual timestamp `timeNs`, computes exact position,
 * velocity, motion state, and world-space bounding cylinder/AABB.
 */
export class WalkingPersonAgent {
  readonly id: string
  readonly name: string
  readonly radiusM: number
  readonly heightM: number

  #waypoints: readonly SimVec3[]
  #speedMps: number
  #loopMode: PathLoopMode
  #paused: boolean
  #enabled: boolean
  #segments: PathSegment[] = []
  #totalLengthM = 0
  /** Path travelled up to `#anchorNs`; pausing and speed changes move the anchor, not the object. */
  #travelledM = 0
  #anchorNs = 0n
  #kind = 'person'
  #shape: MovingBodyShape
  #warm = true
  #wayBack: 'turn' | 'reverse' = 'turn'

  constructor(options: WalkingPersonOptions) {
    this.id = options.id
    this.name = options.name ?? 'Walking Person'
    this.radiusM = Math.max(0.05, options.radiusM ?? 0.25)
    this.heightM = Math.max(0.2, options.heightM ?? 1.7)
    this.#waypoints = options.waypoints.length > 0 ? [...options.waypoints] : [[0, 0, 1]]
    this.#speedMps = Math.max(0, options.speedMps ?? 1.2)
    this.#loopMode = options.loopMode ?? 'ping-pong'
    this.#paused = options.paused ?? false
    this.#enabled = options.enabled ?? true
    this.#shape = { kind: 'cylinder', radiusM: this.radiusM, heightM: this.heightM }
    this.setBody(options)
    this.#rebuildSegments()
  }

  get waypoints(): readonly SimVec3[] {
    return this.#waypoints
  }

  get speedMps(): number {
    return this.#speedMps
  }

  get loopMode(): PathLoopMode {
    return this.#loopMode
  }

  get paused(): boolean {
    return this.#paused
  }

  get enabled(): boolean {
    return this.#enabled
  }

  setWaypoints(waypoints: readonly SimVec3[]): void {
    this.#waypoints = waypoints.length > 0 ? [...waypoints] : [[0, 0, 1]]
    this.#rebuildSegments()
  }

  get kind(): string {
    return this.#kind
  }

  get shape(): MovingBodyShape {
    return this.#shape
  }

  get warm(): boolean {
    return this.#warm
  }

  setBody(body: Pick<WalkingPersonOptions, 'kind' | 'shape' | 'warm' | 'wayBack'>): void {
    this.#kind = body.kind ?? this.#kind
    this.#shape = body.shape ?? this.#shape
    this.#warm = body.warm ?? this.#warm
    this.#wayBack = body.wayBack ?? this.#wayBack
  }

  #travelAt(timeNs: bigint): number {
    if (this.#paused) return this.#travelledM
    const elapsedSec = Number(timeNs - this.#anchorNs) / NANOS_PER_SECOND
    return Math.max(0, this.#travelledM + elapsedSec * this.#speedMps)
  }

  #moveAnchor(timeNs: bigint): void {
    this.#travelledM = this.#travelAt(timeNs)
    this.#anchorNs = timeNs
  }

  /** Change the speed from `atTimeNs` on; the object carries on from where it is. */
  setSpeedMps(speedMps: number, atTimeNs: bigint = 0n): void {
    this.#moveAnchor(atTimeNs)
    this.#speedMps = Math.max(0, Number.isFinite(speedMps) ? speedMps : 0)
  }

  setLoopMode(mode: PathLoopMode): void {
    this.#loopMode = mode
    this.#rebuildSegments()
  }

  setPaused(paused: boolean, atTimeNs: bigint = 0n): void {
    this.#moveAnchor(atTimeNs)
    this.#paused = paused
  }

  setEnabled(enabled: boolean): void {
    this.#enabled = enabled
  }

  /** Evaluate the person's exact deterministic state at virtual timestamp `timeNs`. */
  evaluate(timeNs: bigint): WalkingPersonState {
    const rawTravelM = this.#travelAt(timeNs)

    // Degenerate single-waypoint or zero-length path
    if (this.#segments.length === 0 || this.#totalLengthM <= 0) {
      const pos = this.#waypoints[0] ?? ([0, 0, 1] as SimVec3)
      return {
        id: this.id,
        name: this.name,
        enabled: this.#enabled,
        paused: this.#paused,
        position: pos,
        velocity: [0, 0, 0],
        speedMps: 0,
        isMoving: false,
        yawRad: 0,
        rolledM: 0,
        collider: makeCollider(pos, ...this.#extent()),
      }
    }

    let distAlongPath = 0
    let movingReverse = false
    let finished = false

    if (this.#loopMode === 'once') {
      if (rawTravelM >= this.#totalLengthM) {
        distAlongPath = this.#totalLengthM
        finished = true
      } else {
        distAlongPath = rawTravelM
      }
    } else if (this.#loopMode === 'loop') {
      distAlongPath = rawTravelM % this.#totalLengthM
    } else {
      // 'ping-pong': 0 -> L -> 0 -> L ...
      const cycle = this.#totalLengthM * 2
      const phase = rawTravelM % cycle
      if (phase <= this.#totalLengthM) {
        distAlongPath = phase
        movingReverse = false
      } else {
        distAlongPath = cycle - phase
        movingReverse = true
      }
    }

    // Locate active segment
    let seg = this.#segments[this.#segments.length - 1]!
    for (const candidate of this.#segments) {
      if (distAlongPath <= candidate.endDistM + 1e-12) {
        seg = candidate
        break
      }
    }

    const localDist = Math.min(seg.lengthM, Math.max(0, distAlongPath - seg.startDistM))
    const t = seg.lengthM > 0 ? localDist / seg.lengthM : 0
    const pos: SimVec3 = [
      seg.from[0] + (seg.to[0] - seg.from[0]) * t,
      seg.from[1] + (seg.to[1] - seg.from[1]) * t,
      seg.from[2] + (seg.to[2] - seg.from[2]) * t,
    ]

    const dirSign = movingReverse ? -1 : 1
    const dirX = seg.dir[0] * dirSign
    const dirY = seg.dir[1] * dirSign
    const dirZ = seg.dir[2] * dirSign
    // Reversing: the front keeps pointing along the path while the object drives back.
    const facing = movingReverse && this.#wayBack === 'reverse' ? -1 : 1
    const yawRad = Math.atan2(dirX * facing, dirZ * facing)

    const effectiveSpeed = !this.#enabled || this.#paused || finished ? 0 : this.#speedMps
    const velocity: SimVec3 = [dirX * effectiveSpeed, dirY * effectiveSpeed, dirZ * effectiveSpeed]

    return {
      id: this.id,
      name: this.name,
      enabled: this.#enabled,
      paused: this.#paused,
      position: pos,
      velocity,
      speedMps: effectiveSpeed,
      isMoving: effectiveSpeed >= MIN_MOVING_SPEED_MPS,
      yawRad,
      rolledM: this.#loopMode === 'once' ? distAlongPath : rawTravelM,
      collider: makeCollider(pos, ...this.#extent()),
    }
  }

  /** Radius and height of an upright cylinder around the body. */
  #extent(): [radiusM: number, heightM: number] {
    const s = this.#shape
    if (s.kind === 'cylinder') return [s.radiusM, s.heightM]
    if (s.kind === 'sphere') return [s.radiusM, s.radiusM * 2]
    return [Math.hypot(s.widthM, s.lengthM) / 2, s.heightM]
  }

  /** Nearest hit of a ray (unit `direction`) on the body, or `null`. */
  intersectRay(
    state: WalkingPersonState,
    origin: SimVec3,
    direction: SimVec3,
    maxRangeM: number,
  ): number | null {
    const s = this.#shape
    if (s.kind === 'cylinder') {
      return intersectRayCylinder(origin, direction, state.collider, maxRangeM)
    }
    const [x, y, z] = state.position
    if (s.kind === 'sphere') {
      return intersectRaySphere(origin, direction, [x, y + s.radiusM, z], s.radiusM, maxRangeM)
    }
    const cos = Math.cos(state.yawRad)
    const sin = Math.sin(state.yawRad)
    const toLocal = (vx: number, vy: number, vz: number): SimVec3 => [
      vx * cos - vz * sin,
      vy,
      vx * sin + vz * cos,
    ]
    return intersectRayAabb(
      toLocal(origin[0] - x, origin[1] - y, origin[2] - z),
      toLocal(...direction),
      [-s.widthM / 2, 0, -s.lengthM / 2],
      [s.widthM / 2, s.heightM, s.lengthM / 2],
      maxRangeM,
    )
  }

  /**
   * Points a PIR sensor looks for, each with the radius of warm surface around it. A box is wide,
   * so its corners and sides count too: a car nose entering the view is enough.
   */
  warmPoints(state: WalkingPersonState): { point: SimVec3; radiusM: number }[] {
    const s = this.#shape
    const [x, y, z] = state.position
    if (s.kind !== 'box') {
      return [{ point: state.collider.torsoCenter, radiusM: state.collider.radiusM }]
    }
    const cos = Math.cos(state.yawRad)
    const sin = Math.sin(state.yawRad)
    const points: { point: SimVec3; radiusM: number }[] = []
    for (const i of [-1, 0, 1]) {
      for (const k of [-1, 0, 1]) {
        const lx = (i * s.widthM) / 2
        const lz = (k * s.lengthM) / 2
        points.push({
          point: [x + lx * cos + lz * sin, y + s.heightM / 2, z - lx * sin + lz * cos],
          radiusM: 0,
        })
      }
    }
    return points
  }

  #rebuildSegments(): void {
    const built = buildSegments(this.#waypoints, this.#loopMode === 'loop')
    this.#segments = built.segments
    this.#totalLengthM = built.totalLengthM
  }
}

/** Create a walking-person agent on the default demo path (usable from code/tests without UI). */
export function createDefaultDemoWalkingPerson(
  overrides: Partial<WalkingPersonOptions> = {},
): WalkingPersonAgent {
  return new WalkingPersonAgent({
    id: overrides.id ?? 'person-demo',
    name: overrides.name ?? 'Demo Person',
    waypoints: overrides.waypoints ?? DEFAULT_WALKING_PERSON_PATH,
    speedMps: overrides.speedMps ?? 1.2,
    loopMode: overrides.loopMode ?? 'ping-pong',
    radiusM: overrides.radiusM ?? 0.25,
    heightM: overrides.heightM ?? 1.7,
    paused: overrides.paused ?? false,
    enabled: overrides.enabled ?? true,
  })
}

/**
 * Analytic ray intersection against a vertical cylinder (`basePosition`, `radiusM`, `heightM`).
 * `direction` must be a unit vector. Returns nearest hit distance `t` in `[0, maxRangeM]` or `null`.
 */
export function intersectRayCylinder(
  origin: SimVec3,
  direction: SimVec3,
  collider: Pick<PersonCollider, 'basePosition' | 'radiusM' | 'heightM'>,
  maxRangeM: number,
): number | null {
  const [ox, oy, oz] = origin
  const [dx, dy, dz] = direction
  const [cx, yMin, cz] = collider.basePosition
  const yMax = yMin + collider.heightM
  const r = collider.radiusM
  const rSq = r * r

  const relX = ox - cx
  const relZ = oz - cz

  // If ray starts inside the cylinder, hit distance is 0.
  if (relX * relX + relZ * relZ <= rSq && oy >= yMin && oy <= yMax) {
    return 0
  }

  let bestT: number | null = null
  const consider = (t: number) => {
    if (t < 0 || t > maxRangeM) return
    if (bestT === null || t < bestT) bestT = t
  }

  // 1. Curved side wall
  const a = dx * dx + dz * dz
  if (a > 1e-12) {
    const b = 2 * (relX * dx + relZ * dz)
    const c = relX * relX + relZ * relZ - rSq
    const disc = b * b - 4 * a * c
    if (disc >= 0) {
      const sqrtDisc = Math.sqrt(disc)
      const t1 = (-b - sqrtDisc) / (2 * a)
      const t2 = (-b + sqrtDisc) / (2 * a)
      for (const t of [t1, t2]) {
        if (t >= 0 && t <= maxRangeM) {
          const yHit = oy + t * dy
          if (yHit >= yMin && yHit <= yMax) {
            consider(t)
          }
        }
      }
    }
  }

  // 2. Top & bottom circular caps
  if (Math.abs(dy) > 1e-12) {
    for (const yCap of [yMin, yMax]) {
      const t = (yCap - oy) / dy
      if (t >= 0 && t <= maxRangeM) {
        const hx = relX + t * dx
        const hz = relZ + t * dz
        if (hx * hx + hz * hz <= rSq) {
          consider(t)
        }
      }
    }
  }

  return bestT
}

/** Ray (unit `direction`) against a sphere: nearest hit in `[0, maxRangeM]` or `null`. */
export function intersectRaySphere(
  origin: SimVec3,
  direction: SimVec3,
  center: SimVec3,
  radiusM: number,
  maxRangeM: number,
): number | null {
  const ox = origin[0] - center[0]
  const oy = origin[1] - center[1]
  const oz = origin[2] - center[2]
  const c = ox * ox + oy * oy + oz * oz - radiusM * radiusM
  if (c <= 0) return 0
  const b = ox * direction[0] + oy * direction[1] + oz * direction[2]
  const disc = b * b - c
  if (b > 0 || disc < 0) return null
  const t = -b - Math.sqrt(disc)
  return t <= maxRangeM ? t : null
}

/**
 * Analytic ray intersection against an axis-aligned bounding box `[min, max]`.
 * `direction` must be a unit vector. Returns nearest hit distance `t` in `[0, maxRangeM]` or `null`.
 */
export function intersectRayAabb(
  origin: SimVec3,
  direction: SimVec3,
  min: SimVec3,
  max: SimVec3,
  maxRangeM: number,
): number | null {
  let tMin = 0
  let tMax = maxRangeM

  for (let axis = 0; axis < 3; axis++) {
    const o = origin[axis]!
    const d = direction[axis]!
    const bMin = Math.min(min[axis]!, max[axis]!)
    const bMax = Math.max(min[axis]!, max[axis]!)

    if (Math.abs(d) < 1e-12) {
      if (o < bMin || o > bMax) return null
    } else {
      let t1 = (bMin - o) / d
      let t2 = (bMax - o) / d
      if (t1 > t2) {
        const tmp = t1
        t1 = t2
        t2 = tmp
      }
      tMin = Math.max(tMin, t1)
      tMax = Math.min(tMax, t2)
      if (tMin > tMax) return null
    }
  }

  return tMin >= 0 && tMin <= maxRangeM ? tMin : null
}
