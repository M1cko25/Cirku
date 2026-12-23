import {
  NO_WATER,
  type PartBehaviourModule,
  type PartBehaviourOutputs,
  type PinDriveOutput,
} from '../sdk'
import { clamp, isSupplied, pinDrive, readNumber } from './electrical'

/** Water sensors (Water Simulation v1, ADR-104). Typical curves: real ones need calibration. */

const r3 = (v: number) => Math.round(v * 1000) / 1000

function digital(high: boolean, vcc: number): PinDriveOutput {
  return high ? { mode: 'output_high', voltage: vcc } : { mode: 'output_low', voltage: 0 }
}

/** Signal of the strip sensor: `coverage` 0 dry to 1 fully in the water. Steep at the start. */
export function waterLevelVoltage(coverage: number, vcc = 5): number {
  return vcc * 0.42 * Math.pow(clamp(coverage, 0, 1), 0.6)
}

export const waterLevelBehaviour: PartBehaviourModule = {
  partIds: ['water_level_sensor'],
  fidelity: 'behavioural',
  create(ctx) {
    const stripM = Math.max(0.001, readNumber(ctx.properties, 'strip_m', 0.04))
    return {
      step(inputs): PartBehaviourOutputs {
        const water = inputs.world.sampleWater?.(ctx.partInstanceId, ctx.position) ?? NO_WATER
        const coverage = clamp(water.depthM / stripM, 0, 1)
        const powered = isSupplied(inputs.pins.VCC, inputs.pins.GND, 3)
        const vcc = pinDrive(inputs.pins.VCC)?.voltage ?? 5
        const volts = powered ? waterLevelVoltage(coverage, vcc) : 0
        return {
          analogVoltages: { SIG: volts },
          visual: {
            kind: 'sensor',
            readings: {
              powered,
              coveredPct: Math.round(coverage * 100),
              voltageV: r3(volts),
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

/** Reed switch in the stem: `contact` says which way it is while the float is up. */
export const floatSwitchBehaviour: PartBehaviourModule = {
  partIds: ['float_switch'],
  fidelity: 'behavioural',
  create(ctx) {
    const closedWhenUp = ctx.properties.contact !== 'normally_closed'
    let up = false
    return {
      step(inputs): PartBehaviourOutputs {
        const water = inputs.world.sampleWater?.(ctx.partInstanceId, ctx.position) ?? NO_WATER
        // 2 mm of slack, so ripples of the level do not make the contact chatter.
        up = up ? water.depthM > 0 : water.depthM >= 0.002
        const closed = up === closedWhenUp
        return {
          ...(closed ? { bridges: [{ pinA: '1', pinB: '2' }] } : {}),
          visual: { kind: 'sensor', readings: { floating: up, closed } },
        }
      },
      reset() {
        up = false
      },
    }
  },
}

const RAIN_WET_S = 2
const RAIN_DRY_S = 20

/** Rain plate with an LM393 board: `AO` falls as it gets wet, `DO` goes LOW past the threshold. */
export const rainSensorBehaviour: PartBehaviourModule = {
  partIds: ['rain_sensor'],
  fidelity: 'behavioural',
  create(ctx) {
    let wet = 0
    return {
      step(inputs): PartBehaviourOutputs {
        const water = inputs.world.sampleWater?.(ctx.partInstanceId, ctx.position) ?? NO_WATER
        const target = water.depthM > 0 ? 1 : water.rain
        const dtS = Math.max(0, Number(inputs.dtNs) / 1e9)
        wet += (target - wet) * (1 - Math.exp(-dtS / (target > wet ? RAIN_WET_S : RAIN_DRY_S)))
        const wetness = r3(wet)
        const powered = isSupplied(inputs.pins.VCC, inputs.pins.GND, 3)
        if (!powered) {
          return {
            analogVoltages: { AO: 0 },
            visual: {
              kind: 'sensor',
              readings: { powered, wetPct: Math.round(wetness * 100), alarm: false },
            },
          }
        }
        const vcc = pinDrive(inputs.pins.VCC)?.voltage ?? 5
        const threshold = clamp(readNumber(ctx.properties, 'threshold', 0.3), 0, 1)
        const alarm = wetness > 0 && wetness >= threshold
        const volts = vcc * (1 - 0.8 * wetness)
        return {
          analogVoltages: { AO: volts },
          pinDrives: { DO: digital(!alarm, vcc) },
          visual: {
            kind: 'sensor',
            readings: {
              powered,
              wetPct: Math.round(wetness * 100),
              voltageV: r3(volts),
              alarm,
            },
          },
        }
      },
      reset() {
        wet = 0
      },
    }
  },
}

/** Hall sensor on a paddle wheel: a square wave of `pulses_per_l` pulses per litre. */
export const flowSensorBehaviour: PartBehaviourModule = {
  partIds: ['water_flow_sensor'],
  fidelity: 'behavioural',
  create(ctx) {
    const perLitre = Math.max(1, readNumber(ctx.properties, 'pulses_per_l', 450))
    const minLpm = Math.max(0, readNumber(ctx.properties, 'min_flow_lpm', 1))
    const maxLpm = Math.max(minLpm, readNumber(ctx.properties, 'max_flow_lpm', 30))
    /** Half pulses since the start; the output is HIGH on the odd ones. */
    let halfPulses = 0
    return {
      step(inputs): PartBehaviourOutputs {
        const water = inputs.world.sampleWater?.(ctx.partInstanceId, ctx.position) ?? NO_WATER
        // Below its minimum the wheel does not turn.
        const lpm = water.flowLpm < minLpm ? 0 : Math.min(maxLpm, water.flowLpm)
        const powered = isSupplied(inputs.pins.VCC, inputs.pins.GND, 4.5)
        if (powered) halfPulses += (lpm * perLitre * 2 * Number(inputs.dtNs)) / 60e9
        const vcc = pinDrive(inputs.pins.VCC)?.voltage ?? 5
        return {
          ...(powered
            ? { pinDrives: { SIG: digital(Math.floor(halfPulses) % 2 === 1, vcc) } }
            : {}),
          visual: {
            kind: 'sensor',
            readings: {
              powered,
              flowLpm: Math.round(water.flowLpm * 100) / 100,
              pulseHz: Math.round(((lpm * perLitre) / 60) * 10) / 10,
              tooSlow: water.flowLpm > 0 && lpm === 0,
            },
          },
        }
      },
      reset() {
        halfPulses = 0
      },
    }
  },
}

/** A probe reads the water only when it is at least this deep in it. */
const PROBE_MIN_DEPTH_M = 0.01

/**
 * SEN0189 output at 5 V: the inverse of the curve its sketches use,
 * `NTU = -1120.4 V^2 + 5742.3 V - 4352.9` (about 4.2 V in clear water, 2.6 V at 3000 NTU).
 */
export function turbidityVoltage(ntu: number, vcc = 5): number {
  const n = clamp(ntu, 0, 3000)
  const v = (5742.3 + Math.sqrt(5742.3 ** 2 - 4 * 1120.4 * (4352.9 + n))) / (2 * 1120.4)
  return (v * vcc) / 5
}

export const turbidityBehaviour: PartBehaviourModule = {
  partIds: ['turbidity_sensor'],
  fidelity: 'behavioural',
  create(ctx) {
    return {
      step(inputs): PartBehaviourOutputs {
        const water = inputs.world.sampleWater?.(ctx.partInstanceId, ctx.position) ?? NO_WATER
        const inWater = water.depthM >= PROBE_MIN_DEPTH_M
        const ntu = inWater ? water.ntu : 0
        const powered = isSupplied(inputs.pins.VCC, inputs.pins.GND, 3)
        const vcc = pinDrive(inputs.pins.VCC)?.voltage ?? 5
        const volts = powered ? turbidityVoltage(ntu, vcc) : 0
        const alarm = powered && ntu >= readNumber(ctx.properties, 'threshold_ntu', 1000)
        return {
          analogVoltages: { AO: volts },
          ...(powered ? { pinDrives: { DO: digital(!alarm, vcc) } } : {}),
          visual: {
            kind: 'sensor',
            readings: { powered, inWater, ntu: Math.round(ntu), voltageV: r3(volts), alarm },
          },
        }
      },
      reset() {
        // Stateless.
      },
    }
  },
}

/** Conductivity at 25 °C of salty water, mS/cm (sea water, 35 g/L, is about 53). */
export function saltToEcMsCm(saltPpt: number): number {
  return saltPpt <= 0 ? 0 : 53 * Math.pow(saltPpt / 35, 0.93)
}

/**
 * Output of a K=10 conductivity board. The DFRobot_EC10 library turns it back:
 * `EC = 1000 * mV / (7500 / 0.66) / 20 * 10 / (1 + 0.0185 * (T - 25))`.
 */
export function salinityVoltage(ecMsCm: number, temperatureC = 25): number {
  const raw = ecMsCm * Math.max(0, 1 + 0.0185 * (temperatureC - 25))
  return (raw * (7500 / 0.66) * 20) / 1000 / 10 / 1000
}

export const salinityBehaviour: PartBehaviourModule = {
  partIds: ['salinity_sensor'],
  fidelity: 'behavioural',
  create(ctx) {
    const maxEc = readNumber(ctx.properties, 'ec_max_ms_cm', 100)
    return {
      step(inputs): PartBehaviourOutputs {
        const water = inputs.world.sampleWater?.(ctx.partInstanceId, ctx.position) ?? NO_WATER
        const inWater = water.depthM >= PROBE_MIN_DEPTH_M
        const ec = inWater ? Math.min(maxEc, saltToEcMsCm(water.saltPpt)) : 0
        const powered = isSupplied(inputs.pins.VCC, inputs.pins.GND, 3)
        const volts = powered ? salinityVoltage(ec, inputs.environment.temperatureC) : 0
        return {
          analogVoltages: { AO: volts },
          visual: {
            kind: 'sensor',
            readings: {
              powered,
              inWater,
              saltPpt: inWater ? Math.round(water.saltPpt * 10) / 10 : 0,
              ecMsCm: Math.round(ec * 10) / 10,
              voltageV: r3(volts),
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

export const WATER_SENSOR_BEHAVIOURS: readonly PartBehaviourModule[] = [
  waterLevelBehaviour,
  floatSwitchBehaviour,
  rainSensorBehaviour,
  flowSensorBehaviour,
  turbidityBehaviour,
  salinityBehaviour,
]
