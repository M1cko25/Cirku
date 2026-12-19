import type { PartBehaviourModule, PartBehaviourOutputs, ScheduledPinPulse } from '../sdk'
import { isSupplied } from './electrical'

const US_NS = 1_000n
const NEC_LEAD_MARK_NS = 9_000n * US_NS
const NEC_LEAD_SPACE_NS = 4_500n * US_NS
const NEC_BIT_MARK_NS = 562_500n
const NEC_ZERO_SPACE_NS = 562_500n
const NEC_ONE_SPACE_NS = 1_687_500n

/**
 * Build a cycle-accurate NEC infrared demodulated pulse train on pin `OUT`.
 * VS1838B-style receivers are active-low: carrier mark = LOW, space/idle = HIGH.
 */
export function buildNecIrPulses(
  startNs: bigint,
  address: number,
  command: number,
  activeLow = true,
  pinId = 'OUT',
): ScheduledPinPulse[] {
  const markLevel = !activeLow
  const spaceLevel = activeLow
  const addr = address & 0xff
  const cmd = command & 0xff
  const bytes = [addr, ~addr & 0xff, cmd, ~cmd & 0xff]

  const pulses: ScheduledPinPulse[] = []
  let t = startNs + 10_000n // tiny lead-in offset inside the next slice

  // 9 ms mark + 4.5 ms space
  pulses.push({ pinId, atNs: t, level: markLevel })
  t += NEC_LEAD_MARK_NS
  pulses.push({ pinId, atNs: t, level: spaceLevel })
  t += NEC_LEAD_SPACE_NS

  // 32 bits LSB-first
  for (const byte of bytes) {
    for (let bit = 0; bit < 8; bit++) {
      const isOne = ((byte >> bit) & 1) === 1
      pulses.push({ pinId, atNs: t, level: markLevel })
      t += NEC_BIT_MARK_NS
      pulses.push({ pinId, atNs: t, level: spaceLevel })
      t += isOne ? NEC_ONE_SPACE_NS : NEC_ZERO_SPACE_NS
    }
  }

  // Final stop mark (562.5 us) then return to idle
  pulses.push({ pinId, atNs: t, level: markLevel })
  t += NEC_BIT_MARK_NS
  pulses.push({ pinId, atNs: t, level: spaceLevel })
  return pulses
}

/**
 * Deterministic 38 kHz IR receiver (`ir_receiver_vs1838b`) behaviour.
 * Holds `OUT` at its idle level (HIGH for active-low) when powered, and emits a timed NEC
 * pulse train whenever an `ir_remote_21` key is pressed in the scene.
 */
export const irReceiverBehaviour: PartBehaviourModule = {
  partIds: ['ir_receiver_vs1838b'],
  fidelity: 'behavioural',
  create(ctx) {
    const activeLow = ctx.properties.active !== 'high'
    let lastSeq = 0
    let lastCommand: number | null = null

    return {
      step(inputs): PartBehaviourOutputs {
        const powered = isSupplied(inputs.pins.VCC, inputs.pins.GND, 2.5)
        if (!powered) {
          return {
            visual: {
              kind: 'sensor',
              readings: { powered: false },
            },
          }
        }

        const vcc = inputs.pins.VCC?.voltage ?? 5
        const idleHigh = activeLow
        let pulses: ScheduledPinPulse[] | undefined

        const sig = inputs.irSignal
        if (sig && sig.seq > lastSeq) {
          lastSeq = sig.seq
          lastCommand = sig.command
          pulses = buildNecIrPulses(inputs.timeNs, sig.address, sig.command, activeLow)
        }

        return {
          pinDrives: {
            OUT: {
              mode: idleHigh ? 'output_high' : 'output_low',
              voltage: idleHigh ? vcc : 0,
            },
          },
          ...(pulses ? { pulses } : {}),
          visual: {
            kind: 'sensor',
            readings: {
              powered: true,
              ...(lastCommand !== null ? { lastCommand } : {}),
            },
          },
        }
      },
      reset() {
        lastSeq = 0
        lastCommand = null
      },
    }
  },
}
