import type { PartBehaviourModule, PartBehaviourOutputs, SimQuat, SimVec3 } from '../sdk'
import { clamp, isSupplied, pinDrive, readNumber } from './electrical'
import { rotate } from './irObstacle'

/** Sensors for the fire and smoke in the room (Fire and Smoke Simulation v1, ADR-106). */

/** Where the photodiode is on the flame sensor (metres): at its +X end, just above the board. */
const FLAME_LENS: SimVec3 = [0.0223, 0.0044, 0]
/** Flame light (kW per square metre) at which the sensor is at half its range. */
const HALF_SIGNAL = 0.25
/** The module sees nothing below this share of its range, so it stays quiet without a flame. */
const NOISE_FLOOR = 0.02

/** What the flame sensor sees, 0 (nothing) to 1 (a flame right in front of it). */
export function flameSignal(kwPerM2: number): number {
  const s = kwPerM2 / (kwPerM2 + HALF_SIGNAL)
  return s < NOISE_FLOOR ? 0 : s
}

/** Start and direction of its view in the room (the module looks along its own +X). */
export function flameSensorView(
  position: SimVec3,
  rotation: SimQuat,
): { origin: SimVec3; direction: SimVec3 } {
  const lens = rotate(rotation, FLAME_LENS)
  return {
    origin: [position[0] + lens[0], position[1] + lens[1], position[2] + lens[2]],
    direction: rotate(rotation, [1, 0, 0]),
  }
}

/**
 * KY-026 flame sensor: the photodiode pulls `AO` down as the flame gets stronger, and `DO` goes HIGH
 * above the threshold its screw sets.
 */
export const flameSensorBehaviour: PartBehaviourModule = {
  partIds: ['flame_sensor'],
  fidelity: 'behavioural',
  create(ctx) {
    const { origin, direction } = flameSensorView(ctx.position, ctx.rotation)
    return {
      step(inputs): PartBehaviourOutputs {
        const fov = clamp(readNumber(ctx.properties, 'fov_deg', 60), 10, 170)
        const signal = flameSignal(
          inputs.world.senseFlame?.(origin, direction, fov, inputs.timeNs) ?? 0,
        )
        const flamePct = Math.round(signal * 100)
        if (!isSupplied(inputs.pins.VCC, inputs.pins.GND, 3)) {
          return {
            analogVoltages: { AO: 0 },
            visual: { kind: 'sensor', readings: { powered: false, flamePct, alarm: false } },
          }
        }
        const vcc = pinDrive(inputs.pins.VCC)?.voltage ?? 5
        const volts = vcc * (0.98 - 0.94 * signal)
        const alarm = signal >= clamp(readNumber(ctx.properties, 'threshold', 0.3), 0.02, 1)
        return {
          analogVoltages: { AO: volts },
          pinDrives: {
            DO: alarm ? { mode: 'output_high', voltage: vcc } : { mode: 'output_low', voltage: 0 },
          },
          visual: {
            kind: 'sensor',
            readings: {
              powered: true,
              flamePct,
              voltageV: Math.round(volts * 1000) / 1000,
              alarm,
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
