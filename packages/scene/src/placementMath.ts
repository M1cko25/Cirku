import type { Vec3 } from './camera'

export type Quat = [number, number, number, number]

export interface PartTransform {
  position: Vec3
  rotation: Quat
  scale: number
}

export interface SurfaceHitCandidate {
  point: Vec3
  normalY: number
}

/** 15 degrees in radians for the Rotate gizmo snap. */
export const ROTATE_SNAP_RAD = Math.PI / 12

/** 90 degrees in radians for rotating a placement ghost with R. */
export const GHOST_ROTATE_STEP_RAD = Math.PI / 2

/** Minimum upward Y component of a hit surface normal to seat a part on it. */
export const UPWARD_SURFACE_MIN_NORMAL_Y = 0.35

function cleanZero(n: number): number {
  return Math.abs(n) < 1e-7 ? 0 : Math.round(n * 1_000_000) / 1_000_000
}

/** Snap a scalar value to the nearest multiple of `step` (no-op if `step <= 0`). */
export function snapValue(value: number, step: number): number {
  if (!Number.isFinite(step) || step <= 0) return cleanZero(value)
  return cleanZero(Math.round(value / step) * step)
}

/** Ensure a world Y coordinate never drops below the floor plane (y = 0). */
export function clampAboveFloor(y: number): number {
  if (!Number.isFinite(y) || y <= 0) return 0
  return cleanZero(y)
}

/**
 * Snap a surface-placement position (X and Z snap to the grid; surface Y is preserved
 * so parts sit flush on top of breadboards/boards, clamped >= 0).
 */
export function snapPlacementPosition(pos: Vec3, gridSnapM: number, free = false): Vec3 {
  const x = free ? cleanZero(pos[0]) : snapValue(pos[0], gridSnapM)
  const y = clampAboveFloor(pos[1])
  const z = free ? cleanZero(pos[2]) : snapValue(pos[2], gridSnapM)
  return [x, y, z]
}

/** Snap all 3 axes to the grid (unless `free`), clamping Y >= 0. */
export function snapPosition3D(pos: Vec3, gridSnapM: number, free = false): Vec3 {
  const x = free ? cleanZero(pos[0]) : snapValue(pos[0], gridSnapM)
  const y = clampAboveFloor(free ? pos[1] : snapValue(pos[1], gridSnapM))
  const z = free ? cleanZero(pos[2]) : snapValue(pos[2], gridSnapM)
  return [x, y, z]
}

/** Rotate a yaw angle by a step (default 90 deg), wrapped cleanly into [0, 2*PI). */
export function rotateYawStep(currentYawRad: number, stepRad = GHOST_ROTATE_STEP_RAD): number {
  const tau = Math.PI * 2
  const next = (((currentYawRad + stepRad) % tau) + tau) % tau
  if (Math.abs(next - tau) < 1e-4 || next < 1e-4) return 0
  return cleanZero(next)
}

/** Snap an angle in radians to the nearest multiple of `stepRad`, unless `free`. */
export function snapAngle(angleRad: number, stepRad = ROTATE_SNAP_RAD, free = false): number {
  if (free || !Number.isFinite(stepRad) || stepRad <= 0) return cleanZero(angleRad)
  return cleanZero(Math.round(angleRad / stepRad) * stepRad)
}

/** Convert a Y-axis yaw rotation (radians) into a normalized quaternion [x, y, z, w]. */
export function yawToQuaternion(yawRad: number): Quat {
  const half = yawRad / 2
  const sy = Math.sin(half)
  const cy = Math.cos(half)
  return [0, cleanZero(sy), 0, cleanZero(cy)]
}

/** Convert a Y-axis yaw rotation in degrees into a normalized quaternion [x, y, z, w]. */
export function yawDegToQuaternion(yawDeg: number): Quat {
  if (!Number.isFinite(yawDeg)) return [0, 0, 0, 1]
  return yawToQuaternion((yawDeg * Math.PI) / 180)
}

/**
 * Extract the vertical-axis (Y) yaw angle in degrees from a quaternion [x, y, z, w],
 * normalized into [0, 360) with tiny floating-point noise rounded away.
 */
export function quaternionToYawDeg(q: Quat): number {
  const [x, y, z, w] = q
  const siny = 2 * (w * y + x * z)
  const cosy = 1 - 2 * (y * y + x * x)
  const rad = Math.atan2(siny, cosy)
  const rawDeg = (rad * 180) / Math.PI
  const wrapped = ((rawDeg % 360) + 360) % 360
  const rounded = Math.round(wrapped * 100) / 100
  if (rounded >= 360 || Math.abs(rounded) < 1e-4) return 0
  return rounded
}

/** Convert a ghost's landing position and Y yaw into a floor-clamped project Transform. */
export function ghostPoseToTransform(position: Vec3, yawRad: number, scale = 1): PartTransform {
  return {
    position: [cleanZero(position[0]), clampAboveFloor(position[1]), cleanZero(position[2])],
    rotation: yawToQuaternion(yawRad),
    scale,
  }
}

/**
 * Pick the nearest upward-facing surface intersection from sorted raycast hits.
 * Returns null if no candidate has an upward normal.
 */
export function pickSurfaceHit(hits: readonly SurfaceHitCandidate[]): Vec3 | null {
  for (const hit of hits) {
    if (hit.normalY >= UPWARD_SURFACE_MIN_NORMAL_Y) {
      return [cleanZero(hit.point[0]), clampAboveFloor(hit.point[1]), cleanZero(hit.point[2])]
    }
  }
  return null
}

/** Compare two transforms within a small epsilon to skip no-op undo steps. */
export function transformsEqual(a: PartTransform, b: PartTransform, eps = 1e-5): boolean {
  if (Math.abs(a.scale - b.scale) > eps) return false
  for (let i = 0; i < 3; i++) {
    if (Math.abs(a.position[i]! - b.position[i]!) > eps) return false
  }
  // Quaternions q and -q represent the same orientation: check |dot(q1, q2)| ~= 1
  const dot =
    a.rotation[0] * b.rotation[0] +
    a.rotation[1] * b.rotation[1] +
    a.rotation[2] * b.rotation[2] +
    a.rotation[3] * b.rotation[3]
  return 1 - Math.abs(dot) <= eps
}

/** Sensible stand-in dimensions (metres) while a part's GLB is loading or if it fails. */
export function estimateStandInSize(partId?: string, category?: string): Vec3 {
  if (partId === 'breadboard_830') return [0.165, 0.0085, 0.055]
  if (partId === 'breadboard_400') return [0.083, 0.0085, 0.055]
  if (partId === 'breadboard_170') return [0.046, 0.0085, 0.035]
  if (partId === 'pi4b' || partId === 'pi5') return [0.085, 0.018, 0.056]
  if (partId === 'mega2560') return [0.102, 0.014, 0.053]
  if (partId === 'uno') return [0.068, 0.014, 0.053]

  switch (category) {
    case 'boards':
      return [0.058, 0.012, 0.03]
    case 'ics':
      return [0.02, 0.0045, 0.0095]
    case 'shields':
      return [0.0686, 0.0121, 0.0533]
    case 'prototyping':
      return [0.083, 0.0085, 0.055]
    case 'displays':
      return [0.04, 0.012, 0.028]
    case 'sensors':
      return [0.024, 0.018, 0.016]
    case 'actuators':
    case 'drivers':
      return [0.036, 0.024, 0.024]
    case 'power':
      return [0.052, 0.02, 0.028]
    case 'basic':
    case 'input':
    case 'lights':
      return [0.014, 0.014, 0.014]
    default:
      return [0.036, 0.014, 0.026]
  }
}
