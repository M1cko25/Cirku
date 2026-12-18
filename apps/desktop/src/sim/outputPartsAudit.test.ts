// @vitest-environment node
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import { afterEach, describe, expect, it } from 'vitest'
import { unpackOledFramebufferToRgba } from '@cirku/scene'
import { viewportLiveState } from '@/services/viewportVisuals'
import { AuditCircuit } from './fixtures/outputAudit'
import { SimSessionCore } from './simSessionCore'
import type { SimBoardConfig, SimSnapshot } from './simTypes'

/*
 * Output parts audit (ADR-067, vault "Output Parts Audit 2026-12-18"): real sketches on the real
 * session core, the code path the app uses (board emulator -> part bridge -> net solve -> snapshot).
 * The snapshot's `visuals` and `leds` are what ViewportContainer maps (`viewportLiveState`) and
 * hands to the 3D scene, so the last step of each test is that mapping.
 */

const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/emulators/src/fixtures',
)
const text = (name: string) => readFileSync(join(FIXTURES, name), 'utf8')
const bytes = (name: string) => new Uint8Array(readFileSync(join(FIXTURES, name)))

const cores: SimSessionCore[] = []
afterEach(() => {
  for (const c of cores.splice(0)) c.dispose()
})

type Visuals = NonNullable<SimSnapshot['visuals']>

/** Run `ms` simulated milliseconds; snapshot sections that were left out keep their last value. */
function run(core: SimSessionCore, ms: number, step = 10) {
  cores.push(core)
  const state = { leds: {} as Record<string, number>, visuals: {} as Visuals }
  for (let i = 0; i < ms / step; i++) {
    core.stepSlices(step)
    const s = core.takeSnapshot()
    if (s.leds) state.leds = s.leds
    if (s.visuals) state.visuals = s.visuals
  }
  return state
}

const kindOf = (v: Visuals, id: string) => v[id]?.kind

interface Family {
  readonly label: string
  readonly board: SimBoardConfig
  readonly partId: string
  /** Supply pin that can drive 5 V / 3.3 V loads, and two grounds. */
  readonly supply: string
  readonly gnd1: string
  readonly gnd2: string
  readonly pins: {
    npnLed: string
    relay: string
    fanNpn: string
    ena: string
    in1: string
    in2: string
  }
  readonly options?: ConstructorParameters<typeof SimSessionCore>[1]
  readonly ms: number
}

/** The same switching circuit for every board: transistor + LED, relay + LED, transistor + fan, L298N + gear motor. */
function switchingCircuit(f: Family): AuditCircuit {
  const c = new AuditCircuit()
    .add('board', f.partId)
    .add('bat', 'battery_9v')
    .add('r1', 'resistor', { resistance: 1000 })
    .add('q1', 'npn_2n2222')
    .add('r2', 'resistor', { resistance: 330 })
    .add('led1', 'led_5mm')
    .add('rly', 'relay_1ch')
    .add('r3', 'resistor', { resistance: 330 })
    .add('led2', 'led_5mm')
    .add('r4', 'resistor', { resistance: 1000 })
    .add('q2', 'npn_2n2222')
    .add('fan', 'fan_5v_40mm')
    .add('drv', 'l298n')
    .add('tt', 'tt_motor')
  const b = (pin: string) => `board.${pin}`
  c.wire(b(f.pins.npnLed), 'r1.1').wire('r1.2', 'q1.B').wire('q1.E', b(f.gnd1))
  c.wire(b(f.supply), 'r2.1').wire('r2.2', 'led1.anode').wire('led1.cathode', 'q1.C')
  c.wire('rly.VCC', b(f.supply)).wire('rly.GND', b(f.gnd1)).wire('rly.IN', b(f.pins.relay))
  c.wire('rly.COM', b(f.supply))
    .wire('rly.NO', 'r3.1')
    .wire('r3.2', 'led2.anode')
    .wire('led2.cathode', b(f.gnd2))
  c.wire(b(f.pins.fanNpn), 'r4.1').wire('r4.2', 'q2.B').wire('q2.E', b(f.gnd1))
  c.wire('fan.positive', b(f.supply)).wire('fan.negative', 'q2.C')
  c.wire('bat.positive', 'drv.VS').wire('bat.negative', b(f.gnd1)).wire('drv.GND', b(f.gnd1))
  c.wire('drv.ENA', b(f.pins.ena)).wire('drv.IN1', b(f.pins.in1)).wire('drv.IN2', b(f.pins.in2))
  c.wire('drv.OUT1', 'tt.positive').wire('drv.OUT2', 'tt.negative')
  return c
}

const FAMILIES: readonly Family[] = [
  {
    label: 'Arduino Uno',
    partId: 'uno',
    board: { id: 'board', partId: 'uno', mcu: 'atmega328p', hex: text('audit-outputs-uno.hex') },
    supply: '5V',
    gnd1: 'GND_1',
    gnd2: 'GND_2',
    pins: { npnLed: 'D8', relay: 'D7', fanNpn: 'D3', ena: 'D5', in1: 'D6', in2: 'D4' },
    ms: 1200,
  },
  {
    label: 'Arduino Nano',
    partId: 'nano',
    board: { id: 'board', partId: 'nano', mcu: 'atmega328p', hex: text('audit-outputs-uno.hex') },
    supply: '5V',
    gnd1: 'GND_1',
    gnd2: 'GND_2',
    pins: { npnLed: 'D8', relay: 'D7', fanNpn: 'D3', ena: 'D5', in1: 'D6', in2: 'D4' },
    ms: 1200,
  },
  {
    label: 'Raspberry Pi Pico (RP2040)',
    partId: 'pico',
    board: {
      id: 'board',
      partId: 'pico',
      mcu: 'rp2040',
      hex: '',
      uf2: bytes('audit-outputs-pico.uf2'),
    },
    supply: '3V3',
    gnd1: 'GND_1',
    gnd2: 'GND_2',
    pins: { npnLed: 'GP10', relay: 'GP11', fanNpn: 'GP12', ena: 'GP13', in1: 'GP14', in2: 'GP15' },
    ms: 1200,
  },
  {
    label: 'ESP32 DevKit (HAL)',
    partId: 'esp32_devkit_v1',
    board: {
      id: 'board',
      partId: 'esp32_devkit_v1',
      mcu: 'esp32-hal',
      hex: '',
      wasm: bytes('audit-outputs-esp32.wasm'),
    },
    supply: '3V3',
    gnd1: 'GND_1',
    gnd2: 'GND_2',
    pins: { npnLed: 'D26', relay: 'D27', fanNpn: 'D25', ena: 'D14', in1: 'D12', in2: 'D13' },
    options: { guestLauncher: createNodeGuestLauncher() },
    ms: 1200,
  },
  {
    label: 'ESP8266 NodeMCU (HAL)',
    partId: 'esp8266_nodemcu',
    board: {
      id: 'board',
      partId: 'esp8266_nodemcu',
      mcu: 'esp8266-hal',
      hex: '',
      wasm: bytes('audit-outputs-esp8266.wasm'),
    },
    supply: '3V3_1',
    gnd1: 'GND_1',
    gnd2: 'GND_2',
    pins: { npnLed: 'D1', relay: 'D2', fanNpn: 'D5', ena: 'D0', in1: 'D6', in2: 'D7' },
    options: { guestLauncher: createNodeGuestLauncher() },
    ms: 1200,
  },
]

describe.each(FAMILIES)(
  'switching outputs on $label (session core, as the app runs it)',
  (family) => {
    it('lights LEDs behind a transistor and a relay, spins the fan and the gear motor on an L298N', async () => {
      const circuit = switchingCircuit(family)
      const core = new SimSessionCore(circuit.config([family.board]), family.options)
      await core.bootGuests()
      const { leds, visuals } = run(core, family.ms)

      expect(leds.led1, 'LED behind the NPN').toBeGreaterThan(0.05)
      expect(leds.led2, 'LED behind the relay').toBeGreaterThan(0.05)
      expect(kindOf(visuals, 'q1')).toBe('transistor')
      expect(visuals.rly).toMatchObject({ kind: 'relay', energized: true })
      expect(visuals.fan).toMatchObject({ kind: 'motor' })
      expect((visuals.fan as { speed: number }).speed).toBeGreaterThan(0.3)
      expect(visuals.drv).toMatchObject({ kind: 'driver', powered: true, channelA: 'forward' })
      expect((visuals.tt as { speed: number }).speed).toBeGreaterThan(0.3)

      // What the scene gets for each of them (ViewportContainer's mapping).
      expect(viewportLiveState(visuals.fan, true).motorState?.speed).toBeGreaterThan(0.3)
      expect(viewportLiveState(visuals.tt, true).motorState?.speed).toBeGreaterThan(0.3)
      expect(viewportLiveState(visuals.rly, true).relayState).toEqual({
        powered: true,
        energized: true,
      })
      expect(viewportLiveState(visuals.drv, true).relayState).toEqual({
        powered: true,
        energized: false,
      })
    }, 60_000)
  },
)

describe('PWM and colour on an Uno', () => {
  function pwmCircuit() {
    const c = new AuditCircuit()
      .add('uno', 'uno')
      .add('bat', 'battery_9v')
      .add('rgb', 'rgb_led_cc')
      .add('rr', 'resistor', { resistance: 220 })
      .add('rg', 'resistor', { resistance: 220 })
      .add('rb', 'resistor', { resistance: 220 })
      .add('drv', 'l298n')
      .add('tt', 'tt_motor')
    c.wire('uno.D9', 'rr.1').wire('rr.2', 'rgb.red')
    c.wire('uno.D10', 'rg.1').wire('rg.2', 'rgb.green')
    c.wire('uno.D11', 'rb.1').wire('rb.2', 'rgb.blue')
    c.wire('rgb.common', 'uno.GND_3')
    c.wire('bat.positive', 'drv.VS').wire('bat.negative', 'uno.GND_1').wire('drv.GND', 'uno.GND_1')
    c.wire('drv.ENA', 'uno.D5').wire('drv.IN1', 'uno.D6').wire('drv.IN2', 'uno.D4')
    c.wire('drv.OUT1', 'tt.positive').wire('drv.OUT2', 'tt.negative')
    return c
  }
  const uno: SimBoardConfig = {
    id: 'uno',
    partId: 'uno',
    mcu: 'atmega328p',
    hex: text('audit-outputs-uno.hex'),
  }

  it('mixes an RGB LED with analogWrite: red full, green half, blue off', () => {
    const { visuals } = run(new SimSessionCore(pwmCircuit().config([uno])), 1200)
    const rgb = visuals.rgb as { kind: string; r: number; g: number; b: number }
    expect(rgb.kind).toBe('rgb')
    expect(rgb.r).toBeGreaterThan(0.6)
    expect(rgb.g).toBeGreaterThan(0.1)
    expect(rgb.g).toBeLessThan(rgb.r * 0.5)
    expect(rgb.b).toBe(0)
    expect(viewportLiveState(visuals.rgb, true).rgbState).toEqual({ r: rgb.r, g: rgb.g, b: rgb.b })
  })

  it('runs the gear motor at the PWM duty of ENA through the L298N (9 V - 2 V drop, 50 %)', () => {
    const { visuals } = run(new SimSessionCore(pwmCircuit().config([uno])), 1200)
    const tt = visuals.tt as { speed: number; volts: number }
    expect(tt.volts).toBeGreaterThan(3)
    expect(tt.volts).toBeLessThan(4)
    expect(tt.speed).toBeGreaterThan(0.3)
    expect(tt.speed).toBeLessThan(0.8)
  })
})

describe('parts that need no board', () => {
  it('spins a fan and a gear motor on a battery, lights an LED, and reverses with the polarity', () => {
    const c = new AuditCircuit()
      .add('bat', 'battery_9v')
      .add('fan', 'fan_5v_40mm')
      .add('tt', 'tt_motor')
      .add('led', 'led_5mm')
      .add('r', 'resistor', { resistance: 470 })
    c.wire('bat.positive', 'fan.positive').wire('bat.negative', 'fan.negative')
    c.wire('bat.positive', 'tt.negative').wire('bat.negative', 'tt.positive') // wired the other way round
    c.wire('bat.positive', 'r.1').wire('r.2', 'led.anode').wire('led.cathode', 'bat.negative')
    const { leds, visuals } = run(new SimSessionCore(c.config([])), 800)
    expect((visuals.fan as { speed: number }).speed).toBeGreaterThan(0.5)
    expect((visuals.tt as { speed: number }).speed).toBeLessThan(-0.5)
    expect(leds.led).toBeGreaterThan(0.1)
  })

  it('drives a motor from an L298N and a bench supply with no board (enable jumper on)', () => {
    const c = new AuditCircuit().add('psu', 'bench_psu').add('drv', 'l298n').add('tt', 'tt_motor')
    c.wire('psu.positive', 'drv.VS').wire('psu.negative', 'drv.GND')
    c.wire('drv.IN1', 'psu.positive') // IN1 held HIGH from the supply, IN2 left open
    c.wire('drv.OUT1', 'tt.positive').wire('drv.OUT2', 'tt.negative')
    const { visuals } = run(
      new SimSessionCore(
        c.config([], { benchSupplies: { psu: { vSet: 9, iLimit: 2, outputOn: true } } }),
      ),
      800,
    )
    expect(visuals.drv).toMatchObject({ kind: 'driver', powered: true, channelA: 'forward' })
    expect((visuals.tt as { speed: number }).speed).toBeGreaterThan(0.3)
  })
})

describe('NeoPixel ring and OLED through the session core', () => {
  function ringCircuit(board: string, partId: string, supply: string, gnd: string, din: string) {
    const c = new AuditCircuit().add(board, partId).add('ring', 'neopixel_ring_16')
    c.wire(`ring.VCC`, `${board}.${supply}`)
      .wire('ring.GND', `${board}.${gnd}`)
      .wire('ring.DIN', `${board}.${din}`)
    return c
  }

  function expectRamp(visuals: Visuals) {
    const ring = visuals.ring as { kind: string; pixelCount: number; pixelsRgb: Uint8Array }
    expect(ring.kind).toBe('neopixel')
    expect(ring.pixelCount).toBe(16)
    // The sketch sets pixel i to (255 - 16 i, 16 i, i == 15 ? 255 : 0)
    for (let i = 0; i < 16; i++) {
      expect(ring.pixelsRgb[i * 3], `px${i} red`).toBe(255 - i * 16)
      expect(ring.pixelsRgb[i * 3 + 1], `px${i} green`).toBe(i * 16)
      expect(ring.pixelsRgb[i * 3 + 2], `px${i} blue`).toBe(i === 15 ? 255 : 0)
    }
    expect(viewportLiveState(visuals.ring, true).neoPixelState?.pixelCount).toBe(16)
  }

  it('shows all 16 pixels of the ring from a real Adafruit_NeoPixel sketch on an Uno', () => {
    const c = ringCircuit('uno', 'uno', '5V', 'GND_1', 'D6')
    const board: SimBoardConfig = {
      id: 'uno',
      partId: 'uno',
      mcu: 'atmega328p',
      hex: text('audit-neoring-uno.hex'),
    }
    expectRamp(run(new SimSessionCore(c.config([board])), 300).visuals)
  }, 30_000)

  it.fails(
    'shows the ring from a real Adafruit_NeoPixel sketch on a Pico (PIO)',
    () => {
      const c = ringCircuit('pico', 'pico', 'VBUS', 'GND_1', 'GP6')
      const board: SimBoardConfig = {
        id: 'pico',
        partId: 'pico',
        mcu: 'rp2040',
        hex: '',
        uf2: bytes('audit-neoring-pico.uf2'),
      }
      expectRamp(run(new SimSessionCore(c.config([board])), 300).visuals)
    },
    30_000,
  )

  it.each([
    ['A4 / A5', 'A4', 'A5'],
    ['SDA / SCL', 'SDA', 'SCL'],
  ])(
    'draws the Adafruit_SSD1306 sketch on the OLED of an Uno wired to %s',
    (_label, sda, scl) => {
      const c = new AuditCircuit().add('uno', 'uno').add('oled', 'oled_096_i2c')
      c.wire('oled.VCC', 'uno.5V')
        .wire('oled.GND', 'uno.GND_1')
        .wire('oled.SDA', `uno.${sda}`)
        .wire('oled.SCL', `uno.${scl}`)
      const board: SimBoardConfig = {
        id: 'uno',
        partId: 'uno',
        mcu: 'atmega328p',
        hex: text('phase3-ssd1306-uno.hex'),
      }
      const { visuals } = run(new SimSessionCore(c.config([board])), 600)
      const oled = visuals.oled as {
        kind: string
        width: number
        height: number
        framebuffer: Uint8Array
        displayOn: boolean
      }
      expect(oled.kind).toBe('oled')
      expect(oled.displayOn).toBe(true)
      const state = viewportLiveState(visuals.oled, true).oledState!
      // The sketch fills a 24 x 16 rectangle at (4, 4): lit pixels in that block, dark right outside.
      const rgba = unpackOledFramebufferToRgba(state)
      const px = (x: number, y: number) => rgba[(y * state.width + x) * 4]!
      expect(px(4, 4)).toBeGreaterThan(180)
      expect(px(27, 19)).toBeGreaterThan(180)
      expect(px(28, 19)).toBeLessThan(40)
      expect(px(4, 20)).toBeLessThan(40)
    },
    30_000,
  )
})

describe('Adafruit_SSD1306 OLED on the guest boards (HAL builds with the bundled libraries)', () => {
  it.each([
    [
      'ESP32 DevKit',
      'esp32_devkit_v1',
      'esp32-hal',
      'audit-oled-esp32.wasm',
      '3V3',
      'GND_1',
      'D21',
      'D22',
    ],
    [
      'ESP8266 NodeMCU',
      'esp8266_nodemcu',
      'esp8266-hal',
      'audit-oled-esp8266.wasm',
      '3V3_1',
      'GND_1',
      'D2',
      'D1',
    ],
  ] as const)(
    'draws the sketch on the OLED of an %s',
    async (_label, partId, mcu, wasm, supply, gnd, sda, scl) => {
      const c = new AuditCircuit().add('board', partId).add('oled', 'oled_096_i2c')
      c.wire('oled.VCC', `board.${supply}`).wire('oled.GND', `board.${gnd}`)
      c.wire('oled.SDA', `board.${sda}`).wire('oled.SCL', `board.${scl}`)
      const board: SimBoardConfig = { id: 'board', partId, mcu, hex: '', wasm: bytes(wasm) }
      const core = new SimSessionCore(c.config([board]), {
        guestLauncher: createNodeGuestLauncher(),
      })
      await core.bootGuests()
      const { visuals } = run(core, 600)
      const state = viewportLiveState(visuals.oled, true).oledState!
      expect(state.displayOn).toBe(true)
      const rgba = unpackOledFramebufferToRgba(state)
      const px = (x: number, y: number) => rgba[(y * state.width + x) * 4]!
      expect(px(4, 4)).toBeGreaterThan(180)
      expect(px(27, 19)).toBeGreaterThan(180)
      expect(px(28, 19)).toBeLessThan(40)
    },
    60_000,
  )
})

describe('switching outputs on a Raspberry Pi (Python, GPIO)', () => {
  const PY = `import time
from gpiozero import LED
outs = {pin: LED(pin) for pin in (17, 27, 22, 5, 6, 13)}
for pin in (17, 27, 22, 5, 6):
    outs[pin].on()
outs[13].off()
time.sleep(30)
`
  it('lights the LEDs behind a transistor and a relay, spins the fan and the gear motor', async () => {
    const f: Family = {
      label: 'Raspberry Pi 4',
      partId: 'pi4b',
      board: { id: 'board', partId: 'pi4b', mcu: 'pi', hex: '', python: PY },
      supply: '3V3_1',
      gnd1: 'GND_1',
      gnd2: 'GND_2',
      // GPIO5 enable (on), GPIO6 = IN1 (on), GPIO13 = IN2 (off)
      pins: {
        npnLed: 'GPIO17',
        relay: 'GPIO27',
        fanNpn: 'GPIO22',
        ena: 'GPIO5',
        in1: 'GPIO6',
        in2: 'GPIO13',
      },
      ms: 3000,
    }
    const core = new SimSessionCore(switchingCircuit(f).config([f.board]), {
      guestLauncher: createNodeGuestLauncher(),
    })
    await core.bootGuests()
    const { leds, visuals } = run(core, 3000, 50)
    expect(leds.led1, 'LED behind the NPN').toBeGreaterThan(0.05)
    expect(leds.led2, 'LED behind the relay').toBeGreaterThan(0.05)
    expect((visuals.fan as { speed: number }).speed).toBeGreaterThan(0.3)
    expect(visuals.drv).toMatchObject({ kind: 'driver', powered: true, channelA: 'forward' })
    expect((visuals.tt as { speed: number }).speed).toBeGreaterThan(0.3)
  }, 120_000)
})
