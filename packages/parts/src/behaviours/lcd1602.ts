import type { PartBehaviourModule, PartBehaviourOutputs, PinElectricalState } from '../sdk'
import { isSupplied, pinDrive, readNumber } from './electrical'
import { Hd44780 } from './hd44780'
import { parseI2cAddress } from './oled'

const DATA_PINS = ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'] as const
/** Backlight LED needs about this much voltage across A-K to light. */
const BACKLIGHT_MIN_V = 2.5

function colorOf(props: Readonly<Record<string, unknown>>): string {
  return typeof props.backlight === 'string' ? props.backlight.toLowerCase() : 'blue'
}

function dims(props: Readonly<Record<string, unknown>>): { cols: number; rows: number } {
  return {
    cols: Math.max(1, Math.min(40, Math.floor(readNumber(props, 'cols', 16)))),
    rows: Math.max(1, Math.min(4, Math.floor(readNumber(props, 'rows', 2)))),
  }
}

function level(pin: PinElectricalState | undefined): boolean {
  return pin?.digital === true
}

/**
 * HD44780 16x2 character LCD on a parallel bus (`lcd_1602`): 4-bit (D4..D7) and 8-bit (D0..D7)
 * interface, latched on the falling edge of E with RS selecting command or data (RW high cycles
 * are reads and ignored). Clear, home, entry mode, display/cursor/blink, shift, DDRAM addressing,
 * character writes and the eight custom CGRAM glyphs. Backlight follows the A / K pins.
 */
export const lcd1602Behaviour: PartBehaviourModule = {
  partIds: ['lcd_1602'],
  fidelity: 'behavioural',
  create(ctx) {
    const { cols, rows } = dims(ctx.properties)
    const color = colorOf(ctx.properties)
    const lcd = new Hd44780(cols, rows)
    const levels = new Map<string, boolean>()
    let seeded = false
    let wasPowered = false

    const backlightOn = (pins: Readonly<Record<string, PinElectricalState>>): boolean => {
      const a = pinDrive(pins.A)
      const k = pinDrive(pins.K)
      if (!a || !k) return false
      return a.voltage - k.voltage >= BACKLIGHT_MIN_V
    }

    const latch = () => {
      if (levels.get('RW')) return // read cycle
      let data = 0
      for (let i = 0; i < 8; i++) if (levels.get(DATA_PINS[i]!)) data |= 1 << i
      lcd.latch(levels.get('RS') === true, data)
    }

    return {
      step(inputs): PartBehaviourOutputs {
        const powered = isSupplied(inputs.pins.VDD, inputs.pins.VSS, 3.0)
        if (!powered) {
          if (wasPowered) lcd.reset()
          wasPowered = false
          seeded = false
          return { visual: lcd.snapshot(false, color) }
        }
        if (!seeded) {
          // Starting levels from the first powered snapshot; later changes come from edges.
          for (const id of ['RS', 'RW', 'E', ...DATA_PINS]) levels.set(id, level(inputs.pins[id]))
          seeded = true
        }
        wasPowered = true
        for (const edge of inputs.pinEdges ?? []) {
          if (
            edge.pinId !== 'E' &&
            edge.pinId !== 'RS' &&
            edge.pinId !== 'RW' &&
            !/^D[0-7]$/.test(edge.pinId)
          ) {
            continue
          }
          const prev = levels.get(edge.pinId) ?? false
          levels.set(edge.pinId, edge.level)
          if (edge.pinId === 'E' && prev && !edge.level) latch()
        }
        return { visual: lcd.snapshot(backlightOn(inputs.pins), color) }
      },
      reset() {
        lcd.reset()
        levels.clear()
        seeded = false
        wasPowered = false
      },
    }
  },
}

/**
 * HD44780 16x2 LCD behind a PCF8574 I2C backpack (`lcd_1602_i2c`, address from `i2c_address`,
 * default `0x27`). Every I2C byte is the expander output: P0 = RS, P1 = RW, P2 = E, P3 = backlight,
 * P4..P7 = D4..D7, exactly as the LiquidCrystal_I2C library writes it; a nibble is latched when E
 * falls.
 */
export const lcd1602I2cBehaviour: PartBehaviourModule = {
  partIds: ['lcd_1602_i2c'],
  fidelity: 'behavioural',
  create(ctx) {
    const { cols, rows } = dims(ctx.properties)
    const color = colorOf(ctx.properties)
    const address = parseI2cAddress(ctx.properties.i2c_address ?? ctx.properties.address, 0x27)
    const lcd = new Hd44780(cols, rows)
    let prevE = false
    let backlight = false
    let wasPowered = false

    return {
      step(inputs): PartBehaviourOutputs {
        const contrast = readNumber(ctx.properties, 'contrast', 50) / 100 // screw on the backpack
        const powered = isSupplied(inputs.pins.VCC, inputs.pins.GND, 3.0)
        if (!powered) {
          if (wasPowered) {
            lcd.reset()
            prevE = false
            backlight = false
          }
          wasPowered = false
          return { visual: lcd.snapshot(false, color, contrast) }
        }
        wasPowered = true
        for (const tx of inputs.i2cTransactions ?? []) {
          if (tx.address !== address || tx.direction !== 'write') continue
          for (const byte of tx.data) {
            const e = (byte & 0x04) !== 0
            backlight = (byte & 0x08) !== 0
            if (prevE && !e && (byte & 0x02) === 0) {
              lcd.latch((byte & 0x01) !== 0, byte & 0xf0)
            }
            prevE = e
          }
        }
        return { visual: lcd.snapshot(backlight, color, contrast) }
      },
      reset() {
        lcd.reset()
        prevE = false
        backlight = false
        wasPowered = false
      },
    }
  },
}
