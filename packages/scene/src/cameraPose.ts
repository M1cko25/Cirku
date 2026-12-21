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
