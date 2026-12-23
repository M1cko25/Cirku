import type { PartManifest } from '../types'
import type { PartControlValues } from './controls'
import type { PartFidelity } from './schema'

export type SimVec3 = readonly [number, number, number]
export type SimQuat = readonly [number, number, number, number]

/** Deterministic PRNG interface structurally compatible with `@cirku/sim-core`'s `Rng`. */
export interface BehaviourRng {
  /** Uniform float in `[0, 1)`. */
  next(): number
  /** Uniform integer in `[0, maxExclusive)`. */
  nextInt(maxExclusive: number): number
}

/** Scalar environmental fields sampled at a 3D world position and virtual time. */
export interface EnvironmentSample {
  /** Ambient / local temperature in °C. */
  readonly temperatureC: number
  /** Relative humidity in % RH (`[0, 100]`). */
  readonly humidityPct: number
  /** Illuminance in lux (`>= 0`). */
  readonly lightLux: number
  /** Normalized illuminance in `[0, 1]` (0 = dark, 1 = bright daylight). */
  readonly lightNormalized: number
  /** Volumetric soil moisture fraction in `[0, 1]`. */
  readonly soilMoisture: number
  /** Soil moisture percentage in `[0, 100]`. */
  readonly soilMoisturePct: number
  /** Gas level in ppm as an air quality sensor sees it (about 400 in clean air). */
  readonly gasPpm: number
  /** Active spatial zone id at the sampled coordinate (`'global'` if outside custom zones). */
  readonly zoneId: string
}

export const DEFAULT_ENVIRONMENT_SAMPLE: EnvironmentSample = {
  temperatureC: 22,
  humidityPct: 50,
  lightLux: 400,
  lightNormalized: 0.4,
  soilMoisture: 0.4,
  soilMoisturePct: 40,
  gasPpm: 400,
  zoneId: 'global',
}

/** Result of a directional raycast against scene obstacles and world agents (e.g. HC-SR04). */
export interface WorldObstacleHit {
  /** Distance from ray origin to nearest surface hit in metres. */
  readonly distanceM: number
  /** Hit point in world metres. */
  readonly point: SimVec3
  /** Identifier of the hit agent or obstacle. */
  readonly targetId: string
  /** Target category (e.g. `'person'`, `'wall'`). */
  readonly targetKind: string
}

/** Result of querying warm-body motion inside a sensor cone (e.g. PIR HC-SR501). */
export interface WorldMotionSample {
  /** True when a moving agent/person is inside the sensor's FOV cone and detection range. */
  readonly detected: boolean
  /** Nearest detected moving target distance in metres, or `null` if none. */
  readonly nearestDistanceM: number | null
  /** Speed of the nearest moving target in m/s (`0` when none/stationary). */
  readonly targetSpeedMps: number
}

/** Water around a part (Water Simulation v1): the tank it is in, rain, or the hose through it. */
export interface WaterSample {
  /** Water above the part's lowest point, metres (0 = dry). */
  readonly depthM: number
  /** Cloudiness of the water around it, NTU. */
  readonly ntu: number
  /** Salt in the water around it, grams per litre. */
  readonly saltPpt: number
  /** Rain falling on it: 0 none to 1 heavy. */
  readonly rain: number
  /** Water running through it, litres per minute (valves and flow sensors). */
  readonly flowLpm: number
}

export const NO_WATER: WaterSample = { depthM: 0, ntu: 0, saltPpt: 0, rain: 0, flowLpm: 0 }

/** Read-only world context passed to deterministic part behaviours. */
export interface WorldContext {
  /** Sample environmental fields at a 3D world position and virtual time. */
  sampleEnvironment(position: SimVec3, timeNs: bigint): EnvironmentSample
  /** Cast a ray in world space and return the nearest obstacle/agent hit within `maxRangeM`, or `null`. */
  raycast(
    origin: SimVec3,
    direction: SimVec3,
    maxRangeM: number,
    timeNs: bigint,
  ): WorldObstacleHit | null
  /** Sense warm-body motion within a directional cone (FOV in degrees, range in metres). */
  senseMotion(
    origin: SimVec3,
    direction: SimVec3,
    fovDeg: number,
    rangeM: number,
    timeNs: bigint,
  ): WorldMotionSample
  /** Water around a placed part; absent when the world has no water. */
  sampleWater?(partInstanceId: string, position: SimVec3): WaterSample
  /**
   * Infrared of the flames inside a cone, in kW of fire per square metre of distance; 0 = none in
   * view. Absent when the world has no fire.
   */
  senseFlame?(origin: SimVec3, direction: SimVec3, fovDeg: number, timeNs: bigint): number
}

/** No-op world context returning default ambient environment and no obstacles/motion. */
export const EMPTY_WORLD_CONTEXT: WorldContext = {
  sampleEnvironment: () => DEFAULT_ENVIRONMENT_SAMPLE,
  raycast: () => null,
  senseMotion: () => ({ detected: false, nearestDistanceM: null, targetSpeedMps: 0 }),
}

export type PinLogicLevel = 'high' | 'low' | 'pullup_high' | 'floating' | 'conflict'

export type BehaviourPinDriverMode = 'output_high' | 'output_low' | 'input' | 'input_pullup'

/**
 * Nearest driven voltage seen from a pin through series resistors (no-load estimate): the pin
 * itself when its net is driven (`resistanceOhm: 0`), otherwise the driven net reached through the
 * lowest-resistance resistor chain. Absent when no driven net can be reached.
 */
export interface PinResistiveDrive {
  readonly voltage: number
  readonly resistanceOhm: number
  /** Hardware PWM duty of the driving pin in `[0, 1]` (`1` for a steady level). */
  readonly pwmDuty: number
}

/** Electrical snapshot of one pin at the current simulation slice. */
export interface PinElectricalState {
  readonly level: PinLogicLevel
  /** Resolved digital boolean (`true` = HIGH, `false` = LOW, `null` = floating/conflict). */
  readonly digital: boolean | null
  /** Resolved voltage in volts when known, otherwise `null`. */
  readonly voltage: number | null
  /** Optional hardware PWM duty cycle in `[0, 1]`. */
  readonly pwmDuty?: number
  /** Optional PWM / tone frequency in Hz. */
  readonly frequencyHz?: number
  /** Driven voltage reached through series resistors (base/segment resistors, backlight resistor). */
  readonly resistive?: PinResistiveDrive
}

/** Sub-slice digital transition observed on a pin (used for 1-wire, ultrasonic TRIG, servo PWM, WS2812B). */
export interface DigitalEdgeEvent {
  readonly pinId: string
  readonly timeNs: bigint
  readonly level: boolean
  readonly mode: BehaviourPinDriverMode
}

/** I2C bus transaction addressed to a peripheral part during a simulation slice. */
export interface I2cTransaction {
  readonly address: number
  readonly direction: 'write' | 'read'
  readonly data: Uint8Array
  readonly timeNs: bigint
}

/** Inputs passed to `PartBehaviourInstance.step()` on each simulation slice. */
export interface PartBehaviourInputs {
  /** Virtual timestamp at slice end in nanoseconds. */
  readonly timeNs: bigint
  /** Slice duration in nanoseconds. */
  readonly dtNs: bigint
  /** Current electrical state of each pin on this part, keyed by `pinId`. */
  readonly pins: Readonly<Record<string, PinElectricalState>>
  /** Fine-grained pin transitions observed during `[timeNs - dtNs, timeNs]`. */
  readonly pinEdges?: readonly DigitalEdgeEvent[]
  /** I2C transactions addressed to this part during this slice. */
  readonly i2cTransactions?: readonly I2cTransaction[]
  /** Pre-sampled environmental conditions at this part's 3D world position. */
  readonly environment: EnvironmentSample
  /** World query handle for directional/raycast sensing and custom sampling. */
  readonly world: WorldContext
  /** Deterministic per-instance PRNG. */
  readonly rng: BehaviourRng
  /** Latest infrared remote command transmitted in the scene (for IR receivers such as VS1838B). */
  readonly irSignal?: {
    readonly seq: number
    readonly address: number
    readonly command: number
  } | null
  /** Keys held down on this part (keypad-like parts such as the LCD keypad shield). */
  readonly pressedKeys?: readonly string[]
  /** What this part's own controls are set to, by control id (Custom Controls v1). */
  readonly controls?: PartControlValues
  /** The user touches this part or holds something in front of it (TTP223, IR obstacle sensor). */
  readonly touched?: boolean
  /** RFID cards in this reader's field, nearest first. */
  readonly rfidCards?: readonly RfidCardHandle[]
}

/** An RFID card as the simulation hands it to a reader; the reader's module knows the class. */
export interface RfidCardHandle {
  readonly id: string
  readonly uid: readonly number[]
}

/** Digital drive asserted by a part onto one of its pins. */
export interface PinDriveOutput {
  readonly mode: BehaviourPinDriverMode
  readonly voltage?: number
  /** Average duty in `[0, 1]` when the part switches the drive (an L298N output on a PWM enable). */
  readonly pwmDuty?: number
}

/** Timed sub-slice pin pulse scheduled by a part (e.g. DHT22 40-bit frame or HC-SR04 ECHO pulse). */
export interface ScheduledPinPulse {
  readonly pinId: string
  /** Absolute virtual timestamp in nanoseconds when the transition occurs. */
  readonly atNs: bigint
  readonly level: boolean
  readonly mode?: BehaviourPinDriverMode
}

/** Dynamic internal electrical bridge closed by a part (e.g. relay COM->NO or tactile switch). */
export interface DynamicPinBridge {
  readonly pinA: string
  readonly pinB: string
  readonly resistanceOhm?: number
}

export interface LedVisualState {
  readonly kind: 'led'
  readonly brightness: number
  readonly color?: string
}

export interface ServoVisualState {
  readonly kind: 'servo'
  /** Current horn angle in degrees (typically `0..180`). */
  readonly angleDeg: number
}

export interface RelayVisualState {
  readonly kind: 'relay'
  readonly energized: boolean
  readonly activeContact: 'NO' | 'NC'
}

export interface BuzzerVisualState {
  readonly kind: 'buzzer'
  readonly active: boolean
  readonly frequencyHz: number
  readonly volume: number
}

export interface OledVisualState {
  readonly kind: 'oled'
  readonly width: number
  readonly height: number
  /** Packed 1-bit monochrome framebuffer (`(width * height) / 8` bytes, SSD1306 page layout). */
  readonly framebuffer: Uint8Array
  readonly displayOn: boolean
  readonly inverted: boolean
}

export interface NeoPixelVisualState {
  readonly kind: 'neopixel'
  /** Flat RGB byte array of length `pixelCount * 3` (`[r0, g0, b0, ...]`). */
  readonly pixelsRgb: Uint8Array
  readonly pixelCount: number
}

export interface Seg7VisualState {
  readonly kind: 'seg7'
  /** Segment bit mask per digit, left to right: bit 0 = a ... bit 6 = g, bit 7 = dp (or the colon). */
  readonly segments: Uint8Array
  /** Colon lit (4-digit TM1637 modules: the dp bit of the second digit). */
  readonly colon: boolean
  /** Overall brightness in `[0, 1]` (TM1637 brightness 0..7, or the segment current ratio). */
  readonly brightness: number
  /** False when the module is unpowered or switched off. */
  readonly on: boolean
}

export interface LcdVisualState {
  readonly kind: 'lcd'
  readonly cols: number
  readonly rows: number
  /** Visible character codes, row-major (`rows * cols`), after display shift. */
  readonly chars: Uint8Array
  /** Eight custom glyphs, 8 rows each (low 5 bits per row). */
  readonly cgram: Uint8Array
  readonly displayOn: boolean
  readonly cursorOn: boolean
  readonly blinkOn: boolean
  /** Cursor position inside the visible window, or `null` when it is scrolled out. */
  readonly cursor: { readonly col: number; readonly row: number } | null
  readonly backlight: boolean
  /** Backlight colour name from the part properties (`blue`, `green`, ...). */
  readonly backlightColor: string
  /** Contrast screw, `0..1` (0.5 = sharp; absent = 0.5). */
  readonly contrast?: number
}

export interface MotorVisualState {
  readonly kind: 'motor'
  /** Shaft speed as a fraction of the rated speed in `[-1, 1]` (negative = reversed). */
  readonly speed: number
  /** Estimated shaft speed in revolutions per minute (signed). */
  readonly rpm: number
  /** Voltage across the motor in volts (signed). */
  readonly volts: number
  /** Current drawn in amps (estimate from the part properties). */
  readonly currentA: number
}

export interface SolenoidVisualState {
  readonly kind: 'solenoid'
  /** True when the coil is energised and the latch is pulled in (door unlocked). */
  readonly retracted: boolean
  /** Latch travel in `[0, 1]` (0 = extended / locked, 1 = fully retracted). */
  readonly position: number
  readonly volts: number
  readonly currentA: number
}

export interface TransistorVisualState {
  readonly kind: 'transistor'
  readonly on: boolean
}

export interface RgbLedVisualState {
  readonly kind: 'rgb'
  /** Brightness of the red, green and blue die in `[0, 1]`. */
  readonly r: number
  readonly g: number
  readonly b: number
}

export interface DriverVisualState {
  readonly kind: 'driver'
  /** Motor supply (VS) is on. */
  readonly powered: boolean
  readonly channelA: string
  readonly channelB: string
}

/** One pin of a logic IC as the inspector shows it (ADR-090). */
export interface LogicPinReading {
  /** `floating` = nothing drives the pin (an input) or the output is off (high-impedance). */
  readonly level: 'high' | 'low' | 'floating'
  readonly volts: number | null
  /** An output shorted to another output (red dot). */
  readonly problem?: boolean
}

/** Live state of a 74HC gate or shift register chip (ADR-090). */
export interface LogicVisualState {
  readonly kind: 'logic'
  /** VCC and GND are both connected to a supply of 2 V to 6 V. */
  readonly powered: boolean
  readonly vcc: number
  readonly pins: Readonly<Record<string, LogicPinReading>>
  /** 74HC595 only: the shift register and the latched outputs, bit 0 = QA. */
  readonly shift?: number
  readonly latch?: number
}

/** Four relays of the relay shield (`shield_relay_4ch`), K1..K4. */
export interface RelayBankVisualState {
  readonly kind: 'relay_bank'
  readonly energized: readonly boolean[]
}

/** L293D motor shield: motor supply present, the direction register and what each motor does. */
export interface MotorShieldVisualState {
  readonly kind: 'motor_shield'
  readonly powered: boolean
  /** The 74HC595 outputs (bit 0 = QA). */
  readonly register: number
  /** `forward`, `reverse`, `brake` or `coast` for M1..M4. */
  readonly motors: readonly string[]
}

export interface SensorVisualState {
  readonly kind: 'sensor'
  readonly readings: Readonly<Record<string, number | boolean | string | undefined>>
}

/** Shown on a custom part whose behaviour script threw or ran too long (step 7.9). */
export interface ScriptVisualState {
  readonly kind: 'script'
  readonly status: 'stopped'
  readonly reason: string
}

export type PartVisualState =
  | LedVisualState
  | ServoVisualState
  | RelayVisualState
  | BuzzerVisualState
  | OledVisualState
  | NeoPixelVisualState
  | Seg7VisualState
  | LcdVisualState
  | MotorVisualState
  | SolenoidVisualState
  | TransistorVisualState
  | RgbLedVisualState
  | DriverVisualState
  | LogicVisualState
  | RelayBankVisualState
  | MotorShieldVisualState
  | SensorVisualState
  | ScriptVisualState

/** Outputs returned by `PartBehaviourInstance.step()` for one simulation slice. */
export interface PartBehaviourOutputs {
  /** Digital pin drives asserted by this part (`pinId -> PinDriveOutput`). */
  readonly pinDrives?: Readonly<Record<string, PinDriveOutput>>
  /** Analog voltages presented to connected ADC inputs (`pinId -> volts`). */
  readonly analogVoltages?: Readonly<Record<string, number>>
  /** Timed sub-slice pin pulses (e.g. DHT22 response bits, HC-SR04 echo high/low edges). */
  readonly pulses?: readonly ScheduledPinPulse[]
  /** Dynamic internal electrical connections closed in this slice (e.g. relay COM-NO). */
  readonly bridges?: readonly DynamicPinBridge[]
  /** Optional I2C read response payloads matching read transactions in this slice. */
  readonly i2cReadResponses?: readonly Uint8Array[]
  /** Optional 3D/inspector visual state snapshot. */
  readonly visual?: PartVisualState
}

/** Static initialization context passed to `PartBehaviourModule.create()`. */
export interface PartInitContext {
  readonly partInstanceId: string
  readonly partId: string
  readonly manifest: PartManifest
  /** Effective properties (manifest defaults merged with placed part overrides). */
  readonly properties: Readonly<Record<string, unknown>>
  /** Placed world position in metres. */
  readonly position: SimVec3
  /** Placed world rotation quaternion `[x, y, z, w]`. */
  readonly rotation: SimQuat
  /** Unit forward vector in world space derived from `rotation` (local +Z rotated). */
  readonly forward: SimVec3
  /** Deterministic per-instance PRNG. */
  readonly rng: BehaviourRng
  /** Latest infrared remote command transmitted in the scene (for IR receivers such as VS1838B). */
  readonly irSignal?: {
    readonly seq: number
    readonly address: number
    readonly command: number
  } | null
}

/**
 * A part that answers I2C reads (the Pi HATs, ADR-094): the bridge registers each address on the
 * host's I2C bus and calls these synchronously while the host's program runs, so a read returns
 * what the part holds at that moment. `write` gets one whole write transaction (register pointer
 * first), `read` is called once per byte the master reads. Keep them pure: state only.
 */
export interface I2cSlaveBehaviour {
  readonly addresses: readonly number[]
  write(address: number, data: Uint8Array, timeNs: bigint): void
  read(address: number, timeNs: bigint): number
}

/**
 * A part on the board's hardware SPI bus (the RC522 RFID reader). The bridge finds the board pins
 * its `pins` are wired to and calls these synchronously while the sketch runs, between a chip
 * select going LOW and HIGH. Keep them pure: state only, time comes in through `timeNs`.
 */
export interface SpiSlaveBehaviour {
  /** The part's own pin ids. */
  readonly pins: {
    readonly cs: string
    readonly sck: string
    readonly mosi: string
    readonly miso: string
  }
  select(): void
  deselect(): void
  /** One byte in, one byte out. */
  transfer(byte: number, timeNs: bigint): number
  /**
   * When the master is only polling a flag that cannot change yet: how long until it can. Guest
   * boards skip (part of) that time instead of polling thousands of times.
   */
  idleNs?(timeNs: bigint): bigint
  /**
   * An edge on one of the part's pins, at its exact time. `step` sees edges only at the end of the
   * slice, too late for a reset pin that is pulsed right before the first transfer.
   */
  pinEdge?(edge: DigitalEdgeEvent): void
}

/** Live stateful instance of a part's deterministic simulation behaviour. */
export interface PartBehaviourInstance {
  /** Present on parts that answer I2C reads: they own their addresses (no `i2c_address` property). */
  readonly i2c?: I2cSlaveBehaviour
  /** Present on parts that sit on the SPI bus. */
  readonly spi?: SpiSlaveBehaviour
  /** Advance the part by one simulation slice and produce electrical + visual outputs. */
  step(inputs: PartBehaviourInputs): PartBehaviourOutputs
  /** Reset all internal state back to virtual t = 0. */
  reset(): void
}

/** Pure TypeScript module contract implemented by every simulated Cirku part (Part SDK v1). */
export interface PartBehaviourModule {
  /** One or more library `part.json` ids handled by this behaviour module. */
  readonly partIds: readonly string[]
  /** Simulation fidelity implemented by this behaviour. */
  readonly fidelity: PartFidelity
  /** Instantiate deterministic runtime state for one placed part instance. */
  create(ctx: PartInitContext): PartBehaviourInstance
}

/**
 * Rotate local `+Z` (`[0, 0, 1]`) by a quaternion `[x, y, z, w]` to obtain a unit forward vector
 * in world space (pure math, zero Three.js).
 */
export function computeForwardVector(rotation: SimQuat): SimVec3 {
  const [x, y, z, w] = rotation
  // q * (0, 0, 1) * q^-1
  const fx = 2 * (x * z + w * y)
  const fy = 2 * (y * z - w * x)
  const fz = 1 - 2 * (x * x + y * y)
  const len = Math.hypot(fx, fy, fz)
  if (len < 1e-8) return [0, 0, 1]
  return [fx / len, fy / len, fz / len]
}

/** Deterministic registry mapping `partId` -> `PartBehaviourModule`. */
export class PartBehaviourRegistry {
  readonly #modules = new Map<string, PartBehaviourModule>()

  register(module: PartBehaviourModule): this {
    for (const partId of module.partIds) {
      if (this.#modules.has(partId)) {
        throw new Error(`Behaviour module for part "${partId}" is already registered.`)
      }
      this.#modules.set(partId, module)
    }
    return this
  }

  get(partId: string): PartBehaviourModule | undefined {
    return this.#modules.get(partId)
  }

  has(partId: string): boolean {
    return this.#modules.has(partId)
  }

  listPartIds(): string[] {
    return [...this.#modules.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  }
}
