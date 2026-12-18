import type {
  DigitalEdgeEvent,
  PartBehaviourModule,
  PartBehaviourOutputs,
  ScheduledPinPulse,
} from '../sdk'
import { isSupplied } from './electrical'

/** TM1637 pulse-width setting (0..7) as sixteenths of the scan period. */
const BRIGHTNESS_PULSE_16THS = [1, 2, 4, 10, 11, 12, 13, 14] as const

/** Decoded TM1637 register state (exported for tests). */
export interface Tm1637State {
  /** Display RAM: one segment byte per digit (`bit 0 = a ... bit 6 = g, bit 7 = dp/colon`). */
  readonly digits: Uint8Array
  displayOn: boolean
  /** Pulse width setting 0..7 (`1/16` ... `14/16` duty). */
  brightness: number
}

/**
 * TM1637 two-wire serial decoder (CLK + DIO, not real I2C). Feed it level changes in time order:
 * a START is DIO falling while CLK is high, a STOP is DIO rising while CLK is high, data bits are
 * sampled on CLK rising edges (LSB first), and the chip pulls DIO low for the 9th (ACK) clock.
 * Command bytes: `0x40` data command (auto-increment), `0x44` fixed address, `0xC0 | addr` address
 * command followed by data bytes, `0x80 | on << 3 | brightness` display control.
 */
export class Tm1637Decoder {
  readonly state: Tm1637State
  #clk = true
  #dio = true
  #inFrame = false
  #bits = 0
  #value = 0
  #ackPhase = false
  #first = true
  #writing = false
  #fixedAddress = false
  #address = 0

  constructor(digitCount: number) {
    this.state = { digits: new Uint8Array(digitCount), displayOn: false, brightness: 0 }
  }

  reset(): void {
    this.state.digits.fill(0)
    this.state.displayOn = false
    this.state.brightness = 0
    this.#clk = true
    this.#dio = true
    this.#inFrame = false
    this.#bits = 0
    this.#value = 0
    this.#ackPhase = false
    this.#first = true
    this.#writing = false
    this.#fixedAddress = false
    this.#address = 0
  }

  /**
   * Apply one level change. Returns `ack: true` when the chip must pull DIO low now (8th clock
   * fell) and `release: true` when it must let go again (ACK clock fell).
   */
  edge(pin: 'CLK' | 'DIO', level: boolean): { ack: boolean; release: boolean } {
    const out = { ack: false, release: false }
    if (pin === 'DIO') {
      // While the chip pulls DIO low for the ACK bit, the MCU letting go and taking over is not a
      // bus condition.
      if (this.#ackPhase) return out
      const prev = this.#dio
      this.#dio = level
      if (this.#clk && prev !== level) {
        if (!level) this.#start()
        else this.#stop()
      }
      return out
    }
    const prev = this.#clk
    this.#clk = level
    if (prev === level) return out
    if (level) {
      // rising: sample a data bit (the 9th clock carries the ACK, not data)
      if (this.#inFrame && !this.#ackPhase) {
        if (this.#dio) this.#value |= 1 << this.#bits
        this.#bits++
      }
    } else if (this.#inFrame) {
      if (this.#ackPhase) {
        this.#ackPhase = false
        out.release = true
      } else if (this.#bits === 8) {
        this.#ackPhase = true
        this.#byte(this.#value)
        this.#bits = 0
        this.#value = 0
        // The chip holds DIO low until the ACK clock falls; the MCU then drives it low itself.
        this.#dio = false
        out.ack = true
      }
    }
    return out
  }

  #start(): void {
    this.#inFrame = true
    this.#bits = 0
    this.#value = 0
    this.#ackPhase = false
    this.#first = true
    this.#writing = false
  }

  #stop(): void {
    this.#inFrame = false
    this.#ackPhase = false
    this.#bits = 0
  }

  #byte(b: number): void {
    if (this.#first) {
      this.#first = false
      this.#writing = false
      if ((b & 0xc0) === 0x40) {
        // data command: bit 2 selects fixed address mode
        this.#fixedAddress = (b & 0x04) !== 0
      } else if ((b & 0xc0) === 0xc0) {
        this.#address = b & 0x0f
        this.#writing = true
      } else if ((b & 0xc0) === 0x80) {
        this.state.displayOn = (b & 0x08) !== 0
        this.state.brightness = b & 0x07
      }
      return
    }
    if (!this.#writing) return
    if (this.#address < this.state.digits.length) this.state.digits[this.#address] = b
    if (!this.#fixedAddress) this.#address = (this.#address + 1) & 0x0f
  }
}

/**
 * TM1637 4-digit 7-segment module (`seg7_4digit_tm1637`) driven by the TM1637Display library:
 * decodes the CLK/DIO frames from pin edges, ACKs every byte by pulling DIO low, and shows the
 * four segment bytes, the colon (dp bit of the second digit) and the brightness.
 */
export const tm1637Behaviour: PartBehaviourModule = {
  partIds: ['seg7_4digit_tm1637'],
  fidelity: 'behavioural',
  create(ctx) {
    const digitCount = typeof ctx.properties.digits === 'number' ? ctx.properties.digits : 4
    const decoder = new Tm1637Decoder(Math.max(1, Math.min(6, Math.floor(digitCount))))
    let wasPowered = false

    const visual = (powered: boolean): PartBehaviourOutputs['visual'] => {
      const s = decoder.state
      const on = powered && s.displayOn
      const segments = new Uint8Array(s.digits.length)
      if (on) segments.set(s.digits)
      return {
        kind: 'seg7',
        segments,
        colon: on && (s.digits[1] ?? 0) >= 0x80,
        // pulse width 1/16, 2/16, 4/16, 10/16 ... 14/16 of the full 14/16
        brightness: on ? (BRIGHTNESS_PULSE_16THS[s.brightness] ?? 14) / 14 : 0,
        on,
      }
    }

    return {
      step(inputs): PartBehaviourOutputs {
        const powered = isSupplied(inputs.pins.VCC, inputs.pins.GND, 3.0)
        if (!powered) {
          if (wasPowered) decoder.reset()
          wasPowered = false
          return { visual: visual(false) }
        }
        if (!wasPowered) {
          // Both lines idle high (the module has pull-ups).
          decoder.reset()
          wasPowered = true
        }

        const pulses: ScheduledPinPulse[] = []
        for (const edge of inputs.pinEdges ?? ([] as DigitalEdgeEvent[])) {
          if (edge.pinId !== 'CLK' && edge.pinId !== 'DIO') continue
          // A released line (INPUT) is pulled high by the module; only driven-low is low.
          const level = edge.mode === 'output_low' ? false : true
          const r = decoder.edge(edge.pinId, level)
          if (r.ack) {
            pulses.push({ pinId: 'DIO', atNs: edge.timeNs, level: false, mode: 'output_low' })
          } else if (r.release) {
            pulses.push({ pinId: 'DIO', atNs: edge.timeNs, level: true, mode: 'input' })
          }
        }
        return pulses.length > 0 ? { pulses, visual: visual(true) } : { visual: visual(true) }
      },
      reset() {
        decoder.reset()
        wasPowered = false
      },
    }
  },
}
