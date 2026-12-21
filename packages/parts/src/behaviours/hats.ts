import type {
  DynamicPinBridge,
  EnvironmentSample,
  I2cSlaveBehaviour,
  PartBehaviourInputs,
  PartBehaviourInstance,
  PartBehaviourModule,
  PartBehaviourOutputs,
  PartInitContext,
  PinDriveOutput,
  PinElectricalState,
  SimQuat,
} from '../sdk'
import { DEFAULT_ENVIRONMENT_SAMPLE } from '../sdk'
import { clamp, pinDrive, readNumber } from './electrical'
import { parseI2cAddress } from './oled'
import { relayBehaviour } from './relay'

/*
 * Raspberry Pi HATs (9.14, ADR-094): the Sense HAT, the 3-relay HAT and the PCA9685 motor driver
 * HAT. They sit on the Pi's 40-pin header (their header pins join the Pi's nets, ADR-091). The I2C
 * ones answer reads through `PartBehaviourInstance.i2c`, a register file the Pi's Python modules
 * (`sense_hat`, `adafruit_motorkit`, or plain `smbus2`) talk to like the real chips.
 */

type Pins = Readonly<Record<string, PinElectricalState>>

function powered(pins: Pins, vccPin: string, gndPin: string, minV: number): boolean {
  const vcc = pinDrive(pins[vccPin])
  const gnd = pinDrive(pins[gndPin])
  return vcc !== null && gnd !== null && vcc.voltage - gnd.voltage >= minV && gnd.voltage < 0.5
}

function remap(pins: Pins, map: Readonly<Record<string, string>>): Record<string, PinElectricalState> {
  const out: Record<string, PinElectricalState> = {}
  for (const [inner, outer] of Object.entries(map)) {
    const state = pins[outer]
    if (state) out[inner] = state
  }
  return out
}

/** A register file behind an I2C address: a write sets the pointer then stores, a read walks on. */
abstract class RegisterDevice {
  #pointer = 0

  /** Bits of the first byte that address a register (HTS221 and LPS25H use bit 7 as auto-increment). */
  protected readonly pointerMask: number = 0x7f

  write(data: Uint8Array, timeNs: bigint): void {
    if (data.length === 0) return
    this.#pointer = data[0]! & this.pointerMask
    if (data.length > 1) this.store(this.#pointer, data.subarray(1), timeNs)
  }

  read(timeNs: bigint): number {
    const reg = this.#pointer
    this.#pointer = (this.#pointer + 1) & 0xff
    return this.fetch(reg, timeNs) & 0xff
  }

  /** The register pointer (the register the next read returns). */
  get pointer(): number {
    return this.#pointer
  }

  reset(): void {
    this.#pointer = 0
  }

  protected abstract store(reg: number, data: Uint8Array, timeNs: bigint): void
  protected abstract fetch(reg: number, timeNs: bigint): number
}

function s16(value: number): number {
  const v = Math.round(value)
  return Math.max(-32768, Math.min(32767, v)) & 0xffff
}

// --------------------------------------------------------------------------- Sense HAT

/** Sense HAT I2C map: LED matrix + joystick MCU, humidity / temperature, pressure, IMU. */
export const SENSE_ADDR = {
  matrix: 0x46,
  humidity: 0x5f,
  pressure: 0x5c,
  accelGyro: 0x6a,
  magnet: 0x1c,
} as const

/** Joystick bits of register 0xF2, as the Raspberry Pi kernel driver reads them. */
export const SENSE_STICK_BITS: Readonly<Record<string, number>> = {
  DOWN: 0x01,
  RIGHT: 0x02,
  UP: 0x04,
  ENTER: 0x08,
  LEFT: 0x10,
}

const STICK_REG = 0xf2
const FIRMWARE_REG = 0xf1
const FRAME_BYTES = 192

/** The ATtiny that drives the 8x8 RGB matrix (5-bit colour, rows of R[8] G[8] B[8]) and reads the stick. */
class MatrixDevice extends RegisterDevice {
  protected override readonly pointerMask = 0xff
  readonly frame = new Uint8Array(FRAME_BYTES)
  stick = 0

  protected store(reg: number, data: Uint8Array): void {
    if (reg >= FRAME_BYTES) return
    for (let i = 0; i < data.length && reg + i < FRAME_BYTES; i++) {
      this.frame[reg + i] = data[i]! & 0x1f
    }
  }

  protected fetch(reg: number): number {
    if (reg === STICK_REG) return this.stick
    if (reg === FIRMWARE_REG) return 0x04
    return reg < FRAME_BYTES ? this.frame[reg]! : 0
  }

  override reset(): void {
    super.reset()
    this.frame.fill(0)
    this.stick = 0
  }
}

/** Pixel colours of the frame as `[r, g, b, ...]` bytes, pixel `y * 8 + x`. */
export function senseFrameToRgb(frame: Uint8Array): Uint8Array {
  const out = new Uint8Array(64 * 3)
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const p = y * 8 + x
      for (let c = 0; c < 3; c++) {
        out[p * 3 + c] = Math.round(((frame[y * 24 + c * 8 + x] ?? 0) & 0x1f) * (255 / 31))
      }
    }
  }
  return out
}

/**
 * HTS221 (humidity and temperature, 0x5F). Calibration is chosen so the datasheet formulas are
 * trivial: 0 % at count 0 and 100 % at count 10000, 0 degC at count 0 and 100 degC at count 10000.
 */
class Hts221 extends RegisterDevice {
  readonly regs = new Uint8Array(256)
  env: EnvironmentSample = DEFAULT_ENVIRONMENT_SAMPLE

  constructor() {
    super()
    this.initRegs()
  }

  private initRegs(): void {
    const r = this.regs
    r[0x0f] = 0xbc // WHO_AM_I
    r[0x30] = 0 // H0_rH_x2
    r[0x31] = 200 // H1_rH_x2
    r[0x32] = 0x00 // T0_degC_x8 low
    r[0x33] = 0x20 // T1_degC_x8 low (800 = 0x320)
    r[0x35] = 0x03 << 2 // msbs: T0 0, T1 3
    r[0x36] = 0
    r[0x37] = 0 // H0_T0_OUT = 0
    r[0x3a] = 10000 & 0xff
    r[0x3b] = 10000 >> 8 // H1_T0_OUT
    r[0x3c] = 0
    r[0x3d] = 0 // T0_OUT
    r[0x3e] = 10000 & 0xff
    r[0x3f] = 10000 >> 8 // T1_OUT
  }

  protected store(reg: number, data: Uint8Array): void {
    for (let i = 0; i < data.length; i++) {
      const at = reg + i
      if (at >= 0x20 && at <= 0x24) this.regs[at] = data[i]!
    }
  }

  protected fetch(reg: number): number {
    const h = s16(clamp(this.env.humidityPct, 0, 100) * 100)
    const t = s16(this.env.temperatureC * 100)
    if (reg === 0x27) return 0x03 // STATUS: new data
    if (reg === 0x28) return h & 0xff
    if (reg === 0x29) return h >> 8
    if (reg === 0x2a) return t & 0xff
    if (reg === 0x2b) return t >> 8
    return this.regs[reg] ?? 0
  }
}

/** LPS25H (pressure, 0x5C): 4096 counts per hPa, temperature 42.5 + count / 480 degC. */
class Lps25h extends RegisterDevice {
  readonly regs = new Uint8Array(256)
  env: EnvironmentSample = DEFAULT_ENVIRONMENT_SAMPLE
  hpa = 1013.25

  constructor() {
    super()
    this.regs[0x0f] = 0xbd // WHO_AM_I
  }

  protected store(reg: number, data: Uint8Array): void {
    for (let i = 0; i < data.length; i++) {
      const at = reg + i
      if (at >= 0x10 && at <= 0x24) this.regs[at] = data[i]!
    }
  }

  protected fetch(reg: number): number {
    const p = Math.round(this.hpa * 4096) & 0xffffff
    const t = s16((this.env.temperatureC - 42.5) * 480)
    if (reg === 0x27) return 0x03
    if (reg === 0x28) return p & 0xff
    if (reg === 0x29) return (p >> 8) & 0xff
    if (reg === 0x2a) return p >> 16
    if (reg === 0x2b) return t & 0xff
    if (reg === 0x2c) return t >> 8
    return this.regs[reg] ?? 0
  }
}

export interface Vec3 {
  readonly x: number
  readonly y: number
  readonly z: number
}

/** `R^T v` for the part rotation `q` (Three.js axes: x right, y up, z towards the viewer). */
function toBody(q: SimQuat, v: readonly [number, number, number]): [number, number, number] {
  const [x, y, z, w] = q
  const [vx, vy, vz] = v
  // conjugate rotation: v' = v + 2w(-q x v) + 2(-q) x ((-q) x v)
  const nx = -x
  const ny = -y
  const nz = -z
  const tx = 2 * (ny * vz - nz * vy)
  const ty = 2 * (nz * vx - nx * vz)
  const tz = 2 * (nx * vy - ny * vx)
  return [
    vx + w * tx + (ny * tz - nz * ty),
    vy + w * ty + (nz * tx - nx * tz),
    vz + w * tz + (nx * ty - ny * tx),
  ]
}

/** Three.js body vector to Sense HAT axes (x along the 65 mm side, y towards the header, z up). */
function toSenseAxes(v: readonly [number, number, number]): Vec3 {
  return { x: v[0], y: -v[2], z: v[1] }
}

/** Earth's field in the world (Three.js axes), gauss: 0.40 down, 0.25 towards north (-Z). */
const EARTH_FIELD: readonly [number, number, number] = [0, -0.4, -0.25]

/** What the IMU reads for a HAT placed with rotation `q`: acceleration in g and field in gauss. */
export function senseImuState(q: SimQuat): { accel: Vec3; mag: Vec3 } {
  return {
    accel: toSenseAxes(toBody(q, [0, 1, 0])),
    mag: toSenseAxes(toBody(q, EARTH_FIELD)),
  }
}

/** LSM9DS1 accelerometer + gyroscope (0x6A) or magnetometer (0x1C), default ranges. */
class Lsm9ds1 extends RegisterDevice {
  readonly regs = new Uint8Array(256)

  constructor(
    private readonly kind: 'ag' | 'mag',
    private readonly imu: () => { accel: Vec3; mag: Vec3 },
  ) {
    super()
    this.regs[0x0f] = kind === 'ag' ? 0x68 : 0x3d // WHO_AM_I
  }

  protected store(reg: number, data: Uint8Array): void {
    for (let i = 0; i < data.length; i++) {
      const at = reg + i
      if (at >= 0x10 && at <= 0x37 && !(this.kind === 'ag' ? at >= 0x17 && at <= 0x2d : at >= 0x27)) {
        this.regs[at] = data[i]!
      }
    }
  }

  protected fetch(reg: number): number {
    const { accel, mag } = this.imu()
    if (this.kind === 'ag') {
      if (reg === 0x17) return 0x07 // STATUS_REG: data ready
      if (reg >= 0x18 && reg <= 0x1d) return 0 // gyroscope: at rest
      if (reg >= 0x28 && reg <= 0x2d) {
        const axis = [accel.x, accel.y, accel.z][(reg - 0x28) >> 1]!
        const raw = s16(axis / 0.000061) // +-2 g: 0.061 mg/LSB
        return reg & 1 ? raw >> 8 : raw & 0xff
      }
    } else {
      if (reg === 0x27) return 0x0f
      if (reg >= 0x28 && reg <= 0x2d) {
        const axis = [mag.x, mag.y, mag.z][(reg - 0x28) >> 1]!
        const raw = s16(axis / 0.00014) // +-4 gauss: 0.14 mgauss/LSB
        return reg & 1 ? raw >> 8 : raw & 0xff
      }
    }
    return this.regs[reg] ?? 0
  }
}

/**
 * Sense HAT (`hat_sense`): the 8x8 RGB LED matrix and the 5-way joystick (an ATtiny on 0x46), the
 * HTS221 humidity / temperature sensor (0x5F), the LPS25H pressure sensor (0x5C) and the LSM9DS1
 * IMU (0x6A accelerometer + gyroscope, 0x1C magnetometer), all on the Pi's I2C bus 1. Temperature
 * and humidity follow the world environment at the HAT's position (ADR-083, so the sensor curves
 * and the room sliders apply); pressure is the `pressure_hpa` property; the IMU follows the HAT's
 * placed rotation (a flat HAT reads 1 g on Z, tilt the Pi in the scene to change it). The matrix is
 * drawn as 64 NeoPixel-like lights, the joystick is pressed with the mouse like the LCD keypad keys.
 */
export const senseHatBehaviour: PartBehaviourModule = {
  partIds: ['hat_sense'],
  fidelity: 'behavioural',
  create(ctx: PartInitContext): PartBehaviourInstance {
    const matrix = new MatrixDevice()
    const humidity = new Hts221()
    const pressure = new Lps25h()
    pressure.hpa = readNumber(ctx.properties, 'pressure_hpa', 1013.25)
    const imuState = senseImuState(ctx.rotation)
    const imu = () => imuState
    const ag = new Lsm9ds1('ag', imu)
    const mag = new Lsm9ds1('mag', imu)
    const devices: Readonly<Record<number, RegisterDevice>> = {
      [SENSE_ADDR.matrix]: matrix,
      [SENSE_ADDR.humidity]: humidity,
      [SENSE_ADDR.pressure]: pressure,
      [SENSE_ADDR.accelGyro]: ag,
      [SENSE_ADDR.magnet]: mag,
    }
    let on = false

    const i2c: I2cSlaveBehaviour = {
      addresses: Object.keys(devices).map(Number),
      write: (address, data, timeNs) => {
        if (on) devices[address]?.write(data, timeNs)
      },
      read: (address, timeNs) => (on ? (devices[address]?.read(timeNs) ?? 0xff) : 0xff),
    }

    return {
      i2c,
      step(inputs: PartBehaviourInputs): PartBehaviourOutputs {
        const now = powered(inputs.pins, '5V_1', 'GND_1', 3)
        if (!now && on) matrix.reset()
        on = now
        humidity.env = inputs.environment
        pressure.env = inputs.environment
        let stick = 0
        for (const key of inputs.pressedKeys ?? []) stick |= SENSE_STICK_BITS[key] ?? 0
        matrix.stick = stick
        const rgb = on ? senseFrameToRgb(matrix.frame) : new Uint8Array(64 * 3)
        return { visual: { kind: 'neopixel', pixelsRgb: rgb, pixelCount: 64 } }
      },
      reset() {
        matrix.reset()
        on = false
      },
    }
  },
}

// --------------------------------------------------------------------------- 3-relay HAT

/** Relay k (1..3) is driven by this BCM pin (the usual 3-channel relay HAT: K1 26, K2 20, K3 21). */
export const RELAY_HAT_PINS: readonly string[] = ['GPIO26', 'GPIO20', 'GPIO21']

/**
 * 3-relay HAT (`hat_relay_3ch`): three copies of the `relay_1ch` behaviour on BCM 26, 20 and 21,
 * coils fed from the Pi's 5 V and ground, contacts `K<n>_COM`, `K<n>_NO`, `K<n>_NC`. The usual
 * boards are active low (a LOW pin energises the relay): property `trigger`, default `low`.
 */
export const relayHatBehaviour: PartBehaviourModule = {
  partIds: ['hat_relay_3ch'],
  fidelity: 'behavioural',
  create(ctx: PartInitContext): PartBehaviourInstance {
    const relays = RELAY_HAT_PINS.map(() =>
      relayBehaviour.create({
        ...ctx,
        partId: 'relay_1ch',
        properties: { ...ctx.properties, trigger: ctx.properties.trigger ?? 'low' },
      }),
    )
    return {
      step(inputs: PartBehaviourInputs): PartBehaviourOutputs {
        const bridges: DynamicPinBridge[] = []
        const energized: boolean[] = []
        relays.forEach((relay, i) => {
          const out = relay.step({
            ...inputs,
            pins: remap(inputs.pins, { VCC: '5V_1', GND: 'GND_1', IN: RELAY_HAT_PINS[i]! }),
            pinEdges: undefined,
          })
          for (const b of out.bridges ?? []) {
            bridges.push({ ...b, pinA: `K${i + 1}_${b.pinA}`, pinB: `K${i + 1}_${b.pinB}` })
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

// --------------------------------------------------------------------------- motor driver HAT

/**
 * PCA9685 channel of each TB6612 pin of motor 1 and 2, as `adafruit_motorkit` uses them: `in1` is the
 * input of the A terminal (the "positive" PWM of a DCMotor), `in2` the input of the B terminal.
 */
export const MOTOR_HAT_CHANNELS: readonly { readonly pwm: number; readonly in1: number; readonly in2: number }[] = [
  { pwm: 8, in1: 9, in2: 10 }, // M1 (stepper coil A)
  { pwm: 13, in1: 11, in2: 12 }, // M2 (stepper coil B)
]

/** PCA9685 16-channel PWM controller: 4 registers per channel from 0x06 (ON_L, ON_H, OFF_L, OFF_H). */
export class Pca9685 extends RegisterDevice {
  protected override readonly pointerMask = 0xff
  readonly regs = new Uint8Array(256)

  constructor() {
    super()
    this.reset()
  }

  override reset(): void {
    super.reset()
    this.regs.fill(0)
    this.regs[0x00] = 0x11 // MODE1: sleep, all-call
    this.regs[0x01] = 0x04 // MODE2
    this.regs[0xfe] = 0x1e // PRESCALE (200 Hz)
    for (let ch = 0; ch < 16; ch++) this.regs[0x09 + 4 * ch] = 0x10 // OFF_H: full off
  }

  protected store(reg: number, data: Uint8Array): void {
    for (let i = 0; i < data.length; i++) {
      const at = reg + i
      if (at >= 0xfa && at <= 0xfd) {
        // ALL_LED registers write every channel
        for (let ch = 0; ch < 16; ch++) this.regs[0x06 + 4 * ch + (at - 0xfa)] = data[i]!
      } else if (at <= 0xff) {
        this.regs[at] = data[i]!
      }
    }
  }

  protected fetch(reg: number): number {
    return this.regs[reg] ?? 0
  }

  /** Average output of a channel in `[0, 1]`. */
  duty(channel: number): number {
    const base = 0x06 + 4 * channel
    const on = this.regs[base]! | ((this.regs[base + 1]! & 0x0f) << 8)
    const off = this.regs[base + 2]! | ((this.regs[base + 3]! & 0x0f) << 8)
    if (this.regs[base + 3]! & 0x10) return 0 // full off wins
    if (this.regs[base + 1]! & 0x10) return 1
    return ((off - on) & 0xfff) / 4096
  }

  get asleep(): boolean {
    return (this.regs[0x00]! & 0x10) !== 0
  }
}

/** What a TB6612 channel does for the signed drive and the two input levels. */
export function tb6612State(
  pwm: number,
  in1: number,
  in2: number,
): { mode: 'forward' | 'reverse' | 'brake' | 'coast'; duty: number } {
  const drive = pwm * (in1 - in2)
  if (Math.abs(drive) > 0.004) {
    return { mode: drive > 0 ? 'forward' : 'reverse', duty: Math.min(1, Math.abs(drive)) }
  }
  if (in1 > 0.5 && in2 > 0.5) return { mode: 'brake', duty: 0 }
  if (in1 < 0.004 && in2 < 0.004) return { mode: 'coast', duty: 0 }
  return { mode: 'brake', duty: 0 }
}

/**
 * Motor driver HAT (`hat_motor_pca9685`, I2C 0x60 like the Adafruit DC and Stepper HAT): a PCA9685
 * PWM chip feeds a TB6612 H-bridge for two DC motors on M1 and M2, or one stepper on both. The Pi
 * talks to the PCA9685 registers (the `adafruit_motorkit` stand-in does exactly that); the HAT turns
 * the channels into drive on the terminals M1_A / M1_B and M2_A / M2_B from the motor supply VM
 * (4.5 V or more) minus the bridge drop (`drop_v`, 0.5 V). A terminal driven high with a PWM duty is
 * the same electrical drive an L298N output gives, so a DC motor on them reuses the motor model.
 */
export const motorHatBehaviour: PartBehaviourModule = {
  partIds: ['hat_motor_pca9685'],
  fidelity: 'behavioural',
  create(ctx: PartInitContext): PartBehaviourInstance {
    const address = parseI2cAddress(ctx.properties.i2c_address, 0x60)
    const dropV = readNumber(ctx.properties, 'drop_v', 0.5)
    const pca = new Pca9685()
    let logicOn = false
    const i2c: I2cSlaveBehaviour = {
      addresses: [address],
      write: (_a, data, timeNs) => {
        if (logicOn) pca.write(data, timeNs)
      },
      read: (_a, timeNs) => (logicOn ? pca.read(timeNs) : 0xff),
    }
    return {
      i2c,
      step(inputs: PartBehaviourInputs): PartBehaviourOutputs {
        const now = powered(inputs.pins, '5V_1', 'GND_1', 3)
        if (!now && logicOn) pca.reset()
        logicOn = now
        const pinDrives: Record<string, PinDriveOutput> = {}
        const motors: string[] = []
        const vm = pinDrive(inputs.pins.VM)
        const gnd = pinDrive(inputs.pins.VM_GND)
        const supplied = vm !== null && gnd !== null && vm.voltage - gnd.voltage >= 4.5
        MOTOR_HAT_CHANNELS.forEach((ch, index) => {
          const n = index + 1
          if (!logicOn || pca.asleep) {
            motors.push('coast')
            return
          }
          const state = tb6612State(pca.duty(ch.pwm), pca.duty(ch.in1), pca.duty(ch.in2))
          motors.push(state.mode)
          if (!supplied) return
          const high = Math.max(0, vm.voltage - gnd.voltage - dropV)
          const a = `M${n}_A`
          const b = `M${n}_B`
          const duty = state.duty < 0.995 ? { pwmDuty: state.duty } : {}
          if (state.mode === 'forward') {
            pinDrives[a] = { mode: 'output_high', voltage: high, ...duty }
            pinDrives[b] = { mode: 'output_low' }
          } else if (state.mode === 'reverse') {
            pinDrives[b] = { mode: 'output_high', voltage: high, ...duty }
            pinDrives[a] = { mode: 'output_low' }
          } else if (state.mode === 'brake') {
            pinDrives[a] = { mode: 'output_low' }
            pinDrives[b] = { mode: 'output_low' }
          }
        })
        return {
          pinDrives,
          visual: {
            kind: 'motor_shield',
            powered: supplied && logicOn,
            register: 0,
            motors,
          },
        }
      },
      reset() {
        pca.reset()
        logicOn = false
      },
    }
  },
}

export const HAT_BEHAVIOURS: readonly PartBehaviourModule[] = [
  senseHatBehaviour,
  relayHatBehaviour,
  motorHatBehaviour,
]
