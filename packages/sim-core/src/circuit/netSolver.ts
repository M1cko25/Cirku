import {
  isValidPartPin,
  resolveBreadboardHoleNet,
  type PartManifest,
  type PartPin,
} from '@cirku/parts/types'
import { checkMounts, computeMountContacts } from '@cirku/parts/mounting'
import type { PartInstance, PinRef, Wire } from '@cirku/project-format'
import type { PinDriverMode } from '../events'
import { checkLogicIcs } from './logicIc'

/** Default logic / pull-up supply voltage when a pin manifest does not declare one. */
export const DEFAULT_SUPPLY_VOLTAGE = 5

/** Typical AVR internal pull-up resistance (ohms) used when an LED is driven through INPUT_PULLUP. */
export const DEFAULT_PULLUP_RESISTANCE_OHM = 40_000

/** Minimum forward current (mA) for an LED to be considered visibly lit. */
export const LED_MIN_LIT_CURRENT_MA = 0.1

/** Power-input pin IDs that accept external supply rather than sourcing voltage themselves. */
const POWER_INPUT_PIN_IDS = new Set(['VIN', 'RAW', 'DC_IN', 'VCC_IN'])

/** Part categories whose `power` pins are supply outputs (batteries, regulators, board 5V/3V3 pins). */
const POWER_SOURCE_CATEGORIES = new Set(['power', 'boards'])

/**
 * Whether a static `power` pin drives its net as a voltage source. Power pins on sensors, actuators,
 * displays and modules are supply inputs (loads), and so are pins marked `direction: "input"`
 * (e.g. a buck converter IN+) and the well-known board input pins (VIN, RAW, DC_IN).
 */
export function isPowerSourcePin(manifest: PartManifest | undefined, pin: PartPin): boolean {
  if (pin.type !== 'power') return false
  if (pin.direction === 'input') return false
  if (pin.direction === 'output' || pin.direction === 'power') return true
  if (POWER_INPUT_PIN_IDS.has(pin.id)) return false
  return manifest !== undefined && POWER_SOURCE_CATEGORIES.has(manifest.category)
}

/**
 * Whether a board feeds this pin from its USB plug when nothing else does (`properties.usb_out_pins`:
 * the VIN of an ESP32 DevKit or a NodeMCU, which carries the 5 V of USB behind a diode).
 */
function isUsbOutPin(manifest: PartManifest | undefined, pinId: string): boolean {
  const pins = manifest?.properties?.usb_out_pins
  return Array.isArray(pins) && pins.includes(pinId)
}

export type NetDriverKind = 'vcc' | 'gnd' | 'output_high' | 'output_low' | 'input_pullup'

export type NetLevel = 'high' | 'low' | 'pullup_high' | 'floating' | 'conflict'

export interface PinDriveInput {
  readonly partInstanceId: string
  readonly pinId: string
  readonly mode: PinDriverMode
  /** Optional nominal high voltage in volts (defaults to pin manifest voltage or 5 V). */
  readonly voltage?: number
  /** Optional PWM duty cycle in `[0, 1]` when driven by hardware PWM. */
  readonly pwmDuty?: number
  /** Largest current in amps the output can source or sink (HC logic outputs: 25 mA). */
  readonly currentLimitA?: number
}

/** Implicit physical electrical contact (e.g. a part lead plugged into a breadboard hole). */
export interface PinContact {
  readonly from: PinRef
  readonly to: PinRef
}

export interface NetDriver {
  readonly partInstanceId: string
  readonly pinId: string
  readonly kind: NetDriverKind
  readonly voltage: number
  readonly pwmDuty?: number
  /** Largest current in amps this output can drive (a logic IC output), when limited. */
  readonly currentLimitA?: number
  /** True for the output of a current-limited (CV/CC) source such as `bench_psu`. */
  readonly currentLimited?: boolean
}

export interface ResolvedNet {
  /** Deterministic net identifier (`net-0`, `net-1`, ...). */
  readonly id: string
  /** Sorted member pin references belonging to this electrical net. */
  readonly pins: readonly PinRef[]
  /** Active static & dynamic drivers connected to this net. */
  readonly drivers: readonly NetDriver[]
  /** Resolved digital logic state of the net. */
  readonly level: NetLevel
  /** Resolved digital boolean value (`true` = HIGH / PULLUP_HIGH, `false` = LOW, `null` = floating/conflict). */
  readonly digitalValue: boolean | null
  /** Resolved voltage in volts when unambiguous, otherwise `null`. */
  readonly voltage: number | null
}

export interface LedEvaluation {
  readonly partInstanceId: string
  readonly anodeNetId: string | null
  readonly cathodeNetId: string | null
  /** Driven net that feeds the anode through series resistors (null when unpowered). */
  readonly anodeSourceNetId: string | null
  readonly supplyVoltage: number | null
  readonly cathodeVoltage: number | null
  readonly forwardVoltage: number
  readonly seriesResistanceOhm: number
  readonly currentA: number
  readonly currentMa: number
  readonly lit: boolean
  /** Normalized brightness in `[0, 1]` relative to `max_current_ma`. */
  readonly brightness: number
  readonly overCurrent: boolean
}

export type CircuitDiagnosticCode =
  | 'short_vcc_gnd'
  | 'driver_conflict'
  | 'voltage_conflict'
  | 'overvoltage_pin'
  | 'led_no_resistor'
  | 'led_overcurrent'
  | 'invalid_pin'
  | 'ic_no_power'
  | 'ic_floating_input'
  | 'ic_output_short'
  | 'mount_wrong_host'
  | 'mount_voltage_mismatch'
  | 'mount_pin_conflict'

export type CircuitDiagnosticSeverity = 'error' | 'warning'

export interface CircuitDiagnostic {
  readonly code: CircuitDiagnosticCode
  readonly severity: CircuitDiagnosticSeverity
  readonly netId?: string
  readonly partInstanceId?: string
  readonly pins: readonly PinRef[]
  readonly message: string
}

export interface NetSolverInput {
  readonly parts: readonly PartInstance[]
  readonly wires: readonly Wire[]
  /** Optional implicit physical contacts (e.g. component pins inserted into breadboard holes). */
  readonly contacts?: readonly PinContact[]
  readonly catalog: ReadonlyMap<string, PartManifest>
  /** Dynamic runtime pin states (e.g. from MCU emulators). */
  readonly pinDrivers?: readonly PinDriveInput[]
  /** Set of currently pressed tactile push-button part instance IDs (closes pins 1-2 to 3-4). */
  readonly pressedButtons?: ReadonlySet<string>
  /** Potentiometer wiper positions in `[0, 1]` keyed by part instance ID (default 0.5). */
  readonly potRatios?: Readonly<Record<string, number>>
  /** SPDT switch positions (`0` = COM-A, `1` = COM-B) keyed by part instance ID (default `0`). */
  readonly switchPositions?: Readonly<Record<string, 0 | 1>>
  /** Multi-way DIP switch ON/OFF state per pole keyed by part instance ID (default all `false`). */
  readonly dipStates?: Readonly<Record<string, readonly boolean[]>>
  /** Currently pressed key labels on matrix keypads (`keypad_4x4`) keyed by part instance ID. */
  readonly pressedKeypadKeys?: Readonly<Record<string, readonly string[]>>
  /** Set of currently active/touched capacitive touch sensor (`touch_ttp223`) part instance IDs. */
  readonly touchedParts?: ReadonlySet<string>
  /** Fallback supply voltage in volts (default: 5). */
  readonly defaultSupplyVoltage?: number
  /** Internal pull-up resistance in ohms (default: 40_000). */
  readonly pullupResistanceOhm?: number
  /**
   * Live bench power supply settings keyed by part instance ID (e.g. knobs turned while running).
   * Missing fields fall back to the part's properties, then the manifest defaults.
   */
  readonly benchSupplies?: Readonly<Record<string, Partial<BenchSupplySettings>>>
}

/** User settings of a current-limited bench power supply (`bench_psu`). */
export interface BenchSupplySettings {
  /** Set voltage in volts. */
  readonly vSet: number
  /** Current limit in amps. */
  readonly iLimit: number
  /** Output switch; off disconnects the + and - terminals. */
  readonly outputOn: boolean
}

export type BenchSupplyMode = 'cv' | 'cc' | 'off'

/** Solved operating point of one bench power supply. */
export interface BenchSupplyEvaluation {
  readonly partInstanceId: string
  readonly settings: BenchSupplySettings
  /** `cv` = holding the set voltage, `cc` = holding the current limit, `off` = output off. */
  readonly mode: BenchSupplyMode
  /** Output voltage in volts (between + and -). */
  readonly voltage: number
  /** Output current in amps (never negative: the supply does not sink current). */
  readonly current: number
}

export interface NetSolverResult {
  readonly nets: readonly ResolvedNet[]
  readonly leds: readonly LedEvaluation[]
  readonly diagnostics: readonly CircuitDiagnostic[]
  /** Lookup map from `"partInstanceId:pinId"` to resolved net id. */
  readonly pinToNetId: ReadonlyMap<string, string>
  /** Lookup map from net id to ResolvedNet. */
  readonly netById: ReadonlyMap<string, ResolvedNet>
  /** Resolved analog voltages (volts) on nets driven by voltage dividers / potentiometers. */
  readonly analogNetVoltages: ReadonlyMap<string, number>
  /** Operating point of every bench power supply (CV / CC / off), sorted by part instance ID. */
  readonly supplies: readonly BenchSupplyEvaluation[]
  /** State of every voltage regulator (buck, 7805), sorted by part instance ID (ADR-032). */
  readonly regulators: readonly RegulatorEvaluation[]
  /** Helper to read the resolved net for a specific part pin. */
  getPinNet(partInstanceId: string, pinId: string): ResolvedNet | undefined
  /**
   * Nearest driven voltage seen from a part pin through series resistors (no-load estimate), or
   * `null` when no driven net is reachable. A driven pin returns its own voltage at 0 Ω.
   */
  getPinResistiveDrive(partInstanceId: string, pinId: string): PinResistiveDriveResult | null
}

export interface PinResistiveDriveResult {
  readonly voltage: number
  readonly resistanceOhm: number
  readonly pwmDuty: number
  /** Net id of the driven net that sets the voltage. */
  readonly sourceNetId: string
}

export type RegulatorMode = 'off' | 'dropout' | 'regulating'

/** Solved state of one voltage regulator (a `power` part with a `direction: "input"` pin). */
export interface RegulatorEvaluation {
  readonly partInstanceId: string
  /** `off` = input unpowered, `dropout` = output follows IN − dropout, `regulating` = set output. */
  readonly mode: RegulatorMode
  /** Voltage on the IN pin's net (null when unpowered / floating). */
  readonly inputVoltage: number | null
  /** Voltage driven on the output pin (null when off). */
  readonly outputVoltage: number | null
}

/** Dropout used when a regulator has no `dropout_v` property. */
export const DEFAULT_REGULATOR_DROPOUT_V = 2

/**
 * A regulator is a `power` part with a power pin marked `direction: "input"` (buck IN+, 7805 IN)
 * and a power output pin. Its output only drives while the input is powered (ADR-032).
 */
export function isRegulatorManifest(manifest: PartManifest | undefined): boolean {
  if (!manifest || isBenchSupplyManifest(manifest)) return false
  // Power parts, and base boards that say so (`properties.regulator`, 9.13: DC in -> 5 V and 3.3 V).
  if (manifest.category !== 'power' && manifest.properties?.regulator !== true) return false
  const hasInput = manifest.pins.some((p) => p.type === 'power' && p.direction === 'input')
  return hasInput && manifest.pins.some((p) => isPowerSourcePin(manifest, p))
}

/**
 * Regulator output for a given input voltage: the set output when IN − OUT ≥ dropout; below that
 * the output follows IN − dropout (as a real 7805 / buck at full duty does); off when the input is
 * unpowered or too low to give a positive output.
 */
export function evaluateRegulatorOutput(
  inputVoltage: number | null,
  setVoltage: number,
  dropoutV: number,
): { mode: RegulatorMode; outputVoltage: number | null } {
  if (inputVoltage === null || !Number.isFinite(inputVoltage)) {
    return { mode: 'off', outputVoltage: null }
  }
  const headroom = inputVoltage - dropoutV
  if (headroom >= setVoltage) return { mode: 'regulating', outputVoltage: setVoltage }
  if (headroom > REGULATOR_MIN_OUTPUT_V) return { mode: 'dropout', outputVoltage: headroom }
  return { mode: 'off', outputVoltage: null }
}

/** Below this output the regulator counts as off (no useful output). */
const REGULATOR_MIN_OUTPUT_V = 0.05

export function makePinKey(partInstanceId: string, pinId: string): string {
  return `${partInstanceId}:${pinId}`
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

class UnionFind {
  readonly #parent = new Map<string, string>()

  add(key: string): void {
    if (!this.#parent.has(key)) {
      this.#parent.set(key, key)
    }
  }

  find(key: string): string {
    this.add(key)
    let root = key
    while (this.#parent.get(root) !== root) {
      root = this.#parent.get(root)!
    }
    let curr = key
    while (curr !== root) {
      const next = this.#parent.get(curr)!
      this.#parent.set(curr, root)
      curr = next
    }
    return root
  }

  union(a: string, b: string): void {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra === rb) return
    // Deterministic root choice: smaller ASCII key becomes root
    if (compareAscii(ra, rb) <= 0) {
      this.#parent.set(rb, ra)
    } else {
      this.#parent.set(ra, rb)
    }
  }

  keys(): IterableIterator<string> {
    return this.#parent.keys()
  }
}

function getNumericProperty(
  part: PartInstance,
  manifest: PartManifest | undefined,
  key: string,
  fallback: number,
): number {
  const override = part.properties[key]
  if (typeof override === 'number' && Number.isFinite(override)) return override
  const def = manifest?.properties?.[key]
  if (typeof def === 'number' && Number.isFinite(def)) return def
  return fallback
}

function findManifestPin(manifest: PartManifest | undefined, pinId: string): PartPin | undefined {
  return manifest?.pins.find((p) => p.id === pinId)
}

interface ResistorEdge {
  readonly resistorId: string
  readonly otherNetId: string
  readonly resistanceOhm: number
}

interface DrivenPath {
  readonly netId: string
  readonly voltage: number
  readonly totalResistanceOhm: number
  readonly pwmDuty: number
}

/**
 * Find the lowest-resistance path from `startNetId` across series resistors to a driven net
 * (`high`, `low`, or `pullup_high`). Uses deterministic Dijkstra over the resistor graph.
 */
function findDrivenPath(
  startNetId: string,
  netById: ReadonlyMap<string, ResolvedNet>,
  resistorAdj: ReadonlyMap<string, readonly ResistorEdge[]>,
  pullupResistanceOhm: number,
  forbiddenNetId: string | null,
): DrivenPath | null {
  const dist = new Map<string, number>()
  const visited = new Set<string>()
  const queue: { netId: string; resistanceOhm: number }[] = [
    { netId: startNetId, resistanceOhm: 0 },
  ]
  dist.set(startNetId, 0)

  let best: DrivenPath | null = null

  while (queue.length > 0) {
    queue.sort((a, b) => {
      if (a.resistanceOhm !== b.resistanceOhm) return a.resistanceOhm - b.resistanceOhm
      return compareAscii(a.netId, b.netId)
    })
    const current = queue.shift()!
    if (visited.has(current.netId)) continue
    visited.add(current.netId)

    const net = netById.get(current.netId)
    if (net && net.voltage !== null && net.level !== 'conflict' && net.level !== 'floating') {
      const sourceResistance = net.level === 'pullup_high' ? pullupResistanceOhm : 0
      const totalResistanceOhm = current.resistanceOhm + sourceResistance
      const pwmDriver = net.drivers.find((d) => typeof d.pwmDuty === 'number')
      const pwmDuty = pwmDriver?.pwmDuty ?? 1
      if (
        best === null ||
        totalResistanceOhm < best.totalResistanceOhm ||
        (totalResistanceOhm === best.totalResistanceOhm && compareAscii(net.id, best.netId) < 0)
      ) {
        best = { netId: net.id, voltage: net.voltage, totalResistanceOhm, pwmDuty }
      }
      // Do not traverse past a strongly driven node
      if (net.level === 'high' || net.level === 'low') {
        continue
      }
    }

    const edges = resistorAdj.get(current.netId)
    if (!edges) continue
    for (const edge of edges) {
      if (edge.otherNetId === forbiddenNetId) continue
      if (visited.has(edge.otherNetId)) continue
      const nextR = current.resistanceOhm + edge.resistanceOhm
      const prevBest = dist.get(edge.otherNetId)
      if (prevBest === undefined || nextR < prevBest) {
        dist.set(edge.otherNetId, nextR)
        queue.push({ netId: edge.otherNetId, resistanceOhm: nextR })
      }
    }
  }

  return best
}

/** Bench supply output pin IDs (`bench_psu`): + and - switch with the output, earth is always tied to 0 V. */
export const BENCH_SUPPLY_POSITIVE_PIN = 'positive'
export const BENCH_SUPPLY_NEGATIVE_PIN = 'negative'

/** Smallest resistance used in the load-current calculation, so a 0 Ω resistor stays finite. */
const MIN_LOAD_RESISTANCE_OHM = 1e-3
/** Leak to 0 V on undriven nodes so floating resistor chains do not make the matrix singular. */
const FLOATING_NODE_LEAK_S = 1e-9
/** Bisection steps when a supply goes into constant-current mode (30 V / 2^28 ≈ 0.1 µV). */
const CC_BISECTION_STEPS = 28

/**
 * True when a manifest describes a current-limited bench supply: numeric `v_set` and `i_limit`
 * properties plus `positive` / `negative` pins (ADR-029).
 */
export function isBenchSupplyManifest(manifest: PartManifest | undefined): boolean {
  if (!manifest) return false
  const props = manifest.properties ?? {}
  return (
    typeof props.v_set === 'number' &&
    typeof props.i_limit === 'number' &&
    manifest.pins.some((p) => p.id === BENCH_SUPPLY_POSITIVE_PIN) &&
    manifest.pins.some((p) => p.id === BENCH_SUPPLY_NEGATIVE_PIN)
  )
}

/**
 * Effective settings of a bench supply: live override, then the part's property overrides, then
 * the manifest defaults. Voltage and current are clamped to `[0, v_max]` / `[0, i_max]` when the
 * manifest declares them.
 */
export function resolveBenchSupplySettings(
  part: PartInstance,
  manifest: PartManifest | undefined,
  live?: Partial<BenchSupplySettings>,
): BenchSupplySettings {
  const vMax = getNumericProperty(part, manifest, 'v_max', Number.POSITIVE_INFINITY)
  const iMax = getNumericProperty(part, manifest, 'i_max', Number.POSITIVE_INFINITY)
  const rawV =
    typeof live?.vSet === 'number' && Number.isFinite(live.vSet)
      ? live.vSet
      : getNumericProperty(part, manifest, 'v_set', 0)
  const rawI =
    typeof live?.iLimit === 'number' && Number.isFinite(live.iLimit)
      ? live.iLimit
      : getNumericProperty(part, manifest, 'i_limit', 0)
  let outputOn: boolean
  if (typeof live?.outputOn === 'boolean') {
    outputOn = live.outputOn
  } else if (typeof part.properties.output_on === 'boolean') {
    outputOn = part.properties.output_on
  } else {
    outputOn = manifest?.properties?.output_on !== false
  }
  return {
    vSet: Math.min(vMax, Math.max(0, rawV)),
    iLimit: Math.min(iMax, Math.max(0, rawI)),
    outputOn,
  }
}

/** Per-supply drive used by one solver pass: output voltage applied at the + terminal. */
interface SupplyDrive {
  readonly voltage: number
  readonly outputOn: boolean
}

interface SolvePass {
  readonly result: Omit<NetSolverResult, 'supplies' | 'regulators'>
  /** Load current drawn from each supply at this pass's drive voltage (Infinity on a hard short). */
  readonly supplyCurrents: ReadonlyMap<string, number>
}

/** Solve `A x = b` in place with partial pivoting (small dense systems only). */
function solveLinearSystem(a: number[][], b: number[]): number[] {
  const n = b.length
  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(a[row]![col]!) > Math.abs(a[pivot]![col]!)) pivot = row
    }
    if (pivot !== col) {
      ;[a[col], a[pivot]] = [a[pivot]!, a[col]!]
      ;[b[col], b[pivot]] = [b[pivot]!, b[col]!]
    }
    const diag = a[col]![col]!
    if (Math.abs(diag) < 1e-30) continue
    for (let row = col + 1; row < n; row++) {
      const factor = a[row]![col]! / diag
      if (factor === 0) continue
      for (let k = col; k < n; k++) a[row]![k]! -= factor * a[col]![k]!
      b[row]! -= factor * b[col]!
    }
  }
  const x = new Array<number>(n).fill(0)
  for (let row = n - 1; row >= 0; row--) {
    let sum = b[row]!
    for (let k = row + 1; k < n; k++) sum -= a[row]![k]! * x[k]!
    const diag = a[row]![row]!
    x[row] = Math.abs(diag) < 1e-30 ? 0 : sum / diag
  }
  return x
}

/**
 * Current flowing out of `sourceNetId` into the resistor network (nodal analysis). Driven nets
 * (`high` / `low`) are fixed voltages; every other net reached through resistors is solved.
 */
function resistiveCurrentFromNet(
  sourceNetId: string,
  sourceVoltage: number,
  netById: ReadonlyMap<string, ResolvedNet>,
  resistorAdj: ReadonlyMap<string, readonly ResistorEdge[]>,
): number {
  const fixedVoltage = (netId: string): number | null => {
    if (netId === sourceNetId) return sourceVoltage
    const net = netById.get(netId)
    if (net && (net.level === 'high' || net.level === 'low') && net.voltage !== null) {
      return net.voltage
    }
    return null
  }

  // Collect the unknown nodes reachable from the source without crossing a driven net.
  const unknown: string[] = []
  const seen = new Set<string>([sourceNetId])
  const stack = [sourceNetId]
  while (stack.length > 0) {
    const netId = stack.pop()!
    for (const edge of resistorAdj.get(netId) ?? []) {
      if (seen.has(edge.otherNetId)) continue
      seen.add(edge.otherNetId)
      if (fixedVoltage(edge.otherNetId) === null) {
        unknown.push(edge.otherNetId)
        stack.push(edge.otherNetId)
      }
    }
  }
  unknown.sort(compareAscii)
  const index = new Map(unknown.map((id, i) => [id, i]))

  const n = unknown.length
  const g: number[][] = unknown.map(() => new Array<number>(n).fill(0))
  const rhs = new Array<number>(n).fill(0)
  for (let i = 0; i < n; i++) {
    g[i]![i] = FLOATING_NODE_LEAK_S
    for (const edge of resistorAdj.get(unknown[i]!) ?? []) {
      const conductance = 1 / Math.max(MIN_LOAD_RESISTANCE_OHM, edge.resistanceOhm)
      g[i]![i]! += conductance
      const j = index.get(edge.otherNetId)
      if (j !== undefined) {
        g[i]![j]! -= conductance
      } else {
        rhs[i]! += conductance * (fixedVoltage(edge.otherNetId) ?? 0)
      }
    }
  }
  const solved = n > 0 ? solveLinearSystem(g, rhs) : []

  let current = 0
  for (const edge of resistorAdj.get(sourceNetId) ?? []) {
    const j = index.get(edge.otherNetId)
    const otherV = j !== undefined ? solved[j]! : (fixedVoltage(edge.otherNetId) ?? sourceVoltage)
    current += (sourceVoltage - otherV) / Math.max(MIN_LOAD_RESISTANCE_OHM, edge.resistanceOhm)
  }
  return current
}

/**
 * Deterministic circuit net solver.
 * Resolves wires and internal breadboard strips/rails into electrical nets, computes per-net
 * digital logic levels & voltages, detects shorts and driver fights, and evaluates Ohm's-law
 * LED current & lit state through series resistors.
 *
 * Bench power supplies (ADR-029) are solved on top: each one first holds its set voltage (CV);
 * if the load would draw more than its current limit, the output voltage is lowered by bisection
 * until the load current equals the limit (CC). A short gives the limit at 0 V instead of an error.
 */
function isTouchSensorPart(part: PartInstance, manifest: PartManifest | undefined): boolean {
  if (part.partId === 'touch_ttp223') return true
  if (!manifest || manifest.category !== 'input') return false
  return (
    manifest.pins.some((p) => p.id === 'VCC') &&
    manifest.pins.some((p) => p.id === 'GND') &&
    manifest.pins.some((p) => p.id === 'IO')
  )
}

function buildTouchSensorDrivers(
  input: NetSolverInput,
  touchParts: readonly PartInstance[],
  solved: Omit<NetSolverResult, 'regulators'>,
): PinDriveInput[] {
  const drivers: PinDriveInput[] = []
  for (const part of touchParts) {
    const manifest = input.catalog.get(part.partId)
    const vccNet = solved.getPinNet(part.id, 'VCC')
    const gndNet = solved.getPinNet(part.id, 'GND')
    const vccV = vccNet && vccNet.level !== 'floating' ? vccNet.voltage : null
    const gndOk = gndNet !== undefined && (gndNet.level === 'low' || gndNet.digitalValue === false)
    const vccRange = manifest?.properties?.vcc_range
    const minV = Array.isArray(vccRange) && typeof vccRange[0] === 'number' ? vccRange[0] : 2.0
    const maxV = Array.isArray(vccRange) && typeof vccRange[1] === 'number' ? vccRange[1] : 5.5
    if (vccV === null || !gndOk || vccV < minV || vccV > maxV + 0.5) continue

    const activeProp = part.properties.active ?? manifest?.properties?.active
    const activeLow = activeProp === 'low'
    const touched = input.touchedParts?.has(part.id) ?? false
    const high = activeLow ? !touched : touched
    drivers.push({
      partInstanceId: part.id,
      pinId: 'IO',
      mode: high ? 'output_high' : 'output_low',
      voltage: high ? vccV : 0,
    })
  }
  return drivers
}

export function solveCircuit(rawInput: NetSolverInput): NetSolverResult {
  // Mounted boards (9.10, ADR-091): each header pin of a shield joins the host pin, so the net
  // solver sees one net and needs no wires; their Problems join the other diagnostics.
  const mounted = rawInput.parts.some((p) => p.mount !== undefined)
  const input = mounted
    ? {
        ...rawInput,
        contacts: [
          ...(rawInput.contacts ?? []),
          ...computeMountContacts(rawInput.parts, rawInput.catalog),
        ],
      }
    : rawInput
  const solved = solveWithRegulators(input)
  if (!mounted) return solved
  const problems = checkMounts(rawInput.parts, rawInput.catalog)
  if (problems.length === 0) return solved
  return {
    ...solved,
    diagnostics: [
      ...solved.diagnostics,
      ...problems.map((p): CircuitDiagnostic => ({
        code: p.code,
        severity: p.severity,
        partInstanceId: p.partIds[0],
        pins: p.pins,
        message: p.message,
      })),
    ],
  }
}

function solveWithRegulators(input: NetSolverInput): NetSolverResult {
  const regulatorParts = input.parts
    .filter((p) => isRegulatorManifest(input.catalog.get(p.partId)))
    .sort((a, b) => compareAscii(a.id, b.id))
  const touchParts = input.parts
    .filter((p) => isTouchSensorPart(p, input.catalog.get(p.partId)))
    .sort((a, b) => compareAscii(a.id, b.id))

  let regulatorDrive = new Map<string, number | null>()
  let result: Omit<NetSolverResult, 'regulators'>
  let evaluations: RegulatorEvaluation[] = []

  if (regulatorParts.length === 0) {
    result = solveWithSupplies(input, regulatorDrive)
  } else {
    // Regulators start off; each round turns on the ones whose input is now powered (a chain such as
    // bench supply -> buck -> 7805 settles in one round per stage). Inputs draw no modelled current.
    regulatorDrive = new Map<string, number | null>()
    for (const part of regulatorParts) {
      regulatorDrive.set(part.id, null)
      const manifest = input.catalog.get(part.partId)!
      const primary = manifest.pins.find((p) => isPowerSourcePin(manifest, p))
      for (const pin of manifest.pins) {
        if (pin !== primary && isPowerSourcePin(manifest, pin) && typeof pin.voltage === 'number') {
          regulatorDrive.set(`${part.id}:${pin.id}`, null)
        }
      }
    }
    result = solveWithSupplies(input, regulatorDrive)
    for (let round = 0; round <= regulatorParts.length + 1; round++) {
      let changed = false
      evaluations = regulatorParts.map((part) => {
        const manifest = input.catalog.get(part.partId)!
        const outPin = manifest.pins.find((p) => isPowerSourcePin(manifest, p))!
        // A base board has the DC jack and the screw terminal, tied together inside: either one feeds it.
        const inNet = manifest.pins
          .filter((p) => p.type === 'power' && p.direction === 'input')
          .map((p) => result.getPinNet(part.id, p.id))
          .find((n) => n !== undefined)
        const inputVoltage = inNet && inNet.level !== 'floating' ? inNet.voltage : null
        // An adjustable converter gives what its screw is set to (`vout`), not the pin's nominal value.
        const setVoltage = getNumericProperty(
          part,
          manifest,
          'vout',
          typeof outPin.voltage === 'number'
            ? outPin.voltage
            : (input.defaultSupplyVoltage ?? DEFAULT_SUPPLY_VOLTAGE),
        )
        const dropoutV = getNumericProperty(
          part,
          manifest,
          'dropout_v',
          DEFAULT_REGULATOR_DROPOUT_V,
        )
        const out = evaluateRegulatorOutput(inputVoltage, setVoltage, dropoutV)
        // More outputs on the same input (a base board's 5 V and 3.3 V rails): one drive per pin.
        for (const extra of manifest.pins) {
          if (extra === outPin || !isPowerSourcePin(manifest, extra)) continue
          if (typeof extra.voltage !== 'number') continue
          const extraOut = evaluateRegulatorOutput(
            inputVoltage,
            extra.voltage,
            dropoutV,
          ).outputVoltage
          const key = `${part.id}:${extra.id}`
          const before = regulatorDrive.get(key) ?? null
          if (
            (before === null) !== (extraOut === null) ||
            (before !== null && Math.abs(before - extraOut!) > 1e-6)
          ) {
            regulatorDrive.set(key, extraOut)
            changed = true
          }
        }
        const prev = regulatorDrive.get(part.id) ?? null
        const next = out.outputVoltage
        if (
          (prev === null) !== (next === null) ||
          (prev !== null && Math.abs(prev - next!) > 1e-6)
        ) {
          regulatorDrive.set(part.id, next)
          changed = true
        }
        return { partInstanceId: part.id, mode: out.mode, inputVoltage, outputVoltage: next }
      })
      if (!changed) break
      result = solveWithSupplies(input, regulatorDrive)
    }
  }

  if (touchParts.length > 0) {
    const touchDrivers = buildTouchSensorDrivers(input, touchParts, result)
    if (touchDrivers.length > 0) {
      const mergedDrivers = [...(input.pinDrivers ?? []), ...touchDrivers]
      result = solveWithSupplies({ ...input, pinDrivers: mergedDrivers }, regulatorDrive)
    }
  }

  const withRegulators = { ...result, regulators: evaluations }
  const icProblems = checkLogicIcs(input, withRegulators)
  return icProblems.length === 0
    ? withRegulators
    : { ...withRegulators, diagnostics: [...withRegulators.diagnostics, ...icProblems] }
}

function solveWithSupplies(
  input: NetSolverInput,
  regulatorDrive: ReadonlyMap<string, number | null>,
): Omit<NetSolverResult, 'regulators'> {
  const supplyParts = input.parts
    .filter((p) => isBenchSupplyManifest(input.catalog.get(p.partId)))
    .sort((a, b) => compareAscii(a.id, b.id))

  if (supplyParts.length === 0) {
    return { ...solvePass(input, new Map(), regulatorDrive).result, supplies: [] }
  }

  const settingsById = new Map<string, BenchSupplySettings>()
  const drive = new Map<string, SupplyDrive>()
  for (const part of supplyParts) {
    const settings = resolveBenchSupplySettings(
      part,
      input.catalog.get(part.partId),
      input.benchSupplies?.[part.id],
    )
    settingsById.set(part.id, settings)
    drive.set(part.id, { voltage: settings.vSet, outputOn: settings.outputOn })
  }

  const evaluations = new Map<string, BenchSupplyEvaluation>()
  let pass = solvePass(input, drive, regulatorDrive)

  // Gauss-Seidel over supplies in ID order: each one is settled with the others held fixed.
  for (const part of supplyParts) {
    const settings = settingsById.get(part.id)!
    if (!settings.outputOn) {
      evaluations.set(part.id, {
        partInstanceId: part.id,
        settings,
        mode: 'off',
        voltage: 0,
        current: 0,
      })
      continue
    }

    const currentAtSet = pass.supplyCurrents.get(part.id) ?? 0
    if (currentAtSet <= settings.iLimit) {
      evaluations.set(part.id, {
        partInstanceId: part.id,
        settings,
        mode: 'cv',
        voltage: settings.vSet,
        current: Math.max(0, currentAtSet),
      })
      continue
    }

    // Constant current: find the highest output voltage whose load current stays at the limit.
    let lo = 0
    let hi = settings.vSet
    for (let step = 0; step < CC_BISECTION_STEPS; step++) {
      const mid = (lo + hi) / 2
      drive.set(part.id, { voltage: mid, outputOn: true })
      const trial = solvePass(input, drive, regulatorDrive)
      if ((trial.supplyCurrents.get(part.id) ?? 0) > settings.iLimit) hi = mid
      else lo = mid
    }
    // Settle on the upper bracket so loads with a hard knee (an LED with no resistor) still see
    // their forward voltage and report as they would on any other supply.
    const settled = hi < 1e-6 ? 0 : hi
    drive.set(part.id, { voltage: settled, outputOn: true })
    pass = solvePass(input, drive, regulatorDrive)
    evaluations.set(part.id, {
      partInstanceId: part.id,
      settings,
      mode: 'cc',
      voltage: settled,
      current: settings.iLimit,
    })
  }

  return {
    ...pass.result,
    supplies: supplyParts.map((p) => evaluations.get(p.id)!),
  }
}

function solvePass(
  input: NetSolverInput,
  supplyDrive: ReadonlyMap<string, SupplyDrive>,
  regulatorDrive: ReadonlyMap<string, number | null> = new Map(),
): SolvePass {
  const defaultSupplyVoltage = input.defaultSupplyVoltage ?? DEFAULT_SUPPLY_VOLTAGE
  const pullupResistanceOhm = input.pullupResistanceOhm ?? DEFAULT_PULLUP_RESISTANCE_OHM

  const partById = new Map<string, PartInstance>()
  for (const part of input.parts) {
    partById.set(part.id, part)
  }

  const uf = new UnionFind()
  const pinRefByKey = new Map<string, PinRef>()
  const diagnostics: CircuitDiagnostic[] = []
  const reportedInvalidPins = new Set<string>()

  const registerPin = (ref: PinRef): string => {
    const key = makePinKey(ref.partInstanceId, ref.pinId)
    if (!pinRefByKey.has(key)) {
      pinRefByKey.set(key, { partInstanceId: ref.partInstanceId, pinId: ref.pinId })
    }
    uf.add(key)

    const part = partById.get(ref.partInstanceId)
    if (!part) {
      if (!reportedInvalidPins.has(key)) {
        reportedInvalidPins.add(key)
        diagnostics.push({
          code: 'invalid_pin',
          severity: 'error',
          partInstanceId: ref.partInstanceId,
          pins: [ref],
          message: `Unknown part instance "${ref.partInstanceId}" referenced at pin "${ref.pinId}"`,
        })
      }
      return key
    }

    const manifest = input.catalog.get(part.partId)
    if (manifest && !isValidPartPin(manifest, ref.pinId)) {
      if (!reportedInvalidPins.has(key)) {
        reportedInvalidPins.add(key)
        diagnostics.push({
          code: 'invalid_pin',
          severity: 'error',
          partInstanceId: ref.partInstanceId,
          pins: [ref],
          message: `Invalid pin "${ref.pinId}" on part "${part.name}" (${part.partId})`,
        })
      }
    }
    return key
  }

  // 1. Register and union all wires and implicit physical contacts (e.g. breadboard pins)
  for (const wire of input.wires) {
    const fromKey = registerPin(wire.from)
    const toKey = registerPin(wire.to)
    uf.union(fromKey, toKey)
  }
  for (const contact of input.contacts ?? []) {
    const fromKey = registerPin(contact.from)
    const toKey = registerPin(contact.to)
    uf.union(fromKey, toKey)
  }

  // 2. Register all explicitly driven runtime pins so standalone driven pins still form nets
  const dynamicDriversByPinKey = new Map<string, PinDriveInput>()
  for (const driver of input.pinDrivers ?? []) {
    const key = registerPin({ partInstanceId: driver.partInstanceId, pinId: driver.pinId })
    dynamicDriversByPinKey.set(key, driver)
  }

  // 3. Apply internal part connectivity:
  //    - Breadboard terminal strips & power rails
  //    - Explicit connectivity.groups
  //    - properties.internal_pairs (e.g. tactile pushbuttons)
  for (const part of input.parts) {
    const manifest = input.catalog.get(part.partId)
    if (!manifest) continue

    if (manifest.connectivity?.kind === 'breadboard') {
      const stripBuckets = new Map<string, string[]>()
      for (const [key, ref] of pinRefByKey) {
        if (ref.partInstanceId !== part.id) continue
        const internalNet = resolveBreadboardHoleNet(manifest.connectivity, ref.pinId)
        if (!internalNet) continue
        let bucket = stripBuckets.get(internalNet)
        if (!bucket) {
          bucket = []
          stripBuckets.set(internalNet, bucket)
        }
        bucket.push(key)
      }
      for (const keys of stripBuckets.values()) {
        keys.sort(compareAscii)
        for (let i = 1; i < keys.length; i++) {
          uf.union(keys[0]!, keys[i]!)
        }
      }
    } else if (manifest.connectivity?.kind === 'groups') {
      for (const group of manifest.connectivity.groups) {
        const present = group
          .map((pinId) => makePinKey(part.id, pinId))
          .filter((k) => pinRefByKey.has(k))
          .sort(compareAscii)
        for (let i = 1; i < present.length; i++) {
          uf.union(present[0]!, present[i]!)
        }
      }
    }

    const internalPairs = manifest.properties?.internal_pairs
    if (Array.isArray(internalPairs)) {
      const allPresent: string[] = []
      for (const pair of internalPairs) {
        if (Array.isArray(pair) && pair.length >= 2) {
          const present = pair
            .filter((p): p is string => typeof p === 'string')
            .map((pinId) => makePinKey(part.id, pinId))
            .filter((k) => pinRefByKey.has(k))
            .sort(compareAscii)
          for (let i = 1; i < present.length; i++) {
            uf.union(present[0]!, present[i]!)
          }
          allPresent.push(...present)
        }
      }
      // Tactile push button pressed: close switch across all internal pairs
      if (input.pressedButtons?.has(part.id) && allPresent.length >= 2) {
        allPresent.sort(compareAscii)
        for (let i = 1; i < allPresent.length; i++) {
          uf.union(allPresent[0]!, allPresent[i]!)
        }
      }
    }

    // SPDT toggle / slide switches (`switch_toggle`, `switch_slide`, or any part with `positions`):
    // Position 0 connects COM <-> A, position 1 connects COM <-> B.
    const positions = manifest.properties?.positions
    if (positions && typeof positions === 'object' && !Array.isArray(positions)) {
      const pos: 0 | 1 = input.switchPositions?.[part.id] === 1 ? 1 : 0
      const pairs = Object.values(positions).filter(
        (v): v is string[] =>
          Array.isArray(v) && v.length >= 2 && v.every((x) => typeof x === 'string'),
      )
      const targetPin = pos === 0 ? 'A' : 'B'
      const activePair =
        pairs.find((pair) => pair.includes('COM') && pair.includes(targetPin)) ?? pairs[pos]
      if (activePair) {
        const present = activePair
          .map((pinId) => makePinKey(part.id, pinId))
          .filter((k) => pinRefByKey.has(k))
          .sort(compareAscii)
        for (let i = 1; i < present.length; i++) {
          uf.union(present[0]!, present[i]!)
        }
      }
    }

    // Multi-way DIP switches (`dip_switch_4`): each closed switch unions its pin pair.
    const switchPairs = manifest.properties?.switch_pairs
    if (Array.isArray(switchPairs)) {
      const states = input.dipStates?.[part.id]
      if (states && states.length > 0) {
        for (let i = 0; i < switchPairs.length; i++) {
          if (!states[i]) continue
          const pair = switchPairs[i]
          if (!Array.isArray(pair) || pair.length < 2) continue
          const present = pair
            .filter((p): p is string => typeof p === 'string')
            .map((pinId) => makePinKey(part.id, pinId))
            .filter((k) => pinRefByKey.has(k))
            .sort(compareAscii)
          for (let j = 1; j < present.length; j++) {
            uf.union(present[0]!, present[j]!)
          }
        }
      }
    }

    // Matrix keypads (`keypad_4x4`): each pressed key unions its row pin and column pin.
    const pressedKeys = input.pressedKeypadKeys?.[part.id]
    if (pressedKeys && pressedKeys.length > 0) {
      const layout = manifest.properties?.layout
      const rows = manifest.properties?.rows
      const cols = manifest.properties?.cols
      if (Array.isArray(layout) && Array.isArray(rows) && Array.isArray(cols)) {
        const pressedSet = new Set(pressedKeys)
        for (let r = 0; r < layout.length; r++) {
          const rowArr = layout[r]
          const rowPin = rows[r]
          if (!Array.isArray(rowArr) || typeof rowPin !== 'string') continue
          for (let c = 0; c < rowArr.length; c++) {
            const label = rowArr[c]
            const colPin = cols[c]
            if (typeof label !== 'string' || typeof colPin !== 'string') continue
            if (!pressedSet.has(label)) continue
            const rk = makePinKey(part.id, rowPin)
            const ck = makePinKey(part.id, colPin)
            if (pinRefByKey.has(rk) && pinRefByKey.has(ck)) {
              uf.union(rk, ck)
            }
          }
        }
      }
    }
  }

  // 4. Group pins into deterministic equivalence classes
  const groupsByRoot = new Map<string, string[]>()
  for (const key of uf.keys()) {
    const root = uf.find(key)
    let members = groupsByRoot.get(root)
    if (!members) {
      members = []
      groupsByRoot.set(root, members)
    }
    members.push(key)
  }

  const sortedGroups = [...groupsByRoot.values()]
    .map((keys) => keys.sort(compareAscii))
    .sort((a, b) => compareAscii(a[0]!, b[0]!))

  // 5. Resolve drivers, levels, voltages, and conflict diagnostics per net
  const nets: ResolvedNet[] = []
  const pinToNetId = new Map<string, string>()
  const netById = new Map<string, ResolvedNet>()

  sortedGroups.forEach((memberKeys, idx) => {
    const netId = `net-${idx}`
    const pins: PinRef[] = memberKeys.map((k) => pinRefByKey.get(k)!)
    for (const k of memberKeys) {
      pinToNetId.set(k, netId)
    }

    const drivers: NetDriver[] = []
    for (const k of memberKeys) {
      const ref = pinRefByKey.get(k)!
      const part = partById.get(ref.partInstanceId)
      const manifest = part ? input.catalog.get(part.partId) : undefined
      const manifestPin = findManifestPin(manifest, ref.pinId)
      const benchDrive = supplyDrive.get(ref.partInstanceId)
      // A board that sits in a base board takes its power from the base (9.13): its own 5V/3V3 pins
      // are not sources there, so the rails are off while the base has no input power.
      const hostPowered = part?.mount !== undefined && manifest?.mount?.hostPowered === true

      // Bench supply output terminals follow the output switch and the solved output voltage.
      if (
        benchDrive &&
        (ref.pinId === BENCH_SUPPLY_POSITIVE_PIN || ref.pinId === BENCH_SUPPLY_NEGATIVE_PIN)
      ) {
        if (benchDrive.outputOn) {
          drivers.push(
            ref.pinId === BENCH_SUPPLY_POSITIVE_PIN
              ? {
                  partInstanceId: ref.partInstanceId,
                  pinId: ref.pinId,
                  kind: 'vcc',
                  voltage: benchDrive.voltage,
                  currentLimited: true,
                }
              : { partInstanceId: ref.partInstanceId, pinId: ref.pinId, kind: 'gnd', voltage: 0 },
          )
        }
      } else if (manifestPin?.type === 'gnd') {
        // Static power/ground pins from part.json
        drivers.push({
          partInstanceId: ref.partInstanceId,
          pinId: ref.pinId,
          kind: 'gnd',
          voltage: 0,
        })
      } else if (
        manifestPin !== undefined &&
        !hostPowered &&
        isPowerSourcePin(manifest, manifestPin)
      ) {
        // Regulator outputs follow their input (ADR-032); null = input unpowered, no drive.
        const regulated = regulatorDrive.has(`${ref.partInstanceId}:${ref.pinId}`)
          ? regulatorDrive.get(`${ref.partInstanceId}:${ref.pinId}`)
          : regulatorDrive.get(ref.partInstanceId)
        const voltage =
          regulated !== undefined
            ? regulated
            : typeof manifestPin.voltage === 'number'
              ? manifestPin.voltage
              : defaultSupplyVoltage
        if (voltage !== null) {
          drivers.push({
            partInstanceId: ref.partInstanceId,
            pinId: ref.pinId,
            kind: 'vcc',
            voltage,
          })
        }
      }

      // Dynamic pin driver from emulator / component behavior
      const dyn = dynamicDriversByPinKey.get(k)
      if (dyn) {
        const nominalV =
          dyn.voltage ??
          (typeof manifestPin?.voltage === 'number' ? manifestPin.voltage : defaultSupplyVoltage)
        const pwmDuty =
          typeof dyn.pwmDuty === 'number' && Number.isFinite(dyn.pwmDuty)
            ? Math.min(1, Math.max(0, dyn.pwmDuty))
            : undefined
        const limit =
          typeof dyn.currentLimitA === 'number' ? { currentLimitA: dyn.currentLimitA } : {}
        if (pwmDuty !== undefined && pwmDuty > 0) {
          drivers.push({
            partInstanceId: ref.partInstanceId,
            pinId: ref.pinId,
            kind: 'output_high',
            voltage: nominalV,
            pwmDuty,
            ...limit,
          })
        } else if (dyn.mode === 'output_high') {
          drivers.push({
            partInstanceId: ref.partInstanceId,
            pinId: ref.pinId,
            kind: 'output_high',
            voltage: nominalV,
            ...limit,
          })
        } else if (dyn.mode === 'output_low') {
          drivers.push({
            partInstanceId: ref.partInstanceId,
            pinId: ref.pinId,
            kind: 'output_low',
            voltage: 0,
            ...limit,
          })
        } else if (dyn.mode === 'input_pullup') {
          drivers.push({
            partInstanceId: ref.partInstanceId,
            pinId: ref.pinId,
            kind: 'input_pullup',
            voltage: nominalV,
          })
        }
      }
    }

    // USB power on a VIN pin gives way to any other source on the net (its diode blocks).
    if (!drivers.some((d) => d.kind === 'vcc' || d.kind === 'output_high')) {
      for (const ref of pins) {
        const part = partById.get(ref.partInstanceId)
        const manifest = part ? input.catalog.get(part.partId) : undefined
        if (!part || !isUsbOutPin(manifest, ref.pinId)) continue
        if (part.mount !== undefined && manifest?.mount?.hostPowered === true) continue
        drivers.push({
          partInstanceId: ref.partInstanceId,
          pinId: ref.pinId,
          kind: 'vcc',
          voltage: findManifestPin(manifest, ref.pinId)?.voltage ?? defaultSupplyVoltage,
        })
      }
    }

    const vccDrivers = drivers.filter((d) => d.kind === 'vcc')
    const gndDrivers = drivers.filter((d) => d.kind === 'gnd')
    const outputHighDrivers = drivers.filter((d) => d.kind === 'output_high')
    const outputLowDrivers = drivers.filter((d) => d.kind === 'output_low')
    const pullupDrivers = drivers.filter((d) => d.kind === 'input_pullup')

    const strongLow = [...gndDrivers, ...outputLowDrivers]
    // A current-limited supply pulled to 0 V is in constant current, not a short: it drops out of
    // the net's level and only counts for driver fights with MCU outputs.
    const limitedShorted = strongLow.length > 0
    const levelVccDrivers = limitedShorted
      ? vccDrivers.filter((d) => !d.currentLimited)
      : vccDrivers
    const strongHigh = [...levelVccDrivers, ...outputHighDrivers]

    let level: NetLevel
    let digitalValue: boolean | null
    let voltage: number | null

    if (levelVccDrivers.length > 0 && gndDrivers.length > 0) {
      diagnostics.push({
        code: 'short_vcc_gnd',
        severity: 'error',
        netId,
        pins: [...levelVccDrivers, ...gndDrivers].map((d) => ({
          partInstanceId: d.partInstanceId,
          pinId: d.pinId,
        })),
        message: `Direct VCC-to-GND short on ${netId}`,
      })
    }

    const fightHigh = [...vccDrivers, ...outputHighDrivers]
    const hasOutputFight =
      (outputHighDrivers.length > 0 && strongLow.length > 0) ||
      (outputLowDrivers.length > 0 && fightHigh.length > 0)

    if (hasOutputFight) {
      diagnostics.push({
        code: 'driver_conflict',
        severity: 'error',
        netId,
        pins: [...fightHigh, ...strongLow].map((d) => ({
          partInstanceId: d.partInstanceId,
          pinId: d.pinId,
        })),
        message: `Conflicting HIGH and LOW drivers fighting on ${netId}`,
      })
    }

    if (vccDrivers.length > 1) {
      const voltages = vccDrivers.map((d) => d.voltage)
      const minV = Math.min(...voltages)
      const maxV = Math.max(...voltages)
      if (maxV - minV > 0.05) {
        diagnostics.push({
          code: 'voltage_conflict',
          severity: 'error',
          netId,
          pins: vccDrivers.map((d) => ({
            partInstanceId: d.partInstanceId,
            pinId: d.pinId,
          })),
          message: `Conflicting power rails (${minV} V and ${maxV} V) tied together on ${netId}`,
        })
      }
    }

    if (strongHigh.length > 0 && strongLow.length > 0) {
      level = 'conflict'
      digitalValue = null
      voltage = null
    } else if (strongHigh.length > 0) {
      level = 'high'
      digitalValue = true
      voltage = Math.max(...strongHigh.map((d) => d.voltage))
    } else if (strongLow.length > 0) {
      level = 'low'
      digitalValue = false
      voltage = 0
    } else if (pullupDrivers.length > 0) {
      level = 'pullup_high'
      digitalValue = true
      voltage = Math.max(...pullupDrivers.map((d) => d.voltage))
    } else {
      level = 'floating'
      digitalValue = null
      voltage = null
    }

    if (voltage !== null && voltage > 0) {
      for (const ref of pins) {
        const part = partById.get(ref.partInstanceId)
        const manifest = part ? input.catalog.get(part.partId) : undefined
        const manifestPin = findManifestPin(manifest, ref.pinId)
        if (!part || !manifestPin) continue
        if (manifestPin.type === 'power' || manifestPin.type === 'gnd') continue
        const maxV = manifestPin.input_max_v ?? manifestPin.voltage
        if (typeof maxV === 'number' && voltage > maxV + 0.35) {
          diagnostics.push({
            code: 'overvoltage_pin',
            severity: 'error',
            netId,
            partInstanceId: part.id,
            pins: [ref],
            message: `${+voltage.toFixed(2)} V wired into a ${manifestPin.voltage} V pin (${part.name} ${ref.pinId})`,
          })
        }
      }
    }

    const resolved: ResolvedNet = {
      id: netId,
      pins,
      drivers,
      level,
      digitalValue,
      voltage,
    }
    nets.push(resolved)
    netById.set(netId, resolved)
  })

  // 5b. Evaluate potentiometer voltage dividers -> analogNetVoltages
  const analogNetVoltages = new Map<string, number>()
  for (const part of input.parts) {
    const manifest = input.catalog.get(part.partId)
    const isPot =
      part.partId === 'pot_rotary_10k' ||
      part.partId === 'pot_trimmer_10k' ||
      Boolean(
        manifest?.pins.some((p) => p.id === 'wiper') &&
        manifest.pins.some((p) => p.id === '1') &&
        manifest.pins.some((p) => p.id === '3'),
      )
    if (!isPot) continue

    const net1Id = pinToNetId.get(makePinKey(part.id, '1'))
    const net3Id = pinToNetId.get(makePinKey(part.id, '3'))
    const wiperNetId = pinToNetId.get(makePinKey(part.id, 'wiper'))
    if (!net1Id || !net3Id || !wiperNetId) continue

    const v1 = netById.get(net1Id)?.voltage ?? null
    const v3 = netById.get(net3Id)?.voltage ?? null
    if (v1 === null || v3 === null) continue

    const rawAngle = getNumericProperty(part, manifest, 'angle_deg', 135)
    const defaultRatio = Math.min(1, Math.max(0, rawAngle / 270))
    const rawRatio = input.potRatios?.[part.id]
    const ratio =
      typeof rawRatio === 'number' && Number.isFinite(rawRatio)
        ? Math.min(1, Math.max(0, rawRatio))
        : defaultRatio
    analogNetVoltages.set(wiperNetId, v1 + (v3 - v1) * ratio)
  }

  // 6. Build passive resistor graph between resolved nets for LED Ohm's-law analysis
  const resistorAdj = new Map<string, ResistorEdge[]>()
  const addResistorEdge = (fromNetId: string, edge: ResistorEdge): void => {
    let list = resistorAdj.get(fromNetId)
    if (!list) {
      list = []
      resistorAdj.set(fromNetId, list)
    }
    list.push(edge)
  }

  for (const part of input.parts) {
    if (part.partId !== 'resistor') continue
    const manifest = input.catalog.get(part.partId)
    const net1 = pinToNetId.get(makePinKey(part.id, '1'))
    const net2 = pinToNetId.get(makePinKey(part.id, '2'))
    if (!net1 || !net2 || net1 === net2) continue
    const resistanceOhm = Math.max(0, getNumericProperty(part, manifest, 'resistance', 1000))
    addResistorEdge(net1, { resistorId: part.id, otherNetId: net2, resistanceOhm })
    addResistorEdge(net2, { resistorId: part.id, otherNetId: net1, resistanceOhm })
  }

  // 7. Evaluate simple 2-pin LEDs (`led_5mm`, `led_3mm`, or any part with anode/cathode + forward_voltage)
  const leds: LedEvaluation[] = []
  const sortedParts = [...input.parts].sort((a, b) => compareAscii(a.id, b.id))

  for (const part of sortedParts) {
    const manifest = input.catalog.get(part.partId)
    const hasAnode = manifest
      ? manifest.pins.some((p) => p.id === 'anode') && manifest.pins.some((p) => p.id === 'cathode')
      : part.partId === 'led_5mm' || part.partId === 'led_3mm'
    const isLed =
      part.partId === 'led_5mm' ||
      part.partId === 'led_3mm' ||
      (hasAnode &&
        typeof (part.properties.forward_voltage ?? manifest?.properties?.forward_voltage) ===
          'number')
    if (!isLed) continue

    const anodeNetId = pinToNetId.get(makePinKey(part.id, 'anode')) ?? null
    const cathodeNetId = pinToNetId.get(makePinKey(part.id, 'cathode')) ?? null
    const forwardVoltage = getNumericProperty(part, manifest, 'forward_voltage', 2.0)
    const maxCurrentMa = getNumericProperty(part, manifest, 'max_current_ma', 20)

    const anodePath = anodeNetId
      ? findDrivenPath(anodeNetId, netById, resistorAdj, pullupResistanceOhm, cathodeNetId)
      : null
    const cathodePath = cathodeNetId
      ? findDrivenPath(cathodeNetId, netById, resistorAdj, pullupResistanceOhm, anodeNetId)
      : null

    if (!anodePath || !cathodePath) {
      leds.push({
        partInstanceId: part.id,
        anodeNetId,
        cathodeNetId,
        anodeSourceNetId: anodePath?.netId ?? null,
        supplyVoltage: anodePath?.voltage ?? null,
        cathodeVoltage: cathodePath?.voltage ?? null,
        forwardVoltage,
        seriesResistanceOhm:
          (anodePath?.totalResistanceOhm ?? 0) + (cathodePath?.totalResistanceOhm ?? 0),
        currentA: 0,
        currentMa: 0,
        lit: false,
        brightness: 0,
        overCurrent: false,
      })
      continue
    }

    const totalResistanceOhm = anodePath.totalResistanceOhm + cathodePath.totalResistanceOhm
    const voltageAcross = anodePath.voltage - cathodePath.voltage

    if (voltageAcross <= forwardVoltage) {
      leds.push({
        partInstanceId: part.id,
        anodeNetId,
        cathodeNetId,
        anodeSourceNetId: anodePath?.netId ?? null,
        supplyVoltage: anodePath.voltage,
        cathodeVoltage: cathodePath.voltage,
        forwardVoltage,
        seriesResistanceOhm: totalResistanceOhm,
        currentA: 0,
        currentMa: 0,
        lit: false,
        brightness: 0,
        overCurrent: false,
      })
      continue
    }

    if (totalResistanceOhm === 0) {
      diagnostics.push({
        code: 'led_no_resistor',
        severity: 'error',
        partInstanceId: part.id,
        pins: [
          { partInstanceId: part.id, pinId: 'anode' },
          { partInstanceId: part.id, pinId: 'cathode' },
        ],
        message: `LED "${part.name}" has no current-limiting resistor (${voltageAcross.toFixed(2)} V across Vf=${forwardVoltage} V)`,
      })
      leds.push({
        partInstanceId: part.id,
        anodeNetId,
        cathodeNetId,
        anodeSourceNetId: anodePath?.netId ?? null,
        supplyVoltage: anodePath.voltage,
        cathodeVoltage: cathodePath.voltage,
        forwardVoltage,
        seriesResistanceOhm: 0,
        currentA: Number.POSITIVE_INFINITY,
        currentMa: Number.POSITIVE_INFINITY,
        lit: true,
        brightness: 1,
        overCurrent: true,
      })
      continue
    }

    const effectiveDuty = Math.min(anodePath.pwmDuty, cathodePath.pwmDuty)
    let currentA = ((voltageAcross - forwardVoltage) / totalResistanceOhm) * effectiveDuty
    // A logic IC output (HC, 25 mA) cannot push more than its limit into the LED.
    for (const netId of [anodePath.netId, cathodePath.netId]) {
      for (const d of netById.get(netId)?.drivers ?? []) {
        if (d.currentLimitA !== undefined && currentA > d.currentLimitA) currentA = d.currentLimitA
      }
    }
    const currentMa = currentA * 1000
    const lit = currentMa >= LED_MIN_LIT_CURRENT_MA
    const brightness = maxCurrentMa > 0 ? Math.min(1, currentMa / maxCurrentMa) : lit ? 1 : 0
    const overCurrent = maxCurrentMa > 0 && currentMa > maxCurrentMa

    if (overCurrent) {
      diagnostics.push({
        code: 'led_overcurrent',
        severity: 'warning',
        partInstanceId: part.id,
        pins: [
          { partInstanceId: part.id, pinId: 'anode' },
          { partInstanceId: part.id, pinId: 'cathode' },
        ],
        message: `LED "${part.name}" current ${currentMa.toFixed(1)} mA exceeds max ${maxCurrentMa} mA`,
      })
    }

    leds.push({
      partInstanceId: part.id,
      anodeNetId,
      anodeSourceNetId: anodePath.netId,
      cathodeNetId,
      supplyVoltage: anodePath.voltage,
      cathodeVoltage: cathodePath.voltage,
      forwardVoltage,
      seriesResistanceOhm: totalResistanceOhm,
      currentA,
      currentMa,
      lit,
      brightness,
      overCurrent,
    })
  }

  // 8. Load current drawn from each bench supply at this pass's output voltage.
  const supplyCurrents = new Map<string, number>()
  for (const [partInstanceId, sd] of supplyDrive) {
    const posNetId = pinToNetId.get(makePinKey(partInstanceId, BENCH_SUPPLY_POSITIVE_PIN))
    if (!sd.outputOn || !posNetId) {
      supplyCurrents.set(partInstanceId, 0)
      continue
    }
    const posNet = netById.get(posNetId)
    // + pulled straight to 0 V (wire to GND / - / an output LOW): a hard short.
    if (posNet?.drivers.some((d) => d.kind === 'gnd' || d.kind === 'output_low')) {
      supplyCurrents.set(partInstanceId, sd.voltage > 0 ? Number.POSITIVE_INFINITY : 0)
      continue
    }
    let current = resistiveCurrentFromNet(posNetId, sd.voltage, netById, resistorAdj)
    for (const led of leds) {
      if (led.anodeSourceNetId === posNetId && led.currentA > 0) current += led.currentA
    }
    supplyCurrents.set(partInstanceId, current)
  }

  return {
    result: {
      nets,
      leds,
      diagnostics,
      pinToNetId,
      netById,
      analogNetVoltages,
      getPinNet(partInstanceId: string, pinId: string) {
        const id = pinToNetId.get(makePinKey(partInstanceId, pinId))
        return id ? netById.get(id) : undefined
      },
      getPinResistiveDrive(partInstanceId: string, pinId: string) {
        const id = pinToNetId.get(makePinKey(partInstanceId, pinId))
        if (!id) return null
        const path = findDrivenPath(id, netById, resistorAdj, pullupResistanceOhm, null)
        if (!path) return null
        return {
          voltage: path.voltage,
          resistanceOhm: path.totalResistanceOhm,
          pwmDuty: path.pwmDuty,
          sourceNetId: path.netId,
        }
      },
    },
    supplyCurrents,
  }
}
