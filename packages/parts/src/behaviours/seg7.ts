import type { PartBehaviourModule, PartBehaviourOutputs } from '../sdk'
import { clamp, pinDrive, readNumber } from './electrical'

/** Segment pin ids in mask-bit order: bit 0 = a ... bit 6 = g, bit 7 = dp. */
export const SEG7_SEGMENT_PINS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'] as const

/** Minimum forward current (A) that lights a segment visibly. */
const MIN_LIT_A = 0.0001
/** Segment current (A) at full brightness. */
const FULL_BRIGHTNESS_A = 0.01

/**
 * Single-digit 7-segment display (`seg7_1digit`). Each segment is an LED between its pin and the
 * common pin: lit when the drive voltage across it exceeds `vf` (default 2.0 V) and current flows
 * through the series resistors (segment resistor + shared common resistor). `common` is `cathode`
 * (default) or `anode` in the part properties.
 */
export const seg7OneDigitBehaviour: PartBehaviourModule = {
  partIds: ['seg7_1digit'],
  fidelity: 'behavioural',
  create(ctx) {
    const commonAnode = String(ctx.properties.common ?? 'cathode').toLowerCase() === 'anode'
    const vf = Math.max(0, readNumber(ctx.properties, 'vf', 2.0))

    return {
      step(inputs): PartBehaviourOutputs {
        const com1 = pinDrive(inputs.pins.COM1)
        const com2 = pinDrive(inputs.pins.COM2)
        const com =
          com1 && com2 ? (com1.resistanceOhm <= com2.resistanceOhm ? com1 : com2) : (com1 ?? com2)

        const forward: Array<{ index: number; volts: number; rSeg: number; duty: number }> = []
        if (com) {
          SEG7_SEGMENT_PINS.forEach((id, index) => {
            const seg = pinDrive(inputs.pins[id])
            if (!seg) return
            const volts = commonAnode ? com.voltage - seg.voltage : seg.voltage - com.voltage
            if (volts <= vf) return
            forward.push({
              index,
              volts,
              rSeg: seg.resistanceOhm,
              duty: Math.min(seg.pwmDuty, com.pwmDuty),
            })
          })
        }

        // A resistor on the common pin carries the current of every lit segment.
        const sharedR = com ? com.resistanceOhm * Math.max(1, forward.length) : 0
        let mask = 0
        let levelSum = 0
        let lit = 0
        for (const f of forward) {
          const r = f.rSeg + sharedR
          const current = r > 0 ? ((f.volts - vf) / r) * f.duty : Number.POSITIVE_INFINITY
          if (current >= MIN_LIT_A) {
            mask |= 1 << f.index
            levelSum += clamp(current / FULL_BRIGHTNESS_A, 0.2, 1)
            lit++
          }
        }
        const segments = new Uint8Array(1)
        segments[0] = mask
        return {
          visual: {
            kind: 'seg7',
            segments,
            colon: false,
            brightness: lit > 0 ? levelSum / lit : 0,
            on: true,
          },
        }
      },
      reset() {},
    }
  },
}
