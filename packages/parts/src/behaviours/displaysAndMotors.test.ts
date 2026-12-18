import { describe, expect, it } from 'vitest'
import { partCatalog } from '../index'
import {
  DEFAULT_ENVIRONMENT_SAMPLE,
  EMPTY_WORLD_CONTEXT,
  type BehaviourRng,
  type DigitalEdgeEvent,
  type I2cTransaction,
  type PartBehaviourInstance,
  type PartBehaviourModule,
  type PartBehaviourOutputs,
  type PinElectricalState,
} from '../sdk'
import {
  bjtSwitchBehaviour,
  createDefaultBehaviourRegistry,
  dcMotorBehaviour,
  Hd44780,
  lcd1602Behaviour,
  lcd1602I2cBehaviour,
  lcdGlyphRows,
  lcdRowsText,
  mosfetSwitchBehaviour,
  seg7OneDigitBehaviour,
  solenoidBehaviour,
  Tm1637Decoder,
  tm1637Behaviour,
} from './index'

const rng: BehaviourRng = { next: () => 0.5, nextInt: () => 0 }

const hi = (v = 5): PinElectricalState => ({ level: 'high', digital: true, voltage: v })
const lo = (): PinElectricalState => ({ level: 'low', digital: false, voltage: 0 })
const floating = (): PinElectricalState => ({ level: 'floating', digital: null, voltage: null })
/** A pin that is not driven itself but sees `voltage` through `ohm` of series resistance. */
const through = (voltage: number, ohm: number): PinElectricalState => ({
  level: 'floating',
  digital: null,
  voltage: null,
  resistive: { voltage, resistanceOhm: ohm, pwmDuty: 1 },
})

function create(
  module: PartBehaviourModule,
  partId: string,
  properties: Record<string, unknown> = {},
): PartBehaviourInstance {
  return module.create({
    partInstanceId: `${partId}-1`,
    partId,
    manifest: partCatalog.get(partId)!,
    properties: { ...(partCatalog.get(partId)?.properties ?? {}), ...properties },
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    forward: [0, 0, 1],
    rng,
  })
}

let clock = 0n
function step(
  inst: PartBehaviourInstance,
  pins: Record<string, PinElectricalState>,
  extra: {
    dtMs?: number
    pinEdges?: DigitalEdgeEvent[]
    i2cTransactions?: I2cTransaction[]
  } = {},
): PartBehaviourOutputs {
  const dtNs = BigInt(Math.round((extra.dtMs ?? 1) * 1_000_000))
  clock += dtNs
  return inst.step({
    timeNs: clock,
    dtNs,
    pins,
    pinEdges: extra.pinEdges,
    i2cTransactions: extra.i2cTransactions,
    environment: DEFAULT_ENVIRONMENT_SAMPLE,
    world: EMPTY_WORLD_CONTEXT,
    rng,
  })
}

describe('registry', () => {
  it('registers every display, actuator and switch behaviour', () => {
    const reg = createDefaultBehaviourRegistry()
    for (const id of [
      'seg7_1digit',
      'seg7_4digit_tm1637',
      'lcd_1602',
      'lcd_1602_i2c',
      'solenoid_lock_12v',
      'fan_5v_40mm',
      'motor_130',
      'tt_motor',
      'npn_2n2222',
      'tip120',
      'pnp_2n2907',
      'mosfet_irlz44n',
    ]) {
      expect(reg.has(id), id).toBe(true)
    }
  })
})

describe('7-segment 1 digit (seg7_1digit)', () => {
  const lit = (out: PartBehaviourOutputs) => {
    if (out.visual?.kind !== 'seg7') throw new Error('not seg7')
    return out.visual.segments[0]!
  }

  it('lights the segments driven high through a resistor (common cathode)', () => {
    const inst = create(seg7OneDigitBehaviour, 'seg7_1digit')
    // 5 V -> 330 ohm -> segment, COM at 0 V: (5 - 2) / 330 = 9 mA
    const pins: Record<string, PinElectricalState> = {
      COM1: lo(),
      COM2: floating(),
      a: through(5, 330),
      b: through(5, 330),
      c: through(0, 330),
      g: through(5, 330),
    }
    expect(lit(step(inst, pins))).toBe(0b01000011)
  })

  it('does not light a segment whose resistor is so large the current is negligible', () => {
    const inst = create(seg7OneDigitBehaviour, 'seg7_1digit')
    expect(lit(step(inst, { COM1: lo(), a: through(5, 100_000) }))).toBe(0)
  })

  it('lights a segment driven straight from a pin (no resistor) and the dp bit', () => {
    const inst = create(seg7OneDigitBehaviour, 'seg7_1digit')
    expect(lit(step(inst, { COM1: lo(), dp: hi() }))).toBe(0x80)
  })

  it('shares a resistor on the common pin between the lit segments', () => {
    const inst = create(seg7OneDigitBehaviour, 'seg7_1digit')
    const pins = { COM1: through(0, 330), a: hi(), b: hi() }
    // (5 - 2) / (2 x 330) = 4.5 mA each: lit
    expect(lit(step(inst, pins))).toBe(0b11)
  })

  it('supports a common anode: segments light when pulled below the common pin', () => {
    const inst = create(seg7OneDigitBehaviour, 'seg7_1digit', { common: 'anode' })
    const pins = { COM1: hi(), a: through(0, 330), b: through(5, 330) }
    expect(lit(step(inst, pins))).toBe(0b01)
  })

  it('shows nothing without a common connection', () => {
    const inst = create(seg7OneDigitBehaviour, 'seg7_1digit')
    expect(lit(step(inst, { COM1: floating(), COM2: floating(), a: hi() }))).toBe(0)
  })
})

describe('TM1637 (seg7_4digit_tm1637)', () => {
  /** Bit-bang one byte the way TM1637Display does: LSB first, then the ACK clock. */
  function sendByte(dec: Tm1637Decoder, byte: number): { acks: number; releases: number } {
    let acks = 0
    let releases = 0
    const clk = (level: boolean) => {
      const r = dec.edge('CLK', level)
      if (r.ack) acks++
      if (r.release) releases++
    }
    for (let i = 0; i < 8; i++) {
      clk(false)
      dec.edge('DIO', ((byte >> i) & 1) === 1)
      clk(true)
    }
    clk(false) // 8th clock falls -> chip pulls DIO low
    clk(true) // ACK clock
    clk(false) // ACK clock falls -> chip lets go
    return { acks, releases }
  }
  const start = (dec: Tm1637Decoder) => {
    dec.edge('DIO', true)
    dec.edge('CLK', true)
    dec.edge('DIO', false)
  }
  const stop = (dec: Tm1637Decoder) => {
    dec.edge('CLK', false)
    dec.edge('DIO', false)
    dec.edge('CLK', true)
    dec.edge('DIO', true)
  }

  it('decodes data command, address command with 4 data bytes and display control', () => {
    const dec = new Tm1637Decoder(4)
    start(dec)
    expect(sendByte(dec, 0x40)).toEqual({ acks: 1, releases: 1 })
    stop(dec)
    start(dec)
    sendByte(dec, 0xc0)
    for (const b of [0x06, 0xdb, 0x4f, 0x66]) sendByte(dec, b)
    stop(dec)
    start(dec)
    sendByte(dec, 0x88 | 5)
    stop(dec)
    expect(Array.from(dec.state.digits)).toEqual([0x06, 0xdb, 0x4f, 0x66])
    expect(dec.state.displayOn).toBe(true)
    expect(dec.state.brightness).toBe(5)
  })

  it('writes from the address given in the address command and honours fixed-address mode', () => {
    const dec = new Tm1637Decoder(4)
    start(dec)
    sendByte(dec, 0x44) // fixed address
    stop(dec)
    start(dec)
    sendByte(dec, 0xc2)
    sendByte(dec, 0x7f)
    sendByte(dec, 0x3f) // same address again
    stop(dec)
    expect(Array.from(dec.state.digits)).toEqual([0, 0, 0x3f, 0])
  })

  it('turns the display off with 0x80 and shows the colon from the dp bit of digit 2', () => {
    const inst = create(tm1637Behaviour, 'seg7_4digit_tm1637')
    const pins = { VCC: hi(), GND: lo(), CLK: hi(), DIO: hi() }
    const edges: DigitalEdgeEvent[] = []
    let t = 0n
    const push = (pinId: 'CLK' | 'DIO', level: boolean) =>
      edges.push({ pinId, timeNs: (t += 1000n), level, mode: level ? 'input' : 'output_low' })
    // drive the same frames through pin edges
    const frame = (bytes: number[]) => {
      push('DIO', true)
      push('CLK', true)
      push('DIO', false)
      for (const byte of bytes) {
        for (let i = 0; i < 8; i++) {
          push('CLK', false)
          push('DIO', ((byte >> i) & 1) === 1)
          push('CLK', true)
        }
        push('CLK', false)
        push('CLK', true)
        push('CLK', false)
      }
      push('CLK', false)
      push('DIO', false)
      push('CLK', true)
      push('DIO', true)
    }
    frame([0xc0, 0x06, 0xdb, 0x4f, 0x66])
    frame([0x8f])
    const out = step(inst, pins, { pinEdges: edges })
    if (out.visual?.kind !== 'seg7') throw new Error('not seg7')
    expect(out.visual.on).toBe(true)
    expect(out.visual.colon).toBe(true)
    expect(Array.from(out.visual.segments)).toEqual([0x06, 0xdb, 0x4f, 0x66])
    expect(out.visual.brightness).toBe(1)

    edges.length = 0
    frame([0x80])
    const off = step(inst, pins, { pinEdges: edges })
    if (off.visual?.kind !== 'seg7') throw new Error('not seg7')
    expect(off.visual.on).toBe(false)
    expect(off.visual.colon).toBe(false)
    expect(Array.from(off.visual.segments)).toEqual([0, 0, 0, 0])
  })

  it('shows nothing and forgets its state without power', () => {
    const inst = create(tm1637Behaviour, 'seg7_4digit_tm1637')
    const out = step(inst, { VCC: floating(), GND: lo(), CLK: hi(), DIO: hi() })
    if (out.visual?.kind !== 'seg7') throw new Error('not seg7')
    expect(out.visual.on).toBe(false)
  })
})

describe('HD44780 controller and LCD behaviours', () => {
  /** Send one byte over a 4-bit interface (two nibbles) or 8-bit interface (one cycle). */
  const send4 = (lcd: Hd44780, rs: boolean, byte: number) => {
    lcd.latch(rs, byte & 0xf0)
    lcd.latch(rs, (byte << 4) & 0xf0)
  }
  const initFourBit = (lcd: Hd44780) => {
    for (const n of [0x30, 0x30, 0x30, 0x20]) lcd.latch(false, n)
    send4(lcd, false, 0x28) // function set: 4-bit, 2 lines
    send4(lcd, false, 0x0c) // display on
    send4(lcd, false, 0x01) // clear
    send4(lcd, false, 0x06) // entry mode: increment
  }
  const print4 = (lcd: Hd44780, text: string) => {
    for (const ch of text) send4(lcd, true, ch.charCodeAt(0))
  }

  it('starts in 8-bit mode and switches to 4-bit mode with the 0x20 function set', () => {
    const lcd = new Hd44780(16, 2)
    expect(lcd.eightBit).toBe(true)
    initFourBit(lcd)
    expect(lcd.eightBit).toBe(false)
    expect(lcd.twoLine).toBe(true)
    expect(lcd.displayOn).toBe(true)
  })

  it('writes characters, moves to line 2 with a DDRAM address and clears', () => {
    const lcd = new Hd44780(16, 2)
    initFourBit(lcd)
    print4(lcd, 'Hello, Cirku')
    send4(lcd, false, 0x80 | 0x40)
    print4(lcd, 'Line 2')
    let rows = lcdRowsText(lcd.snapshot(true, 'blue'))
    expect(rows).toEqual(['Hello, Cirku    ', 'Line 2          '])
    send4(lcd, false, 0x01)
    rows = lcdRowsText(lcd.snapshot(true, 'blue'))
    expect(rows).toEqual([' '.repeat(16), ' '.repeat(16)])
    expect(lcd.ac).toBe(0)
  })

  it('handles home, decrementing entry mode, cursor/blink flags and display shift', () => {
    const lcd = new Hd44780(16, 2)
    initFourBit(lcd)
    print4(lcd, 'ABC')
    send4(lcd, false, 0x02) // home
    expect(lcd.ac).toBe(0)
    send4(lcd, false, 0x0f) // display on, cursor on, blink on
    const snap = lcd.snapshot(true, 'blue')
    expect([snap.cursorOn, snap.blinkOn]).toEqual([true, true])
    expect(snap.cursor).toEqual({ col: 0, row: 0 })
    send4(lcd, false, 0x18) // shift display left
    expect(lcdRowsText(lcd.snapshot(true, 'blue'))[0]!.startsWith('BC')).toBe(true)
    send4(lcd, false, 0x04) // entry mode: decrement
    send4(lcd, false, 0x80 | 3)
    print4(lcd, 'X')
    expect(lcd.ddram[3]).toBe('X'.charCodeAt(0))
    expect(lcd.ac).toBe(2)
  })

  it('stores custom characters in CGRAM and returns to DDRAM', () => {
    const lcd = new Hd44780(16, 2)
    initFourBit(lcd)
    send4(lcd, false, 0x40 | (1 << 3))
    for (const row of [0x0a, 0x1f, 0x1f, 0x0e, 0x04, 0, 0, 0]) send4(lcd, true, row)
    send4(lcd, false, 0x80)
    send4(lcd, true, 1)
    const snap = lcd.snapshot(true, 'blue')
    expect(snap.chars[0]).toBe(1)
    expect(Array.from(lcdGlyphRows(1, snap.cgram))).toEqual([0x0a, 0x1f, 0x1f, 0x0e, 0x04, 0, 0, 0])
  })

  it('wraps line 1 into line 2 after 40 characters in two-line mode', () => {
    const lcd = new Hd44780(16, 2)
    initFourBit(lcd)
    for (let i = 0; i < 41; i++) send4(lcd, true, 0x41)
    expect(lcd.ac).toBe(0x41)
    expect(lcd.ddram[0x40]).toBe(0x41)
  })

  it('renders ASCII glyphs from the font (5 pixels wide)', () => {
    const a = lcdGlyphRows('A'.charCodeAt(0), new Uint8Array(64))
    expect(Array.from(a)).toEqual([0x0e, 0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0])
    expect(Array.from(lcdGlyphRows(0x20, new Uint8Array(64)))).toEqual(new Array(8).fill(0))
  })

  it('lcd_1602 latches on the falling edge of E in 4-bit mode and powers the backlight from A/K', () => {
    const inst = create(lcd1602Behaviour, 'lcd_1602')
    const pins: Record<string, PinElectricalState> = {
      VDD: hi(),
      VSS: lo(),
      A: through(5, 220),
      K: lo(),
      RW: lo(),
      RS: lo(),
      E: lo(),
      D4: lo(),
      D5: lo(),
      D6: lo(),
      D7: lo(),
    }
    step(inst, pins, { dtMs: 0 }) // t = 0 snapshot
    const edges: DigitalEdgeEvent[] = []
    let t = 0n
    const set = (pinId: string, level: boolean) =>
      edges.push({ pinId, timeNs: (t += 100n), level, mode: level ? 'output_high' : 'output_low' })
    const bus = (rs: boolean, nibble: number) => {
      set('RS', rs)
      for (let i = 0; i < 4; i++) set(`D${4 + i}`, ((nibble >> i) & 1) === 1)
      set('E', true)
      set('E', false)
    }
    const byte = (rs: boolean, b: number) => {
      bus(rs, b >> 4)
      bus(rs, b & 0x0f)
    }
    for (const n of [3, 3, 3, 2]) bus(false, n)
    byte(false, 0x28)
    byte(false, 0x0c)
    byte(false, 0x01)
    for (const ch of 'Hi!') byte(true, ch.charCodeAt(0))
    const out = step(inst, pins, { pinEdges: edges })
    if (out.visual?.kind !== 'lcd') throw new Error('not lcd')
    expect(lcdRowsText(out.visual)[0]).toBe('Hi!             ')
    expect(out.visual.displayOn).toBe(true)
    expect(out.visual.backlight).toBe(true)
    expect(out.visual.backlightColor).toBe('blue')
  })

  it('lcd_1602 in 8-bit mode and with RW high (read cycles ignored)', () => {
    const inst = create(lcd1602Behaviour, 'lcd_1602')
    const pins: Record<string, PinElectricalState> = {
      VDD: hi(),
      VSS: lo(),
      RW: lo(),
      RS: lo(),
      E: lo(),
    }
    for (let i = 0; i < 8; i++) pins[`D${i}`] = lo()
    step(inst, pins, { dtMs: 0 })
    const edges: DigitalEdgeEvent[] = []
    let t = 0n
    const set = (pinId: string, level: boolean) =>
      edges.push({ pinId, timeNs: (t += 100n), level, mode: level ? 'output_high' : 'output_low' })
    const cycle = (rs: boolean, b: number, rw = false) => {
      set('RS', rs)
      set('RW', rw)
      for (let i = 0; i < 8; i++) set(`D${i}`, ((b >> i) & 1) === 1)
      set('E', true)
      set('E', false)
    }
    cycle(false, 0x38)
    cycle(false, 0x0c)
    cycle(true, 0x5a) // Z
    cycle(true, 0x58, true) // a read cycle: ignored
    const out = step(inst, pins, { pinEdges: edges })
    if (out.visual?.kind !== 'lcd') throw new Error('not lcd')
    expect(lcdRowsText(out.visual)[0]).toBe('Z               ')
    expect(out.visual.backlight).toBe(false) // A and K not wired
  })

  it('lcd_1602 forgets everything when power is lost', () => {
    const inst = create(lcd1602Behaviour, 'lcd_1602')
    const on: Record<string, PinElectricalState> = {
      VDD: hi(),
      VSS: lo(),
      E: lo(),
      RS: lo(),
      RW: lo(),
    }
    step(inst, on, { dtMs: 0 })
    const out = step(inst, { ...on, VDD: floating() })
    if (out.visual?.kind !== 'lcd') throw new Error('not lcd')
    expect(out.visual.displayOn).toBe(false)
  })

  it('lcd_1602_i2c decodes PCF8574 bytes at the configured address, with the backlight bit', () => {
    const inst = create(lcd1602I2cBehaviour, 'lcd_1602_i2c', { i2c_address: '0x3F' })
    const pins = { VCC: hi(), GND: lo(), SDA: hi(), SCL: hi() }
    const BL = 0x08
    const EN = 0x04
    const RS = 0x01
    const bytes: number[] = []
    const nib = (n: number, rs: boolean) => {
      const v = (n << 4) | BL | (rs ? RS : 0)
      bytes.push(v, v | EN, v)
    }
    const send = (b: number, rs: boolean) => {
      nib(b >> 4, rs)
      nib(b & 0x0f, rs)
    }
    for (const n of [3, 3, 3, 2]) nib(n, false)
    send(0x28, false)
    send(0x0c, false)
    send(0x01, false)
    for (const ch of 'Hello, Cirku') send(ch.charCodeAt(0), true)
    const tx = (address: number, data: number[]): I2cTransaction => ({
      address,
      direction: 'write',
      data: Uint8Array.from(data),
      timeNs: 0n,
    })
    // every byte is its own transaction (Wire.beginTransmission / write / endTransmission)
    const wrongAddress = step(inst, pins, { i2cTransactions: bytes.map((b) => tx(0x27, [b])) })
    if (wrongAddress.visual?.kind !== 'lcd') throw new Error('not lcd')
    expect(lcdRowsText(wrongAddress.visual)[0]).toBe(' '.repeat(16))
    const out = step(inst, pins, { i2cTransactions: bytes.map((b) => tx(0x3f, [b])) })
    if (out.visual?.kind !== 'lcd') throw new Error('not lcd')
    expect(lcdRowsText(out.visual)[0]).toBe('Hello, Cirku    ')
    expect(out.visual.backlight).toBe(true)
    expect(out.visual.displayOn).toBe(true)

    // backlight off: only P3 changes
    const dark = step(inst, pins, { i2cTransactions: [tx(0x3f, [0x00])] })
    if (dark.visual?.kind !== 'lcd') throw new Error('not lcd')
    expect(dark.visual.backlight).toBe(false)
    expect(lcdRowsText(dark.visual)[0]).toBe('Hello, Cirku    ')
  })
})

describe('DC motors and fans (dcMotorBehaviour)', () => {
  const settle = (
    inst: PartBehaviourInstance,
    pins: Record<string, PinElectricalState>,
    ms: number,
  ) => {
    let out: PartBehaviourOutputs = {}
    for (let i = 0; i < ms; i++) out = step(inst, pins, { dtMs: 1 })
    if (out.visual?.kind !== 'motor') throw new Error('not motor')
    return out.visual
  }

  it('spins a 5 V fan up to full speed from 5 V and coasts down when the supply goes away', () => {
    const inst = create(dcMotorBehaviour, 'fan_5v_40mm')
    const run = settle(inst, { positive: hi(), negative: lo() }, 2000)
    expect(run.speed).toBeGreaterThan(0.95)
    expect(run.rpm).toBeGreaterThan(5700)
    expect(run.currentA).toBeGreaterThan(0)
    const coast = settle(inst, { positive: lo(), negative: lo() }, 3000)
    expect(coast.speed).toBe(0)
    expect(coast.rpm).toBe(0)
  })

  it('does not spin when one terminal is floating, below the start voltage, or reversed (fan)', () => {
    const inst = create(dcMotorBehaviour, 'fan_5v_40mm')
    expect(settle(inst, { positive: hi(), negative: floating() }, 1500).speed).toBe(0)
    expect(settle(inst, { positive: hi(1.2), negative: lo() }, 1500).speed).toBe(0)
    expect(settle(inst, { positive: lo(), negative: hi() }, 1500).speed).toBe(0)
  })

  it('follows PWM duty on the positive pin', () => {
    const inst = create(dcMotorBehaviour, 'fan_5v_40mm')
    const half = settle(
      inst,
      { positive: { level: 'high', digital: true, voltage: 5, pwmDuty: 0.6 }, negative: lo() },
      3000,
    )
    expect(half.speed).toBeCloseTo(0.6, 1)
    expect(half.volts).toBeCloseTo(3, 1)
  })

  it('reverses a DC motor with the polarity and a TT motor is slow (200 rpm)', () => {
    const motor = create(dcMotorBehaviour, 'motor_130')
    expect(settle(motor, { positive: lo(), negative: hi(3) }, 2000).speed).toBeLessThan(-0.9)
    const tt = create(dcMotorBehaviour, 'tt_motor')
    const v = settle(tt, { positive: hi(6), negative: lo() }, 2000)
    expect(v.rpm).toBeGreaterThan(180)
    expect(v.rpm).toBeLessThanOrEqual(250)
  })

  it('is deterministic (same inputs, same outputs)', () => {
    const run = () =>
      settle(create(dcMotorBehaviour, 'fan_5v_40mm'), { positive: hi(), negative: lo() }, 300)
    expect(run()).toEqual(run())
  })
})

describe('Solenoid lock (solenoid_lock_12v)', () => {
  const run = (
    inst: PartBehaviourInstance,
    pins: Record<string, PinElectricalState>,
    ms: number,
  ) => {
    let out: PartBehaviourOutputs = {}
    for (let i = 0; i < ms; i++) out = step(inst, pins, { dtMs: 1 })
    if (out.visual?.kind !== 'solenoid') throw new Error('not solenoid')
    return out.visual
  }

  it('retracts at 12 V, stays out at 5 V, and extends again when the voltage drops', () => {
    const inst = create(solenoidBehaviour, 'solenoid_lock_12v')
    expect(run(inst, { positive: hi(12), negative: lo() }, 200)).toMatchObject({
      retracted: true,
      position: 1,
    })
    expect(run(inst, { positive: hi(12), negative: lo() }, 10).currentA).toBeGreaterThan(0.5)
    const off = run(inst, { positive: lo(), negative: lo() }, 200)
    expect(off).toMatchObject({ retracted: false, position: 0, currentA: 0 })
    const weak = run(
      create(solenoidBehaviour, 'solenoid_lock_12v'),
      { positive: hi(5), negative: lo() },
      200,
    )
    expect(weak.retracted).toBe(false)
  })

  it('has a 9 V pull-in and a hysteresis down to 30 % of the rated voltage', () => {
    const inst = create(solenoidBehaviour, 'solenoid_lock_12v')
    expect(run(inst, { positive: hi(8.9), negative: lo() }, 200).retracted).toBe(false)
    expect(run(inst, { positive: hi(9), negative: lo() }, 200).retracted).toBe(true)
    expect(run(inst, { positive: hi(5), negative: lo() }, 200).retracted).toBe(true)
    expect(run(inst, { positive: hi(3), negative: lo() }, 200).retracted).toBe(false)
  })

  it('slides the latch over the response time and works with reversed polarity', () => {
    const inst = create(solenoidBehaviour, 'solenoid_lock_12v')
    const mid = run(inst, { positive: lo(), negative: hi(12) }, 25)
    expect(mid.position).toBeGreaterThan(0.3)
    expect(mid.position).toBeLessThan(0.7)
    expect(run(inst, { positive: lo(), negative: hi(12) }, 100).position).toBe(1)
  })

  it('can be fail-safe (unlocked when off)', () => {
    const inst = create(solenoidBehaviour, 'solenoid_lock_12v', { fail: 'unlocked_when_off' })
    expect(run(inst, { positive: lo(), negative: lo() }, 100).retracted).toBe(true)
    expect(run(inst, { positive: hi(12), negative: lo() }, 200).retracted).toBe(false)
  })
})

describe('Transistor switches', () => {
  const closed = (out: PartBehaviourOutputs) => (out.bridges?.length ?? 0) > 0

  it('NPN closes C-E with enough base current through the base resistor', () => {
    const inst = create(bjtSwitchBehaviour, 'npn_2n2222')
    // 5 V through 1 k: (5 - 0.65) / 1000 = 4.35 mA
    const on = step(inst, { B: through(5, 1000), E: lo(), C: floating() })
    expect(closed(on)).toBe(true)
    expect(on.bridges?.[0]).toMatchObject({ pinA: 'C', pinB: 'E' })
    // 100 k only gives 43 uA: not enough to saturate
    expect(closed(step(inst, { B: through(5, 100_000), E: lo() }))).toBe(false)
    expect(closed(step(inst, { B: lo(), E: lo() }))).toBe(false)
    expect(closed(step(inst, { B: floating(), E: lo() }))).toBe(false)
  })

  it('TIP120 needs about 1.4 V at the base', () => {
    const inst = create(bjtSwitchBehaviour, 'tip120')
    expect(closed(step(inst, { B: through(1.0, 100), E: lo() }))).toBe(false)
    expect(closed(step(inst, { B: through(5, 1000), E: lo() }))).toBe(true)
  })

  it('PNP closes when the base is pulled below the emitter', () => {
    const inst = create(bjtSwitchBehaviour, 'pnp_2n2907')
    expect(closed(step(inst, { B: through(0, 1000), E: hi(5) }))).toBe(true)
    expect(closed(step(inst, { B: through(5, 1000), E: hi(5) }))).toBe(false)
  })

  it('logic-level MOSFET closes D-S above the 2 V gate threshold', () => {
    const inst = create(mosfetSwitchBehaviour, 'mosfet_irlz44n')
    const on = step(inst, { G: hi(), S: lo(), D: floating() })
    expect(closed(on)).toBe(true)
    expect(on.bridges?.[0]).toMatchObject({ pinA: 'D', pinB: 'S' })
    expect(closed(step(inst, { G: through(5, 220), S: lo() }))).toBe(true)
    expect(closed(step(inst, { G: hi(1.5), S: lo() }))).toBe(false)
    expect(closed(step(inst, { G: floating(), S: lo() }))).toBe(false)
  })
})
