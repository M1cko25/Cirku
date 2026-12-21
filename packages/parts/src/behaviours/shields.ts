import type {
  DigitalEdgeEvent,
  DynamicPinBridge,
  PartBehaviourInstance,
  PartBehaviourInputs,
  PartBehaviourModule,
  PartBehaviourOutputs,
  PartInitContext,
  PinDriveOutput,
  PinElectricalState,
} from '../sdk'
import { pinDrive, readNumber } from './electrical'
import { lcd1602Behaviour } from './lcd1602'
import { relayBehaviour } from './relay'

type Pins = Readonly<Record<string, PinElectricalState>>

/** A pin map `{ ownPin: shieldPin }` applied to the state of a shield, for a part it contains. */
function remap(pins: Pins, map: Readonly<Record<string, string>>): Record<string, PinElectricalState> {
  const out: Record<string, PinElectricalState> = {}
  for (const [inner, outer] of Object.entries(map)) {
    const state = pins[outer]
    if (state) out[inner] = state
  }
  return out
}

function remapEdges(
  edges: readonly DigitalEdgeEvent[] | undefined,
  map: Readonly<Record<string, string>>,
): DigitalEdgeEvent[] | undefined {
  if (!edges) return undefined
  const byOuter = new Map(Object.entries(map).map(([inner, outer]) => [outer, inner]))
  const out: DigitalEdgeEvent[] = []
  for (const e of edges) {
    const inner = byOuter.get(e.pinId)
    if (inner) out.push({ ...e, pinId: inner })
  }
  return out
}

// --------------------------------------------------------------------------- LCD keypad shield

/** LCD pins of the shield, as the bare `lcd_1602` names them. Power and backlight are the host's. */
const LCD_MAP: Readonly<Record<string, string>> = {
  VDD: '5V',
  VSS: 'GND_1',
  RS: 'D8',
  E: 'D9',
  D4: 'D4',
  D5: 'D5',
  D6: 'D6',
  D7: 'D7',
  A: 'D10',
  K: 'GND_1',
}

/**
 * Key ladder on A0: a pull-up to 5 V and a series resistor per key to ground. Keys are
 * `RIGHT`, `UP`, `DOWN`, `LEFT`, `SELECT` (`ladder_ohm` property); several keys at once are the
 * resistors in parallel; no key reads 5 V. With the defaults (10 k pull-up) analogRead gives about
 * 0, 93, 254, 414, 640 and 1023.
 */
export function keyLadderVoltage(
  vcc: number,
  pullupOhm: number,
  pressed: readonly string[],
  ladderOhm: Readonly<Record<string, number>>,
): number {
  const rs = pressed.map((k) => ladderOhm[k]).filter((r): r is number => typeof r === 'number')
  if (rs.length === 0) return vcc
  if (rs.some((r) => r <= 0)) return 0
  const parallel = 1 / rs.reduce((sum, r) => sum + 1 / r, 0)
  return (vcc * parallel) / (parallel + pullupOhm)
}

/** Resistors of the key ladder in the order of the real shield (the properties may override them). */
export const DEFAULT_LADDER_OHM: Readonly<Record<string, number>> = {
  RIGHT: 0,
  UP: 1000,
  DOWN: 3300,
  LEFT: 6800,
  SELECT: 16700,
}

/**
 * LCD keypad shield (`shield_lcd_keypad`): the HD44780 behaviour of `lcd_1602` (RS D8, E D9, D4-D7
 * on D4-D7, backlight D10) plus five keys read on A0 through the resistor ladder, so the usual
 * `LiquidCrystal lcd(8, 9, 4, 5, 6, 7)` and `analogRead(A0)` sketches work. Pressed keys come from
 * the keypad inputs of the app (`pressedKeys`).
 */
export const lcdKeypadShieldBehaviour: PartBehaviourModule = {
  partIds: ['shield_lcd_keypad'],
  fidelity: 'behavioural',
  create(ctx: PartInitContext) {
    const lcd = lcd1602Behaviour.create({ ...ctx, partId: 'lcd_1602' })
    const pullup = readNumber(ctx.properties, 'ladder_pullup_ohm', 10_000)
    const ladder: Record<string, number> = { ...DEFAULT_LADDER_OHM }
    const custom = ctx.properties.ladder_ohm
    if (custom && typeof custom === 'object') {
      for (const [k, v] of Object.entries(custom as Record<string, unknown>)) {
        if (typeof v === 'number') ladder[k] = v
      }
    }
    return {
      step(inputs: PartBehaviourInputs): PartBehaviourOutputs {
        const out = lcd.step({
          ...inputs,
          pins: remap(inputs.pins, LCD_MAP),
          pinEdges: remapEdges(inputs.pinEdges, LCD_MAP),
        })
        const vcc = pinDrive(inputs.pins['5V'])
        const gnd = pinDrive(inputs.pins.GND_1)
        const supply = vcc && gnd && vcc.voltage - gnd.voltage >= 3 ? vcc.voltage - gnd.voltage : null
        return {
          ...out,
          ...(supply !== null
            ? { analogVoltages: { A0: keyLadderVoltage(supply, pullup, inputs.pressedKeys ?? [], ladder) } }
            : {}),
        }
      },
      reset() {
        lcd.reset()
      },
    }
  },
}

// --------------------------------------------------------------------------- 4-relay shield

/** Relay k (1..4) is driven by this pin (Seeed-style 4-relay shield: K1 on D7 ... K4 on D4). */
export const RELAY_SHIELD_PINS: readonly string[] = ['D7', 'D6', 'D5', 'D4']

/**
 * 4-relay shield (`shield_relay_4ch`): four copies of the `relay_1ch` behaviour, each on its own
 * pin (K1 = D7, K2 = D6, K3 = D5, K4 = D4), coils fed from the host 5 V and ground, contacts
 * `K<n>_COM`, `K<n>_NO`, `K<n>_NC`.
 */
export const relayShieldBehaviour: PartBehaviourModule = {
  partIds: ['shield_relay_4ch'],
  fidelity: 'behavioural',
  create(ctx: PartInitContext) {
    const relays: PartBehaviourInstance[] = RELAY_SHIELD_PINS.map(() =>
      relayBehaviour.create({ ...ctx, partId: 'relay_1ch' }),
    )
    return {
      step(inputs: PartBehaviourInputs): PartBehaviourOutputs {
        const bridges: DynamicPinBridge[] = []
        const energized: boolean[] = []
        relays.forEach((relay, i) => {
          const n = i + 1
          const out = relay.step({
            ...inputs,
            pins: remap(inputs.pins, { VCC: '5V', GND: 'GND_1', IN: RELAY_SHIELD_PINS[i]! }),
            pinEdges: undefined,
          })
          for (const b of out.bridges ?? []) {
            bridges.push({ ...b, pinA: `K${n}_${b.pinA}`, pinB: `K${n}_${b.pinB}` })
          }
          energized.push(out.visual?.kind === 'relay' ? out.visual.energized : false)
        })
        return { bridges, visual: { kind: 'relay_bank', energized } }
      },
      reset() {
        for (const r of relays) r.reset()
      },
    }
  },
}

// --------------------------------------------------------------------------- L293D motor shield

/** Bit of the 74HC595 (QA = 0 ... QH = 7) that drives each motor input, as the AFMotor library wires them. */
export const MOTOR_SHIELD_BITS: readonly { readonly a: number; readonly b: number }[] = [
  { a: 2, b: 3 }, // M1
  { a: 1, b: 4 }, // M2
  { a: 5, b: 7 }, // M3
  { a: 0, b: 6 }, // M4
]
/** PWM (enable) pin of M1..M4. */
export const MOTOR_SHIELD_PWM: readonly string[] = ['D11', 'D3', 'D6', 'D5']

/**
 * The shield's 74HC595, same rules as the logic IC of ADR-090: SRCLK (D4) rising shifts SER (D8)
 * into bit 0 (so `shiftOut(..., MSBFIRST, ...)` leaves bit 0 of the byte on QA), RCLK (D12) rising
 * copies the register to the outputs, OE (D7) high switches the outputs off.
 */
export class MotorShield595 {
  shift = 0
  latch = 0
  readonly #levels = new Map<string, boolean>()

  seed(pins: Pins): void {
    for (const id of ['D4', 'D7', 'D8', 'D12']) this.#levels.set(id, pins[id]?.digital === true)
  }

  edge(pinId: string, level: boolean): void {
    const prev = this.#levels.get(pinId) ?? false
    this.#levels.set(pinId, level)
    if (!prev && level) {
      if (pinId === 'D4') this.shift = ((this.shift << 1) | (this.#levels.get('D8') ? 1 : 0)) & 0xff
      if (pinId === 'D12') this.latch = this.shift
    }
  }

  reset(): void {
    this.shift = 0
    this.latch = 0
    this.#levels.clear()
  }
}

/**
 * L293D motor shield (`shield_motor_l293d`), the common v1 design: the directions of the four
 * motors come from a 74HC595 (DIR_LATCH D12, DIR_CLK D4, DIR_EN D7 low = on, DIR_SER D8), the
 * speed from PWM on D11 (M1), D3 (M2), D6 (M3) and D5 (M4), and the motors run from the external
 * power terminal (`EXT_PWR_PLUS` to `EXT_PWR_GND`, 4.5 V or more). Each output is that supply minus
 * the L293D drop (`drop_v`, 1.4 V); both inputs equal brakes, an unpowered enable lets the motor
 * coast. M1..M4 are `M<n>A` / `M<n>B`; two steppers use M1+M2 and M3+M4 as their coils. The servo
 * headers are plain pass-throughs to D10 and D9.
 */
export const motorShieldBehaviour: PartBehaviourModule = {
  partIds: ['shield_motor_l293d'],
  fidelity: 'behavioural',
  create(ctx: PartInitContext) {
    const dropV = readNumber(ctx.properties, 'drop_v', 1.4)
    const reg = new MotorShield595()
    let seeded = false
    return {
      step(inputs: PartBehaviourInputs): PartBehaviourOutputs {
        if (!seeded) {
          reg.seed(inputs.pins)
          seeded = true
        }
        for (const e of inputs.pinEdges ?? []) {
          if (e.pinId === 'D4' || e.pinId === 'D7' || e.pinId === 'D8' || e.pinId === 'D12') {
            reg.edge(e.pinId, e.level)
          }
        }
        const vs = pinDrive(inputs.pins.EXT_PWR_PLUS)
        const gnd = pinDrive(inputs.pins.EXT_PWR_GND)
        const supply = vs && gnd ? vs.voltage - gnd.voltage : 0
        const powered = supply >= 4.5
        // A floating OE counts as high (the real board pulls it up): outputs off.
        const enabled = inputs.pins.D7?.digital === false
        const pinDrives: Record<string, PinDriveOutput> = {}
        const state: string[] = []
        if (powered && enabled) {
          const highV = Math.max(0, supply - dropV)
          MOTOR_SHIELD_BITS.forEach((bits, i) => {
            const n = i + 1
            const en = pinDrive(inputs.pins[MOTOR_SHIELD_PWM[i]!])
            const duty = en && en.voltage >= 2 ? en.pwmDuty : 0
            const a = ((reg.latch >> bits.a) & 1) === 1
            const b = ((reg.latch >> bits.b) & 1) === 1
            let result = 'coast'
            if (duty >= 0.005) {
              if (a !== b) {
                const hi = a ? `M${n}A` : `M${n}B`
                const lo = a ? `M${n}B` : `M${n}A`
                pinDrives[hi] = { mode: 'output_high', voltage: highV, ...(duty < 1 ? { pwmDuty: duty } : {}) }
                pinDrives[lo] = { mode: 'output_low' }
                result = a ? 'forward' : 'reverse'
              } else {
                pinDrives[`M${n}A`] = { mode: 'output_low' }
                pinDrives[`M${n}B`] = { mode: 'output_low' }
                result = 'brake'
              }
            }
            state.push(result)
          })
        } else {
          state.push('coast', 'coast', 'coast', 'coast')
        }
        return {
          pinDrives,
          visual: { kind: 'motor_shield', powered, register: reg.latch, motors: state },
        }
      },
      reset() {
        reg.reset()
        seeded = false
      },
    }
  },
}

export const SHIELD_BEHAVIOURS: readonly PartBehaviourModule[] = [
  lcdKeypadShieldBehaviour,
  relayShieldBehaviour,
  motorShieldBehaviour,
]
