import type { PartCameraSpec } from '@cirku/parts/camera'

type V3 = readonly [number, number, number]
type Quat = readonly [number, number, number, number]

export interface LensPose {
  position: [number, number, number]
  /** Unit vector the lens looks along, world space. */
  forward: [number, number, number]
  /** Unit vector that is up in the picture, world space. */
  up: [number, number, number]
}

function rotate(q: Quat, v: V3): [number, number, number] {
  const [x, y, z, w] = q
  const [vx, vy, vz] = v
  // t = 2 * cross(q.xyz, v); v' = v + w * t + cross(q.xyz, t)
  const tx = 2 * (y * vz - z * vy)
  const ty = 2 * (z * vx - x * vz)
  const tz = 2 * (x * vy - y * vx)
  return [
    vx + w * tx + (y * tz - z * ty),
    vy + w * ty + (z * tx - x * tz),
    vz + w * tz + (x * ty - y * tx),
  ]
}

/** World-space pose of a camera part's lens from the part's placement (position, quaternion, uniform scale). */
export function lensWorldPose(
  spec: PartCameraSpec,
  part: { position: V3; rotation: Quat; scale: number },
): LensPose {
  const local = rotate(part.rotation, [
    spec.lens.position[0] * part.scale,
    spec.lens.position[1] * part.scale,
    spec.lens.position[2] * part.scale,
  ])
  return {
    position: [
      part.position[0] + local[0],
      part.position[1] + local[1],
      part.position[2] + local[2],
    ],
    forward: rotate(part.rotation, spec.lens.direction),
    up: rotate(part.rotation, spec.lens.up ?? [0, 1, 0]),
  }
}

/** Vertical field of view in degrees from the horizontal one and the picture's aspect ratio. */
export function verticalFovDeg(horizontalDeg: number, width: number, height: number): number {
  const h = (horizontalDeg * Math.PI) / 180
  return (2 * Math.atan(Math.tan(h / 2) * (height / width)) * 180) / Math.PI
}

/**
 * The view cone of a camera as line segments (pairs of xyz): four edges from the lens to the
 * corners of the picture rectangle at `range` metres, and the rectangle itself. Shown while a
 * camera part is selected so the user can aim it (Phase 9 UI v1, section C).
 */
export function viewConeSegments(
  pose: LensPose,
  horizontalFovDeg: number,
  aspect: number,
  range: number,
): Float32Array {
  const hw = Math.tan((horizontalFovDeg * Math.PI) / 360) * range
  const hh = hw / aspect
  const f = pose.forward
  const u = pose.up
  // right = forward x up
  const r: [number, number, number] = [
    f[1] * u[2] - f[2] * u[1],
    f[2] * u[0] - f[0] * u[2],
    f[0] * u[1] - f[1] * u[0],
  ]
  const p = pose.position
  const corner = (sx: number, sy: number): [number, number, number] => [
    p[0] + f[0] * range + r[0] * hw * sx + u[0] * hh * sy,
    p[1] + f[1] * range + r[1] * hw * sx + u[1] * hh * sy,
    p[2] + f[2] * range + r[2] * hw * sx + u[2] * hh * sy,
  ]
  const c = [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)]
  const out: number[] = []
  for (const k of c) out.push(p[0], p[1], p[2], ...k)
  for (let i = 0; i < 4; i++) out.push(...c[i]!, ...c[(i + 1) % 4]!)
  return new Float32Array(out)
}
