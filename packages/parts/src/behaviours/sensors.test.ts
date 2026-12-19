import { describe, expect, it } from 'vitest'
import { partCatalog } from '../index'
import {
  computeForwardVector,
  DEFAULT_ENVIRONMENT_SAMPLE,
  EMPTY_WORLD_CONTEXT,
  type BehaviourRng,
  type PinElectricalState,
  type WorldContext,
} from '../sdk'
import {
  createDefaultBehaviourRegistry,
  decodeDht22Frame,
  buildNecIrPulses,
  dhtBehaviour,
  irReceiverBehaviour,
  echoPulseUsToDistanceM,
  encodeDht11Frame,
  encodeDht22Frame,
  HCSR04_BURST_DELAY_NS,
  ldrBehaviour,
  pirBehaviour,
  soilBehaviour,
  ultrasonicBehaviour,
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

describe('Step 3.2 — Sensor behaviours (Part SDK v1)', () => {
  it('registers all 5 sensor families in the default behaviour registry', () => {
    const reg = createDefaultBehaviourRegistry()
    for (const id of [
      'dht22',
      'dht11',
      'ldr',
      'ldr_module',
      'pir_hcsr501',
      'ultrasonic_hcsr04',
      'soil_module',
      'soil_probe',
    ]) {
      expect(reg.has(id)).toBe(true)
    }
  })

  describe('DHT22 / DHT11 one-wire timing protocol', () => {
    it('encodes & decodes positive and negative DHT22 frames with valid 8-bit checksum', () => {
      const fPos = encodeDht22Frame(23.6, 64.2)
      expect(decodeDht22Frame(fPos)).toEqual({ temperatureC: 23.6, humidityPct: 64.2 })

      const fNeg = encodeDht22Frame(-12.5, 41.0)
      expect(decodeDht22Frame(fNeg)).toEqual({ temperatureC: -12.5, humidityPct: 41.0 })

      // Corrupted checksum is rejected
      const bad = new Uint8Array(fPos)
      bad[4] = (bad[4]! + 1) & 0xff
      expect(decodeDht22Frame(bad)).toBeNull()

      const f11 = encodeDht11Frame(24.3, 55.2)
      expect(f11[0]).toBe(55)
      expect(f11[2]).toBe(24)
      expect((f11[0]! + f11[1]! + f11[2]! + f11[3]!) & 0xff).toBe(f11[4])
    })

    it('emits Adafruit-DHT-compatible 40-bit pulse timing on a 1.2 ms start pulse', () => {
      const manifest = partCatalog.get('dht22')!
      const inst = dhtBehaviour.create({
        partInstanceId: 'dht-1',
        partId: 'dht22',
        manifest,
        properties: { ...manifest.properties },
        position: [0, 0.5, 0],
        rotation: [0, 0, 0, 1],
        forward: computeForwardVector([0, 0, 0, 1]),
        rng: makeRng(7),
      })

      // Short glitch (< 500 µs) must NOT trigger a frame
      const glitchOut = inst.step({
        timeNs: 1_000_000n,
        dtNs: 1_000_000n,
        pins: { ...POWERED_5V, DATA: { level: 'pullup_high', digital: true, voltage: 5 } },
        pinEdges: [
          { pinId: 'DATA', timeNs: 100_000n, level: false, mode: 'output_low' },
          { pinId: 'DATA', timeNs: 250_000n, level: true, mode: 'input_pullup' },
        ],
        environment: { ...DEFAULT_ENVIRONMENT_SAMPLE, temperatureC: 26.4, humidityPct: 58.5 },
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(7),
      })
      expect(glitchOut.pulses).toBeUndefined()

      // Real 1.2 ms start pulse from MCU -> 84 pulses (2 header + 80 data edges + 2 trailer)
      const out = inst.step({
        timeNs: 5_000_000n,
        dtNs: 2_000_000n,
        pins: { ...POWERED_5V, DATA: { level: 'pullup_high', digital: true, voltage: 5 } },
        pinEdges: [
          { pinId: 'DATA', timeNs: 3_000_000n, level: false, mode: 'output_low' },
          { pinId: 'DATA', timeNs: 4_200_000n, level: true, mode: 'input_pullup' },
        ],
        environment: { ...DEFAULT_ENVIRONMENT_SAMPLE, temperatureC: 26.4, humidityPct: 58.5 },
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(7),
      })

      expect(out.pulses).toBeDefined()
      const pulses = out.pulses!
      expect(pulses).toHaveLength(84)
      // Response starts 30 µs after release with 80 µs LOW + 80 µs HIGH
      expect(pulses[0]!.atNs - 4_200_000n).toBe(30_000n)
      expect(pulses[0]!.level).toBe(false)
      expect(pulses[1]!.atNs - pulses[0]!.atNs).toBe(80_000n)
      expect(pulses[1]!.level).toBe(true)
      expect(pulses[2]!.atNs - pulses[1]!.atNs).toBe(80_000n)

      // Decode 40 bits using the exact Adafruit DHT rule: highDuration > lowDuration => 1
      const bytes = new Uint8Array(5)
      for (let bit = 0; bit < 40; bit++) {
        const lowStart = pulses[2 + bit * 2]!
        const highStart = pulses[3 + bit * 2]!
        const nextLow = pulses[4 + bit * 2]!
        const lowDur = highStart.atNs - lowStart.atNs
        const highDur = nextLow.atNs - highStart.atNs
        expect(lowDur).toBe(50_000n)
        const bitVal = highDur > lowDur ? 1 : 0
        bytes[Math.floor(bit / 8)] = (bytes[Math.floor(bit / 8)]! << 1) | bitVal
      }

      const decoded = decodeDht22Frame(bytes)
      expect(decoded).toEqual({ temperatureC: 26.4, humidityPct: 58.5 })
    })
  })

  describe('LDR light sensor', () => {
    it('outputs monotonically increasing ADC voltage with lux and switches DO across threshold', () => {
      const manifest = partCatalog.get('ldr_module')!
      const inst = ldrBehaviour.create({
        partInstanceId: 'ldr-1',
        partId: 'ldr_module',
        manifest,
        properties: { ...manifest.properties, threshold: 0.5 },
        position: [0, 0.2, 0],
        rotation: [0, 0, 0, 1],
        forward: [0, 0, 1],
        rng: makeRng(1),
      })

      const sampleAt = (lux: number) =>
        inst.step({
          timeNs: 1_000_000n,
          dtNs: 1_000_000n,
          pins: POWERED_5V,
          environment: {
            ...DEFAULT_ENVIRONMENT_SAMPLE,
            lightLux: lux,
            lightNormalized: Math.min(1, lux / 1000),
          },
          world: EMPTY_WORLD_CONTEXT,
          rng: makeRng(1),
        })

      const dark = sampleAt(0)
      const dim = sampleAt(10)
      const bright = sampleAt(1000)

      expect(dark.analogVoltages!.AO!).toBeLessThan(0.1)
      expect(dark.pinDrives!.DO!.mode).toBe('output_low')

      // At 10 lux, R_ldr = 10 kOhm -> half of 5 V = 2.5 V
      expect(dim.analogVoltages!.AO!).toBeCloseTo(2.5, 2)

      expect(bright.analogVoltages!.AO!).toBeGreaterThan(4.5)
      expect(bright.pinDrives!.DO!.mode).toBe('output_high')
    })
  })

  describe('PIR motion sensor (HC-SR501)', () => {
    it('drives OUT HIGH on motion, holds for delay_s, and honors retrigger and reset', () => {
      const manifest = partCatalog.get('pir_hcsr501')!
      let motionNow = false
      const world: WorldContext = {
        ...EMPTY_WORLD_CONTEXT,
        senseMotion: () => ({
          detected: motionNow,
          nearestDistanceM: motionNow ? 1.5 : null,
          targetSpeedMps: motionNow ? 1.2 : 0,
        }),
      }

      const inst = pirBehaviour.create({
        partInstanceId: 'pir-1',
        partId: 'pir_hcsr501',
        manifest,
        properties: { delay_s: 2, retrigger: true, range_m: 7 },
        position: [0, 0.8, 0],
        rotation: [0, 0, 0, 1],
        forward: [0, 0, 1],
        rng: makeRng(1),
      })

      const stepAt = (sec: number) =>
        inst.step({
          timeNs: BigInt(Math.round(sec * 1_000_000_000)),
          dtNs: 1_000_000n,
          pins: POWERED_5V,
          environment: DEFAULT_ENVIRONMENT_SAMPLE,
          world,
          rng: makeRng(1),
        })

      // Idle -> LOW
      expect(stepAt(0).pinDrives!.OUT!.mode).toBe('output_low')

      // Person enters at t = 1.0 s -> HIGH until t = 3.0 s
      motionNow = true
      expect(stepAt(1.0).pinDrives!.OUT!.mode).toBe('output_high')

      // Person still moving at t = 2.0 s -> retriggers hold until t = 4.0 s
      expect(stepAt(2.0).pinDrives!.OUT!.mode).toBe('output_high')

      // Person leaves -> stays HIGH at t = 3.5 s, drops LOW at t = 4.1 s
      motionNow = false
      expect(stepAt(3.5).pinDrives!.OUT!.mode).toBe('output_high')
      expect(stepAt(4.1).pinDrives!.OUT!.mode).toBe('output_low')

      // Reset clears any active hold
      motionNow = true
      expect(stepAt(5.0).pinDrives!.OUT!.mode).toBe('output_high')
      motionNow = false
      inst.reset()
      expect(stepAt(5.1).pinDrives!.OUT!.mode).toBe('output_low')
    })
  })

  describe('HC-SR04 ultrasonic distance sensor', () => {
    it('produces exact ECHO pulse width matching deterministic raycast distance', () => {
      const manifest = partCatalog.get('ultrasonic_hcsr04')!
      let hitDistM: number | null = 1.25
      const world: WorldContext = {
        ...EMPTY_WORLD_CONTEXT,
        raycast: () =>
          hitDistM !== null
            ? {
                distanceM: hitDistM,
                point: [0, 0.8, hitDistM],
                targetId: 'person-demo',
                targetKind: 'person',
              }
            : null,
      }

      const inst = ultrasonicBehaviour.create({
        partInstanceId: 'us-1',
        partId: 'ultrasonic_hcsr04',
        manifest,
        properties: { ...manifest.properties },
        position: [0, 0.8, 0],
        rotation: [0, 0, 0, 1],
        forward: [0, 0, 1],
        rng: makeRng(1),
      })

      const out = inst.step({
        timeNs: 1_000_000n,
        dtNs: 1_000_000n,
        pins: POWERED_5V,
        pinEdges: [
          { pinId: 'TRIG', timeNs: 100_000n, level: true, mode: 'output_high' },
          { pinId: 'TRIG', timeNs: 112_000n, level: false, mode: 'output_low' },
        ],
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world,
        rng: makeRng(1),
      })

      expect(out.pulses).toHaveLength(2)
      const [rise, fall] = out.pulses!
      expect(rise!.pinId).toBe('ECHO')
      expect(rise!.level).toBe(true)
      expect(rise!.atNs).toBe(112_000n + HCSR04_BURST_DELAY_NS)
      expect(fall!.level).toBe(false)

      const pulseUs = Number(fall!.atNs - rise!.atNs) / 1_000
      expect(echoPulseUsToDistanceM(pulseUs)).toBeCloseTo(1.25, 4)

      // Out of range / no obstacle -> no echo pulse
      hitDistM = null
      const miss = inst.step({
        timeNs: 2_000_000n,
        dtNs: 1_000_000n,
        pins: POWERED_5V,
        pinEdges: [
          { pinId: 'TRIG', timeNs: 1_100_000n, level: true, mode: 'output_high' },
          { pinId: 'TRIG', timeNs: 1_112_000n, level: false, mode: 'output_low' },
        ],
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world,
        rng: makeRng(1),
      })
      expect(miss.pulses).toBeUndefined()
    })
  })

  describe('Soil moisture sensor', () => {
    it('outputs accurate analog voltage and digital comparator across dry-to-wet soil moisture', () => {
      const manifest = partCatalog.get('soil_module')!
      const inst = soilBehaviour.create({
        partInstanceId: 'soil-1',
        partId: 'soil_module',
        manifest,
        properties: { threshold: 0.5 },
        position: [0.5, 0.1, 0.5],
        rotation: [0, 0, 0, 1],
        forward: [0, 0, 1],
        rng: makeRng(1),
      })

      const sampleAt = (m: number) =>
        inst.step({
          timeNs: 1_000_000n,
          dtNs: 1_000_000n,
          pins: POWERED_5V,
          environment: { ...DEFAULT_ENVIRONMENT_SAMPLE, soilMoisture: m, soilMoisturePct: m * 100 },
          world: EMPTY_WORLD_CONTEXT,
          rng: makeRng(1),
        })

      const dry = sampleAt(0)
      const mid = sampleAt(0.5)
      const wet = sampleAt(1)

      expect(dry.analogVoltages!.AO!).toBeCloseTo(5.0, 5)
      expect(dry.pinDrives!.DO!.mode).toBe('output_low')

      expect(mid.analogVoltages!.AO!).toBeCloseTo(2.5, 5)
      expect(mid.pinDrives!.DO!.mode).toBe('output_high')

      expect(wet.analogVoltages!.AO!).toBeCloseTo(0.0, 5)
      expect(wet.pinDrives!.DO!.mode).toBe('output_high')
    })
  })

  describe('IR receiver (VS1838B) + NEC remote', () => {
    it('holds OUT high at idle and emits a 68-edge active-low NEC frame when triggered', () => {
      const manifest = partCatalog.get('ir_receiver_vs1838b')!
      const inst = irReceiverBehaviour.create({
        partInstanceId: 'ir-1',
        partId: 'ir_receiver_vs1838b',
        manifest,
        properties: { ...manifest.properties },
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        forward: [0, 0, 1],
        rng: makeRng(1),
      })

      const idle = inst.step({
        timeNs: 1_000_000n,
        dtNs: 1_000_000n,
        pins: POWERED_5V,
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(1),
        irSignal: null,
      })
      expect(idle.pinDrives!.OUT!.mode).toBe('output_high')
      expect(idle.pulses).toBeUndefined()

      const triggered = inst.step({
        timeNs: 2_000_000n,
        dtNs: 1_000_000n,
        pins: POWERED_5V,
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(1),
        irSignal: { seq: 1, address: 0, command: 69 },
      })
      // 2 (lead) + 32*2 (data bits) + 2 (stop) = 68 transitions
      expect(triggered.pulses).toHaveLength(68)
      expect(triggered.pulses![0]!.level).toBe(false)
      expect(triggered.pulses![1]!.atNs - triggered.pulses![0]!.atNs).toBe(9_000_000n)
      expect(triggered.pulses![67]!.level).toBe(true)

      // Same seq does not re-emit
      const repeat = inst.step({
        timeNs: 3_000_000n,
        dtNs: 1_000_000n,
        pins: POWERED_5V,
        environment: DEFAULT_ENVIRONMENT_SAMPLE,
        world: EMPTY_WORLD_CONTEXT,
        rng: makeRng(1),
        irSignal: { seq: 1, address: 0, command: 69 },
      })
      expect(repeat.pulses).toBeUndefined()

      const direct = buildNecIrPulses(0n, 0, 0x45, true)
      expect(direct).toHaveLength(68)
    })
  })
})
