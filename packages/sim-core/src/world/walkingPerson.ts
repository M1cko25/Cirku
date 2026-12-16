import type { SimVec3 } from '@cirku/parts/sdk'

export type PathLoopMode = 'loop' | 'ping-pong' | 'once'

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
 * Deterministic waypoint-following walking-person agent.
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
  #pausedAtNs: bigint | null = null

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

  setSpeedMps(speedMps: number): void {
    this.#speedMps = Math.max(0, Number.isFinite(speedMps) ? speedMps : 0)
  }

  setLoopMode(mode: PathLoopMode): void {
    this.#loopMode = mode
    this.#rebuildSegments()
  }

  setPaused(paused: boolean, atTimeNs: bigint = 0n): void {
    this.#paused = paused
    this.#pausedAtNs = paused ? atTimeNs : null
  }

  setEnabled(enabled: boolean): void {
    this.#enabled = enabled
  }

  /** Evaluate the person's exact deterministic state at virtual timestamp `timeNs`. */
  evaluate(timeNs: bigint): WalkingPersonState {
    const sampleTimeNs = this.#paused && this.#pausedAtNs !== null ? this.#pausedAtNs : timeNs
    const elapsedSec = Math.max(0, Number(sampleTimeNs) / NANOS_PER_SECOND)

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
        collider: makeCollider(pos, this.radiusM, this.heightM),
      }
    }

    const rawTravelM = elapsedSec * this.#speedMps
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
    const yawRad = Math.atan2(dirX, dirZ)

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
      collider: makeCollider(pos, this.radiusM, this.heightM),
    }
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
