import {
  isValidPartPin,
  resolveBreadboardHoleNet,
  type PartManifest,
  type PartPin,
} from '@cirku/parts/types'
import type { PartInstance, PinRef, Wire } from '@cirku/project-format'
import type { PinDriverMode } from '../events'

/** Default logic / pull-up supply voltage when a pin manifest does not declare one. */
export const DEFAULT_SUPPLY_VOLTAGE = 5

/** Typical AVR internal pull-up resistance (ohms) used when an LED is driven through INPUT_PULLUP. */
export const DEFAULT_PULLUP_RESISTANCE_OHM = 40_000

/** Minimum forward current (mA) for an LED to be considered visibly lit. */
export const LED_MIN_LIT_CURRENT_MA = 0.1

/** Power-input pin IDs that accept external supply rather than sourcing voltage themselves. */
const POWER_INPUT_PIN_IDS = new Set(['VIN', 'RAW', 'DC_IN', 'VCC_IN'])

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
  /** Fallback supply voltage in volts (default: 5). */
  readonly defaultSupplyVoltage?: number
  /** Internal pull-up resistance in ohms (default: 40_000). */
  readonly pullupResistanceOhm?: number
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
  /** Helper to read the resolved net for a specific part pin. */
  getPinNet(partInstanceId: string, pinId: string): ResolvedNet | undefined
}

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

/**
 * Deterministic circuit net solver.
 * Resolves wires and internal breadboard strips/rails into electrical nets, computes per-net
 * digital logic levels & voltages, detects shorts and driver fights, and evaluates Ohm's-law
 * LED current & lit state through series resistors.
 */
export function solveCircuit(input: NetSolverInput): NetSolverResult {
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

      // Static power/ground pins from part.json
      if (manifestPin?.type === 'gnd') {
        drivers.push({
          partInstanceId: ref.partInstanceId,
          pinId: ref.pinId,
          kind: 'gnd',
          voltage: 0,
        })
      } else if (manifestPin?.type === 'power' && !POWER_INPUT_PIN_IDS.has(ref.pinId)) {
        const voltage =
          typeof manifestPin.voltage === 'number' ? manifestPin.voltage : defaultSupplyVoltage
        drivers.push({
          partInstanceId: ref.partInstanceId,
          pinId: ref.pinId,
          kind: 'vcc',
          voltage,
        })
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
        if (pwmDuty !== undefined && pwmDuty > 0) {
          drivers.push({
            partInstanceId: ref.partInstanceId,
            pinId: ref.pinId,
            kind: 'output_high',
            voltage: nominalV,
            pwmDuty,
          })
        } else if (dyn.mode === 'output_high') {
          drivers.push({
            partInstanceId: ref.partInstanceId,
            pinId: ref.pinId,
            kind: 'output_high',
            voltage: nominalV,
          })
        } else if (dyn.mode === 'output_low') {
          drivers.push({
            partInstanceId: ref.partInstanceId,
            pinId: ref.pinId,
            kind: 'output_low',
            voltage: 0,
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

    const vccDrivers = drivers.filter((d) => d.kind === 'vcc')
    const gndDrivers = drivers.filter((d) => d.kind === 'gnd')
    const outputHighDrivers = drivers.filter((d) => d.kind === 'output_high')
    const outputLowDrivers = drivers.filter((d) => d.kind === 'output_low')
    const pullupDrivers = drivers.filter((d) => d.kind === 'input_pullup')

    const strongHigh = [...vccDrivers, ...outputHighDrivers]
    const strongLow = [...gndDrivers, ...outputLowDrivers]

    let level: NetLevel
    let digitalValue: boolean | null
    let voltage: number | null

    if (vccDrivers.length > 0 && gndDrivers.length > 0) {
      diagnostics.push({
        code: 'short_vcc_gnd',
        severity: 'error',
        netId,
        pins: [...vccDrivers, ...gndDrivers].map((d) => ({
          partInstanceId: d.partInstanceId,
          pinId: d.pinId,
        })),
        message: `Direct VCC-to-GND short on ${netId}`,
      })
    }

    const hasOutputFight =
      (outputHighDrivers.length > 0 && strongLow.length > 0) ||
      (outputLowDrivers.length > 0 && strongHigh.length > 0)

    if (hasOutputFight) {
      diagnostics.push({
        code: 'driver_conflict',
        severity: 'error',
        netId,
        pins: [...strongHigh, ...strongLow].map((d) => ({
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
        if (typeof manifestPin.voltage === 'number' && voltage > manifestPin.voltage + 0.35) {
          diagnostics.push({
            code: 'overvoltage_pin',
            severity: 'error',
            netId,
            partInstanceId: part.id,
            pins: [ref],
            message: `${voltage} V wired into a ${manifestPin.voltage} V pin (${part.name} ${ref.pinId})`,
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
    const currentA = ((voltageAcross - forwardVoltage) / totalResistanceOhm) * effectiveDuty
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

  return {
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
  }
}
