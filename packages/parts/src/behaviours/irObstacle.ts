import type {
  PartBehaviourModule,
  PartBehaviourOutputs,
  SimQuat,
  SimVec3,
} from '../sdk'
import { isSupplied, pinDrive, readNumber } from './electrical'

/** Where the lenses are on the module (metres): at its +X end, just above the board. */
const LENS: SimVec3 = [0.0208, 0.0044, 0]

export function rotate([x, y, z, w]: SimQuat, v: SimVec3): SimVec3 {
  const tx = 2 * (y * v[2] - z * v[1])
  const ty = 2 * (z * v[0] - x * v[2])
  const tz = 2 * (x * v[1] - y * v[0])
  return [
    v[0] + w * tx + y * tz - z * ty,
    v[1] + w * ty + z * tx - x * tz,
    v[2] + w * tz + x * ty - y * tx,
  ]
}

/** Start and direction of the sensor's beam in the room (the module looks along its own +X). */
export function irObstacleBeam(
  position: SimVec3,
  rotation: SimQuat,
): { origin: SimVec3; direction: SimVec3 } {
  const lens = rotate(rotation, LENS)
  return {
    origin: [position[0] + lens[0], position[1] + lens[1], position[2] + lens[2]],
    direction: rotate(rotation, [1, 0, 0]),
  }
}

/** Detection distance limits in metres, from the part's properties. */
export function irObstacleRange(properties: Readonly<Record<string, unknown>>): {
  minM: number
  maxM: number
} {
  return {
    minM: Math.max(0, readNumber(properties, 'range_min_m', 0.02)),
    maxM: Math.max(0.01, readNumber(properties, 'range_m', 0.3)),
  }
}

/**
 * IR obstacle module (FC-51 style): `OUT` goes LOW while a person or a room object is in front of
 * the lenses, or while the user holds something there (`inputs.touched`).
 */
export const irObstacleBehaviour: PartBehaviourModule = {
  partIds: ['ir_obstacle'],
  fidelity: 'behavioural',
  create(ctx) {
    const { origin, direction } = irObstacleBeam(ctx.position, ctx.rotation)
    const activeLow = ctx.properties.active !== 'high'
    return {
      step(inputs): PartBehaviourOutputs {
        if (!isSupplied(inputs.pins.VCC, inputs.pins.GND, 3)) {
          return {
            visual: { kind: 'sensor', readings: { powered: false, obstacle: false } },
          }
        }
        const vcc = pinDrive(inputs.pins.VCC)?.voltage ?? 5
        const { minM, maxM } = irObstacleRange(ctx.properties) // the screw can turn while running
        const hit = inputs.world.raycast(origin, direction, maxM, inputs.timeNs)
        const seen = hit !== null && hit.distanceM >= minM
        const obstacle = seen || inputs.touched === true
        const high = obstacle !== activeLow
        return {
          pinDrives: {
            OUT: high
              ? { mode: 'output_high', voltage: vcc }
              : { mode: 'output_low', voltage: 0 },
          },
          visual: {
            kind: 'sensor',
            readings: {
              powered: true,
              obstacle,
              distanceM: seen ? Math.round(hit.distanceM * 1000) / 1000 : -1,
            },
          },
        }
      },
      reset() {
        // Stateless.
      },
    }
  },
}
