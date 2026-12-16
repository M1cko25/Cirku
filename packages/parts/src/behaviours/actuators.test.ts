import { describe, expect, it } from 'vitest'
import { partCatalog } from '../index'
import {
  DEFAULT_ENVIRONMENT_SAMPLE,
  EMPTY_WORLD_CONTEXT,
  type BehaviourRng,
  type PinElectricalState,
} from '../sdk'
import {
  buzzerBehaviour,
  countLitOledPixels,
  createDefaultBehaviourRegistry,
  encodeWs2812Edges,
  getOledPixel,
  neoPixelBehaviour,
  oledSsd1306Behaviour,
  pulseUsToServoAngleDeg,
  relayBehaviour,
  servoBehaviour,
} from './index'

const POWERED_5V: Readonly<Record<string, PinElectricalState>> = {
  VCC: { level: 'high', digital: true, voltage: 5 },
  GND: { level: 'low', digital: false, voltage: 0 },
}

function makeRng(seed = 1): BehaviourRng {
  let s = seed >>> 0
  return {
    next() {
      s = (Math.imul(1664525, s) + 1013904223) >>> 0
      return s / 0x1_0000_0000
    },
    nextInt(max: number) {
      return Math.floor(this.next() * max)
    },
  }
}

describe('Step 3.3 — Actuator & Display behaviours (Part SDK v1)', () => {
  it('registers all 5 actuator & display families in the default behaviour registry', () => {
    const reg = createDefaultBehaviourRegistry()
    for (const id of [
      'relay_1ch',
      'servo_sg90',
      'buzzer_active',
      'buzzer_passive',
      'oled_096_i2c',
      'neopixel_single',
      'neopixel_strip_8',
      'neopixel_stick_8',
      'neopixel_ring_16',
    ]) {
      expect(reg.has(id)).toBe(true)
    }
  })

  describe('Relay (relay_1ch)', () => {
    it('switches COM<->NC when de-energized and COM<->NO when energized (active high & active low)', () => {
      const manifest = partCatalog.get('relay_1ch')!
      const inst = relayBehaviour.create({
        partInstanceId: 'r-1',
        partId: 'relay_1ch',
        manifest,
        properties: { trigger: 'high', coil_v: 5 },
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        forward: [0, 0, 1],
        rng: makeRng(),
      })

      const off = inst.step({
        timeNs: 1_000_000n,
        dtNs: 1_000_000n,
        pins: { ...POWERED_5V, IN: { level: 'low', digital: false, voltage: 0 } },
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(),
      })
      expect(off.bridges).toEqual([{ pinA: 'COM', pinB: 'NC', resistanceOhm: 0.05 }])
      expect(off.visual).toEqual({ kind: 'relay', energized: false, activeContact: 'NC' })

      const on = inst.step({
        timeNs: 2_000_000n,
        dtNs: 1_000_000n,
        pins: { ...POWERED_5V, IN: { level: 'high', digital: true, voltage: 5 } },
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(),
      })
      expect(on.bridges).toEqual([{ pinA: 'COM', pinB: 'NO', resistanceOhm: 0.05 }])
      expect(on.visual).toEqual({ kind: 'relay', energized: true, activeContact: 'NO' })

      // Active-low variant
      const lowInst = relayBehaviour.create({
        partInstanceId: 'r-2',
        partId: 'relay_1ch',
        manifest,
        properties: { trigger: 'low', coil_v: 5 },
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        forward: [0, 0, 1],
        rng: makeRng(),
      })
      const lowTriggered = lowInst.step({
        timeNs: 1_000_000n,
        dtNs: 1_000_000n,
        pins: { ...POWERED_5V, IN: { level: 'low', digital: false, voltage: 0 } },
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(),
      })
      expect(lowTriggered.visual).toEqual({ kind: 'relay', energized: true, activeContact: 'NO' })
    })
  })

  describe('Servo (servo_sg90)', () => {
    it('decodes 500..2400 us pulses to 0..180 degrees and slews deterministically', () => {
      expect(pulseUsToServoAngleDeg(500, 500, 2400, 180)).toBeCloseTo(0, 5)
      expect(pulseUsToServoAngleDeg(1450, 500, 2400, 180)).toBeCloseTo(90, 5)
      expect(pulseUsToServoAngleDeg(2400, 500, 2400, 180)).toBeCloseTo(180, 5)

      const manifest = partCatalog.get('servo_sg90')!
      const inst = servoBehaviour.create({
        partInstanceId: 'srv-1',
        partId: 'servo_sg90',
        manifest,
        properties: {
          min_pulse_us: 1000,
          max_pulse_us: 2000,
          range_deg: 180,
          speed_s_per_60deg: 0.1,
        },
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        forward: [0, 0, 1],
        rng: makeRng(),
      })

      // Drive 2000 us pulse (= 180 deg target) over 200 ms -> slews from 90 deg to 180 deg (600 deg/s)
      const out = inst.step({
        timeNs: 200_000_000n,
        dtNs: 200_000_000n,
        pins: POWERED_5V,
        pinEdges: [
          { pinId: 'SIG', timeNs: 10_000_000n, level: true, mode: 'output_high' },
          { pinId: 'SIG', timeNs: 12_000_000n, level: false, mode: 'output_low' },
        ],
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(),
      })
      expect(out.visual).toEqual({ kind: 'servo', angleDeg: 180 })

      // Drive 1000 us pulse (= 0 deg target) over 50 ms -> slews 30 deg downward (180 -> 150)
      const slew = inst.step({
        timeNs: 250_000_000n,
        dtNs: 50_000_000n,
        pins: POWERED_5V,
        pinEdges: [
          { pinId: 'SIG', timeNs: 210_000_000n, level: true, mode: 'output_high' },
          { pinId: 'SIG', timeNs: 211_000_000n, level: false, mode: 'output_low' },
        ],
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(),
      })
      expect(slew.visual).toEqual({ kind: 'servo', angleDeg: 150 })
    })
  })

  describe('Buzzer (active & passive)', () => {
    it('activates active buzzer on DC HIGH and decodes passive buzzer tone frequency from edges', () => {
      const activeManifest = partCatalog.get('buzzer_active')!
      const activeInst = buzzerBehaviour.create({
        partInstanceId: 'bz-1',
        partId: 'buzzer_active',
        manifest: activeManifest,
        properties: { kind: 'active', tone_hz: 2300 },
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        forward: [0, 0, 1],
        rng: makeRng(),
      })

      const beep = activeInst.step({
        timeNs: 1_000_000n,
        dtNs: 1_000_000n,
        pins: {
          positive: { level: 'high', digital: true, voltage: 5 },
          negative: { level: 'low', digital: false, voltage: 0 },
        },
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(),
      })
      expect(beep.visual).toEqual({ kind: 'buzzer', active: true, frequencyHz: 2300, volume: 1 })

      // Passive buzzer with 1 kHz square wave (period = 1,000,000 ns)
      const passiveManifest = partCatalog.get('buzzer_passive')!
      const passiveInst = buzzerBehaviour.create({
        partInstanceId: 'bz-2',
        partId: 'buzzer_passive',
        manifest: passiveManifest,
        properties: { kind: 'passive', resonant_hz: 2700 },
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        forward: [0, 0, 1],
        rng: makeRng(),
      })

      const tone1k = passiveInst.step({
        timeNs: 2_000_000n,
        dtNs: 2_000_000n,
        pins: {
          positive: { level: 'low', digital: false, voltage: 0 },
          negative: { level: 'low', digital: false, voltage: 0 },
        },
        pinEdges: [
          { pinId: 'positive', timeNs: 0n, level: true, mode: 'output_high' },
          { pinId: 'positive', timeNs: 500_000n, level: false, mode: 'output_low' },
          { pinId: 'positive', timeNs: 1_000_000n, level: true, mode: 'output_high' },
          { pinId: 'positive', timeNs: 1_500_000n, level: false, mode: 'output_low' },
        ],
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(),
      })
      expect(tone1k.visual).toEqual({ kind: 'buzzer', active: true, frequencyHz: 1000, volume: 1 })

      // After 100 ms with no edges -> silent
      const silent = passiveInst.step({
        timeNs: 102_000_000n,
        dtNs: 100_000_000n,
        pins: {
          positive: { level: 'low', digital: false, voltage: 0 },
          negative: { level: 'low', digital: false, voltage: 0 },
        },
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(),
      })
      expect(silent.visual).toEqual({ kind: 'buzzer', active: false, frequencyHz: 0, volume: 0 })
    })
  })

  describe('SSD1306 OLED over I2C (oled_096_i2c)', () => {
    it('processes Adafruit SSD1306 init commands and GDDRAM writes into a 128x64 framebuffer', () => {
      const manifest = partCatalog.get('oled_096_i2c')!
      const inst = oledSsd1306Behaviour.create({
        partInstanceId: 'oled-1',
        partId: 'oled_096_i2c',
        manifest,
        properties: { i2c_address: '0x3C', width: 128, height: 64 },
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        forward: [0, 0, 1],
        rng: makeRng(),
      })

      const out = inst.step({
        timeNs: 1_000_000n,
        dtNs: 1_000_000n,
        pins: POWERED_5V,
        i2cTransactions: [
          {
            // Init sequence: Display OFF, Horizontal addressing mode, column 0..127, page 0..7, Display ON
            address: 0x3c,
            direction: 'write',
            timeNs: 100_000n,
            data: new Uint8Array([0x00, 0xae, 0x20, 0x00, 0x21, 0, 127, 0x22, 0, 7, 0xaf]),
          },
          {
            // Write 3 columns into page 0: col 0 = 0x01 (y=0), col 1 = 0x80 (y=7), col 2 = 0xff (y=0..7)
            address: 0x3c,
            direction: 'write',
            timeNs: 500_000n,
            data: new Uint8Array([0x40, 0x01, 0x80, 0xff]),
          },
        ],
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(),
      })

      expect(out.visual?.kind).toBe('oled')
      if (out.visual?.kind !== 'oled') return
      expect(out.visual.displayOn).toBe(true)
      expect(out.visual.width).toBe(128)
      expect(out.visual.height).toBe(64)
      expect(getOledPixel(out.visual.framebuffer, 0, 0)).toBe(true)
      expect(getOledPixel(out.visual.framebuffer, 0, 1)).toBe(false)
      expect(getOledPixel(out.visual.framebuffer, 1, 7)).toBe(true)
      expect(getOledPixel(out.visual.framebuffer, 2, 4)).toBe(true)
      expect(countLitOledPixels(out.visual.framebuffer)).toBe(10)
    })
  })

  describe('NeoPixel WS2812B strip (neopixel_strip_8)', () => {
    it('decodes 800 kHz GRB bit timing and latches per-LED RGB colours after 50 us reset', () => {
      const manifest = partCatalog.get('neopixel_strip_8')!
      const inst = neoPixelBehaviour.create({
        partInstanceId: 'np-1',
        partId: 'neopixel_strip_8',
        manifest,
        properties: { pixels: 8, order: 'GRB' },
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        forward: [0, 0, 1],
        rng: makeRng(),
      })

      const encoded = encodeWs2812Edges(
        'DIN',
        10_000n,
        [
          [255, 0, 0], // px0: Red
          [0, 255, 0], // px1: Green
          [0, 0, 255], // px2: Blue
          [128, 64, 32], // px3: Warm amber
        ],
        'GRB',
      )

      const out = inst.step({
        timeNs: encoded.latchAtNs,
        dtNs: encoded.latchAtNs,
        pins: POWERED_5V,
        pinEdges: encoded.edges,
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(),
      })

      expect(out.visual?.kind).toBe('neopixel')
      if (out.visual?.kind !== 'neopixel') return
      expect(out.visual.pixelCount).toBe(8)
      expect([...out.visual.pixelsRgb.slice(0, 12)]).toEqual([
        255, 0, 0, 0, 255, 0, 0, 0, 255, 128, 64, 32,
      ])
      // Remaining pixels stay off
      expect([...out.visual.pixelsRgb.slice(12, 18)]).toEqual([0, 0, 0, 0, 0, 0])
    })
  })
})
