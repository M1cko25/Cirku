import type { PartManifest } from '@cirku/parts/types'
import type { PartInstance } from '@cirku/project-format'
import type { CircuitDiagnostic, NetSolverResult, PinDriveInput } from './netSolver'

/**
 * Logic ICs (ADR-090): the 74HC gate family and the 74HC595 shift register.
 *
 * The DC net solver only knows static drivers and the pin drives it is given, so the chips are a
 * small event-driven digital model that wraps it: `LogicIcEngine.settle()` solves the circuit, reads
 * every chip's input nets, computes the outputs, delays them by the propagation time (10 ns) and
 * feeds them back as ordinary `output_high` / `output_low` pin drives (about VCC and 0 V, limited to
 * 25 mA like an HC output). Pure and deterministic: no clock, no randomness, only the simulated time
 * it is given. `checkLogicIcs()` is the static part (power, floating inputs, shorted outputs) that
 * `solveCircuit` runs for the Problems panel.
 */

export type LogicIcFunction = 'nand' | 'nor' | 'and' | 'or' | 'xor' | 'not' | 'schmitt' | 'shift595'

interface GateSpec {
  readonly inputs: readonly string[]
  readonly output: string
}

export interface LogicIcSpec {
  readonly fn: LogicIcFunction
  readonly gates: readonly GateSpec[]
}

const QUAD: readonly GateSpec[] = [1, 2, 3, 4].map((n) => ({
  inputs: [`${n}A`, `${n}B`],
  output: `${n}Y`,
}))
const HEX: readonly GateSpec[] = [1, 2, 3, 4, 5, 6].map((n) => ({
  inputs: [`${n}A`],
  output: `${n}Y`,
}))

const SPECS: Readonly<Record<string, LogicIcSpec>> = {
  ic_74hc00: { fn: 'nand', gates: QUAD },
  ic_74hc02: { fn: 'nor', gates: QUAD },
  ic_74hc04: { fn: 'not', gates: HEX },
  ic_74hc08: { fn: 'and', gates: QUAD },
  ic_74hc14: { fn: 'schmitt', gates: HEX },
  ic_74hc32: { fn: 'or', gates: QUAD },
  ic_74hc86: { fn: 'xor', gates: QUAD },
  ic_74hc595: { fn: 'shift595', gates: [] },
}

/** Output pins of the 74HC595 in bit order: QA is bit 0 of the register, QH bit 7. */
export const SHIFT595_OUTPUTS: readonly string[] = ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH']

/** Inputs of the 74HC595 (`QHS` is the serial output QH'). */
const SHIFT595_INPUTS: readonly string[] = ['SER', 'SRCLK', 'RCLK', 'OE', 'SRCLR']

export function logicIcSpec(partId: string): LogicIcSpec | undefined {
  return SPECS[partId]
}

export function isLogicIcPartId(partId: string): boolean {
  return Object.hasOwn(SPECS, partId)
}

/** Output pins and input pins of a logic IC, in a stable order. */
export function logicIcPins(partId: string): { inputs: string[]; outputs: string[] } | undefined {
  const spec = SPECS[partId]
  if (!spec) return undefined
  if (spec.fn === 'shift595') {
    return { inputs: [...SHIFT595_INPUTS], outputs: [...SHIFT595_OUTPUTS, 'QHS'] }
  }
  return {
    inputs: spec.gates.flatMap((g) => g.inputs),
    outputs: spec.gates.map((g) => g.output),
  }
}

/** HC output current limit (the pin drives about 25 mA). */
export const LOGIC_OUTPUT_CURRENT_LIMIT_A = 0.025
/** Default propagation delay when a part has no `t_pd_ns` property. */
export const DEFAULT_LOGIC_PROPAGATION_NS = 10
/** HC input thresholds as fractions of VCC. */
export const LOGIC_VIL = 0.3
export const LOGIC_VIH = 0.7
/** 74HC14 Schmitt trigger: switches up past 0.6 VCC and down below 0.4 VCC. */
export const SCHMITT_UP = 0.6
export const SCHMITT_DOWN = 0.4
/** Lowest and highest supply the chips work on. */
export const LOGIC_VCC_MIN = 2
export const LOGIC_VCC_MAX = 6
/** GND pin counts as ground within this many volts of 0 V. */
const GND_TOLERANCE_V = 0.2
/** Solve passes allowed per `settle()` (bounds a fast oscillator; see ADR-090). */
const MAX_PASSES_PER_SETTLE = 256

type OutLevel = 'hi' | 'lo' | 'z'

interface IcRuntime {
  readonly part: PartInstance
  readonly spec: LogicIcSpec
  readonly delayNs: bigint
  powered: boolean
  vcc: number
  /** Last resolved logic level of each input (hysteresis memory). */
  readonly inLevel: Map<string, boolean>
  /** Floating input ("unknown") flags for the inspector. */
  readonly inVolts: Map<string, number | null>
  readonly out: Map<string, OutLevel>
  readonly pending: Map<string, { atNs: bigint; level: OutLevel }>
  /** 74HC595: bit i is the shift stage that drives Q(A+i); latch is the storage register. */
  shift: number
  latch: number
}

/** Live state of one chip for the inspector (ADR-090). */
export interface LogicIcSnapshot {
  readonly partInstanceId: string
  readonly powered: boolean
  readonly vcc: number
  /** `true` = HIGH, `false` = LOW, `null` = floating. */
  readonly inputs: Readonly<Record<string, boolean | null>>
  readonly inputVolts: Readonly<Record<string, number | null>>
  readonly outputs: Readonly<Record<string, 'high' | 'low' | 'off'>>
  /** Every pin: level, voltage and whether an output is shorted (for the inspector). */
  readonly pins: Readonly<
    Record<string, { level: 'high' | 'low' | 'floating'; volts: number | null; problem: boolean }>
  >
  /** 74HC595 only. */
  readonly shift?: number
  readonly latch?: number
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function isBreadboard(manifest: PartManifest | undefined): boolean {
  return manifest?.connectivity?.kind === 'breadboard'
}

function numberProp(
  part: PartInstance,
  manifest: PartManifest | undefined,
  key: string,
  fb: number,
): number {
  const o = part.properties[key]
  if (typeof o === 'number' && Number.isFinite(o)) return o
  const d = manifest?.properties?.[key]
  return typeof d === 'number' && Number.isFinite(d) ? d : fb
}

/** Voltage a pin sees: its net, a divider/wiper net, or the nearest driven net through resistors. */
function pinVolts(result: NetSolverResult, partId: string, pinId: string): number | null {
  const net = result.getPinNet(partId, pinId)
  if (!net) return null
  if (net.voltage !== null && net.level !== 'floating' && net.level !== 'conflict') {
    return net.voltage
  }
  const analog = result.analogNetVoltages.get(net.id)
  if (analog !== undefined) return analog
  const drive = result.getPinResistiveDrive(partId, pinId)
  return drive ? drive.voltage : null
}

function gateOutput(fn: LogicIcFunction, a: boolean, b: boolean): boolean {
  switch (fn) {
    case 'nand':
      return !(a && b)
    case 'nor':
      return !(a || b)
    case 'and':
      return a && b
    case 'or':
      return a || b
    case 'xor':
      return a !== b
    default:
      return !a // not, schmitt
  }
}

export interface LogicIcEngineOptions {
  readonly parts: readonly PartInstance[]
  readonly catalog: ReadonlyMap<string, PartManifest>
}

/** Event-driven digital model of the logic ICs placed in a project. */
export class LogicIcEngine {
  readonly #ics: IcRuntime[] = []
  readonly #byId = new Map<string, IcRuntime>()
  #now = 0n
  #lastResult: NetSolverResult | null = null

  constructor(options: LogicIcEngineOptions) {
    const sorted = [...options.parts].sort((a, b) => compareAscii(a.id, b.id))
    for (const part of sorted) {
      const spec = SPECS[part.partId]
      if (!spec) continue
      const manifest = options.catalog.get(part.partId)
      const delay = Math.max(
        0,
        Math.round(numberProp(part, manifest, 't_pd_ns', DEFAULT_LOGIC_PROPAGATION_NS)),
      )
      const rt: IcRuntime = {
        part,
        spec,
        delayNs: BigInt(delay),
        powered: false,
        vcc: 0,
        inLevel: new Map(),
        inVolts: new Map(),
        out: new Map(),
        pending: new Map(),
        shift: 0,
        latch: 0,
      }
      this.#ics.push(rt)
      this.#byId.set(part.id, rt)
    }
  }

  /** True when the project has at least one logic IC. */
  get active(): boolean {
    return this.#ics.length > 0
  }

  has(partInstanceId: string): boolean {
    return this.#byId.has(partInstanceId)
  }

  /** Simulated time the engine has been advanced to. */
  get nowNs(): bigint {
    return this.#now
  }

  reset(): void {
    this.#now = 0n
    for (const ic of this.#ics) {
      ic.powered = false
      ic.vcc = 0
      ic.inLevel.clear()
      ic.inVolts.clear()
      ic.out.clear()
      ic.pending.clear()
      ic.shift = 0
      ic.latch = 0
    }
    this.#lastResult = null
  }

  /** True when an output change is due at or before `timeNs` (the owner must solve again). */
  hasDueEvents(timeNs: bigint): boolean {
    for (const ic of this.#ics) {
      for (const p of ic.pending.values()) if (p.atNs <= timeNs) return true
    }
    return false
  }

  /** Output pins driven right now, as pin drives for the net solver. */
  drives(): PinDriveInput[] {
    const out: PinDriveInput[] = []
    for (const ic of this.#ics) {
      for (const [pinId, level] of ic.out) {
        if (level === 'z') continue
        out.push(
          level === 'hi'
            ? {
                partInstanceId: ic.part.id,
                pinId,
                mode: 'output_high',
                voltage: ic.vcc,
                currentLimitA: LOGIC_OUTPUT_CURRENT_LIMIT_A,
              }
            : {
                partInstanceId: ic.part.id,
                pinId,
                mode: 'output_low',
                currentLimitA: LOGIC_OUTPUT_CURRENT_LIMIT_A,
              },
        )
      }
    }
    return out
  }

  /** Compact text of the current drives (cache key for the owner's solve). */
  driveKey(): string {
    let key = ''
    for (const ic of this.#ics) {
      for (const [pinId, level] of ic.out) {
        if (level !== 'z') key += `${ic.part.id}|${pinId}|${level}|${ic.vcc};`
      }
    }
    return key
  }

  /**
   * Solve the circuit with the chips' outputs, advancing chip time to `timeNs`. `solveWith` runs the
   * net solver with the given extra pin drives added to the owner's own drivers.
   */
  settle(timeNs: bigint, solveWith: (extra: PinDriveInput[]) => NetSolverResult): NetSolverResult {
    const target = timeNs > this.#now ? timeNs : this.#now
    let now = this.#now
    let result = solveWith(this.drives())
    for (let pass = 0; pass < MAX_PASSES_PER_SETTLE; pass++) {
      this.#evaluate(result, now)
      let applied = this.#applyDue(now)
      if (!applied) {
        const next = this.#nextEventAt()
        if (next === null || next > target) break
        now = next
        applied = this.#applyDue(now)
      }
      if (applied) result = solveWith(this.drives())
      if (pass === MAX_PASSES_PER_SETTLE - 1) {
        // A very fast oscillator: skip ahead instead of simulating every edge of this slice.
        now = target
        for (const ic of this.#ics) {
          for (const p of ic.pending.values()) if (p.atNs < target) p.atNs = target
        }
      }
    }
    this.#now = target
    this.#lastResult = result
    return result
  }

  /** Live state of every chip, for the inspector and tests. */
  snapshots(): LogicIcSnapshot[] {
    return this.#ics.map((ic) => this.#snapshotOf(ic))
  }

  snapshot(partInstanceId: string): LogicIcSnapshot | undefined {
    const ic = this.#byId.get(partInstanceId)
    return ic ? this.#snapshotOf(ic) : undefined
  }

  #snapshotOf(ic: IcRuntime): LogicIcSnapshot {
    const pins = logicIcPins(ic.part.partId)!
    const inputs: Record<string, boolean | null> = {}
    const inputVolts: Record<string, number | null> = {}
    for (const pin of pins.inputs) {
      const v = ic.inVolts.get(pin) ?? null
      inputVolts[pin] = v
      inputs[pin] = v === null ? null : (ic.inLevel.get(pin) ?? false)
    }
    const outputs: Record<string, 'high' | 'low' | 'off'> = {}
    for (const pin of pins.outputs) {
      const level = ic.out.get(pin) ?? 'z'
      outputs[pin] = level === 'hi' ? 'high' : level === 'lo' ? 'low' : 'off'
    }
    const result = this.#lastResult
    const id = ic.part.id
    const pinReadings: Record<
      string,
      { level: 'high' | 'low' | 'floating'; volts: number | null; problem: boolean }
    > = {}
    for (const pin of [...pins.inputs, ...pins.outputs, 'VCC', 'GND']) {
      const volts = result ? pinVolts(result, id, pin) : null
      let level: 'high' | 'low' | 'floating' = 'floating'
      if (pin === 'VCC') level = volts !== null && ic.powered ? 'high' : 'floating'
      else if (pin === 'GND') level = volts !== null && ic.powered ? 'low' : 'floating'
      else if (pins.outputs.includes(pin)) {
        const o = outputs[pin]
        level = o === 'high' ? 'high' : o === 'low' ? 'low' : 'floating'
      } else {
        const l = inputs[pin]
        level = l === null || l === undefined ? 'floating' : l ? 'high' : 'low'
      }
      const problem =
        result?.diagnostics.some(
          (d) =>
            (d.code === 'ic_output_short' || d.code === 'driver_conflict') &&
            d.pins.some((p) => p.partInstanceId === id && p.pinId === pin),
        ) ?? false
      pinReadings[pin] = { level, volts, problem }
    }
    return {
      partInstanceId: id,
      powered: ic.powered,
      vcc: ic.vcc,
      inputs,
      inputVolts,
      outputs,
      pins: pinReadings,
      ...(ic.spec.fn === 'shift595' ? { shift: ic.shift, latch: ic.latch } : {}),
    }
  }

  #nextEventAt(): bigint | null {
    let best: bigint | null = null
    for (const ic of this.#ics) {
      for (const p of ic.pending.values()) {
        if (best === null || p.atNs < best) best = p.atNs
      }
    }
    return best
  }

  #applyDue(now: bigint): boolean {
    let applied = false
    for (const ic of this.#ics) {
      if (ic.pending.size === 0) continue
      const due = [...ic.pending.entries()]
        .filter(([, p]) => p.atNs <= now)
        .sort((a, b) =>
          a[1].atNs < b[1].atNs ? -1 : a[1].atNs > b[1].atNs ? 1 : compareAscii(a[0], b[0]),
        )
      for (const [pin, p] of due) {
        ic.pending.delete(pin)
        if ((ic.out.get(pin) ?? 'z') !== p.level) {
          ic.out.set(pin, p.level)
          applied = true
        }
      }
    }
    return applied
  }

  /**
   * Plan an output change. A gate's very first output after power-up arrives `slot` propagation
   * delays late (slot = its index in the package), so the gates of a chip do not all wake in the
   * same instant: that is what lets a ring of inverters start oscillating at its real period.
   */
  #schedule(ic: IcRuntime, pin: string, desired: OutLevel, now: bigint, slot = 1): void {
    const applied = ic.out.get(pin) ?? 'z'
    const pend = ic.pending.get(pin)
    const effective = pend ? pend.level : applied
    if (desired === effective) return
    if (desired === applied) {
      // The input went back before the delay ran out: the short pulse is swallowed.
      ic.pending.delete(pin)
      return
    }
    const first = pend === undefined && !ic.out.has(pin)
    ic.pending.set(pin, { atNs: now + ic.delayNs * (first ? BigInt(slot) : 1n), level: desired })
  }

  #readLevel(ic: IcRuntime, pin: string, v: number | null, vcc: number, schmitt: boolean): boolean {
    const prev = ic.inLevel.get(pin) ?? false
    let level = prev
    if (v !== null) {
      const hi = (schmitt ? SCHMITT_UP : LOGIC_VIH) * vcc
      const lo = (schmitt ? SCHMITT_DOWN : LOGIC_VIL) * vcc
      if (v >= hi) level = true
      else if (v <= lo) level = false
    }
    ic.inLevel.set(pin, level)
    return level
  }

  #evaluate(result: NetSolverResult, now: bigint): void {
    for (const ic of this.#ics) {
      const id = ic.part.id
      const vccV = pinVolts(result, id, 'VCC')
      const gndV = pinVolts(result, id, 'GND')
      const supply = vccV !== null && gndV !== null ? vccV - gndV : null
      const powered =
        supply !== null &&
        Math.abs(gndV!) <= GND_TOLERANCE_V &&
        supply >= LOGIC_VCC_MIN &&
        supply <= LOGIC_VCC_MAX + 0.5
      const pins = logicIcPins(ic.part.partId)!
      if (!powered) {
        ic.powered = false
        ic.shift = 0
        ic.latch = 0
        ic.inLevel.clear()
        for (const pin of pins.inputs) ic.inVolts.set(pin, pinVolts(result, id, pin))
        for (const pin of pins.outputs) this.#schedule(ic, pin, 'z', now)
        continue
      }
      ic.powered = true
      ic.vcc = supply
      const schmitt = ic.spec.fn === 'schmitt'
      const lvl = (pin: string): boolean => {
        const v = pinVolts(result, id, pin)
        ic.inVolts.set(pin, v)
        return this.#readLevel(ic, pin, v === null ? null : v - gndV!, supply, schmitt)
      }

      if (ic.spec.fn !== 'shift595') {
        ic.spec.gates.forEach((gate, index) => {
          const a = lvl(gate.inputs[0]!)
          const b = gate.inputs.length > 1 ? lvl(gate.inputs[1]!) : false
          this.#schedule(
            ic,
            gate.output,
            gateOutput(ic.spec.fn, a, b) ? 'hi' : 'lo',
            now,
            index + 1,
          )
        })
        continue
      }

      // 74HC595: edges are what the input levels did since the previous evaluation.
      const prevSrclk = ic.inLevel.get('SRCLK') ?? false
      const prevRclk = ic.inLevel.get('RCLK') ?? false
      const ser = lvl('SER')
      const srclk = lvl('SRCLK')
      const rclk = lvl('RCLK')
      const oe = lvl('OE')
      // SRCLR floating counts as inactive (high) so an unwired pin does not hold the chip cleared.
      const srclrV = pinVolts(result, id, 'SRCLR')
      ic.inVolts.set('SRCLR', srclrV)
      const srclr =
        srclrV === null ? true : this.#readLevel(ic, 'SRCLR', srclrV - gndV!, supply, false)
      if (!srclr) ic.shift = 0
      // RCLK first: with both clocks tied together the register is one clock ahead of the latch.
      if (rclk && !prevRclk) ic.latch = ic.shift
      if (srclr && srclk && !prevSrclk) ic.shift = ((ic.shift << 1) | (ser ? 1 : 0)) & 0xff
      for (let i = 0; i < 8; i++) {
        const bit = (ic.latch >> i) & 1
        this.#schedule(ic, SHIFT595_OUTPUTS[i]!, oe ? 'z' : bit ? 'hi' : 'lo', now)
      }
      this.#schedule(ic, 'QHS', (ic.shift >> 7) & 1 ? 'hi' : 'lo', now)
    }
  }
}

// --------------------------------------------------------------------------- static checks

function physicalPin(manifest: PartManifest, pinId: string): number {
  return manifest.pins.findIndex((p) => p.id === pinId) + 1
}

/**
 * Problems of the placed logic ICs for the ERC / Problems panel: missing power, floating inputs and
 * outputs shorted together. Messages follow the existing ERC style ("input pin 2 of U1 is floating").
 */
export function checkLogicIcs(
  input: {
    readonly parts: readonly PartInstance[]
    readonly wires: readonly {
      readonly from: { partInstanceId: string; pinId: string }
      readonly to: { partInstanceId: string; pinId: string }
    }[]
    readonly catalog: ReadonlyMap<string, PartManifest>
  },
  result: NetSolverResult,
): CircuitDiagnostic[] {
  const ics = input.parts
    .filter((p) => isLogicIcPartId(p.partId))
    .sort((a, b) => compareAscii(a.id, b.id))
  if (ics.length === 0) return []
  const diagnostics: CircuitDiagnostic[] = []
  const partById = new Map(input.parts.map((p) => [p.id, p]))
  const wired = new Set<string>()
  for (const w of input.wires) {
    wired.add(`${w.from.partInstanceId}:${w.from.pinId}`)
    wired.add(`${w.to.partInstanceId}:${w.to.pinId}`)
  }

  const netConnected = (
    netPins: readonly { partInstanceId: string; pinId: string }[],
    icId: string,
  ): boolean =>
    netPins.some((ref) => {
      if (wired.has(`${ref.partInstanceId}:${ref.pinId}`)) return true
      if (ref.partInstanceId === icId) return false
      const part = partById.get(ref.partInstanceId)
      return part !== undefined && !isBreadboard(input.catalog.get(part.partId))
    })

  /** True when something in the net could drive it: a supply, a board pin, another output. */
  const netCanBeDriven = (netId: string, icId: string, pinId: string): boolean => {
    const net = result.netById.get(netId)
    if (!net) return false
    if (net.level !== 'floating') return true
    if (result.analogNetVoltages.has(netId)) return true
    if (result.getPinResistiveDrive(icId, pinId) !== null) return true
    return net.pins.some((ref) => {
      if (ref.partInstanceId === icId && ref.pinId === pinId) return false
      const part = partById.get(ref.partInstanceId)
      const manifest = part ? input.catalog.get(part.partId) : undefined
      const pin = manifest?.pins.find((p) => p.id === ref.pinId)
      if (!pin || !manifest) return false
      if (pin.type === 'power' || pin.type === 'gnd') return false
      if (manifest.category === 'boards') return true
      return pin.direction === 'output' || pin.direction === 'bidirectional'
    })
  }

  for (const part of ics) {
    const manifest = input.catalog.get(part.partId)
    if (!manifest) continue
    const pins = logicIcPins(part.partId)!
    const vccNet = result.getPinNet(part.id, 'VCC')
    const gndNet = result.getPinNet(part.id, 'GND')
    const vccV = pinVolts(result, part.id, 'VCC')
    const gndV = pinVolts(result, part.id, 'GND')
    const vccOk = vccV !== null && vccV - (gndV ?? 0) >= LOGIC_VCC_MIN
    const gndOk = gndV !== null && Math.abs(gndV) <= GND_TOLERANCE_V
    if (!vccOk) {
      const connected = vccNet ? netConnected(vccNet.pins, part.id) : false
      diagnostics.push({
        code: 'ic_no_power',
        severity: 'warning',
        netId: vccNet?.id,
        partInstanceId: part.id,
        pins: [{ partInstanceId: part.id, pinId: 'VCC' }],
        message: `${part.name} has no power: pin ${physicalPin(manifest, 'VCC')} VCC is not connected${connected ? ' to a supply' : ''}`,
      })
    }
    if (!gndOk) {
      const connected = gndNet ? netConnected(gndNet.pins, part.id) : false
      diagnostics.push({
        code: 'ic_no_power',
        severity: 'warning',
        netId: gndNet?.id,
        partInstanceId: part.id,
        pins: [{ partInstanceId: part.id, pinId: 'GND' }],
        message: `${part.name} has no power: pin ${physicalPin(manifest, 'GND')} GND is not connected${connected ? ' to ground' : ''}`,
      })
    }
    if (vccOk && gndOk) {
      for (const pinId of pins.inputs) {
        const net = result.getPinNet(part.id, pinId)
        // SRCLR and OE are conveniently left to their defaults only when wired; flag them like the rest.
        if (net && netCanBeDriven(net.id, part.id, pinId)) continue
        diagnostics.push({
          code: 'ic_floating_input',
          severity: 'warning',
          netId: net?.id,
          partInstanceId: part.id,
          pins: [{ partInstanceId: part.id, pinId }],
          message: `input pin ${physicalPin(manifest, pinId)} of ${part.name} is floating`,
        })
      }
    }
  }

  // Two outputs on one net.
  const conflictNets = new Set(
    result.diagnostics.filter((d) => d.code === 'driver_conflict').map((d) => d.netId),
  )
  for (const net of result.nets) {
    if (conflictNets.has(net.id)) continue
    const outs = net.pins
      .filter((ref) => {
        const part = partById.get(ref.partInstanceId)
        return part !== undefined && logicIcPins(part.partId)?.outputs.includes(ref.pinId)
      })
      .sort((a, b) =>
        compareAscii(`${a.partInstanceId}:${a.pinId}`, `${b.partInstanceId}:${b.pinId}`),
      )
    if (outs.length < 2) continue
    const [a, b] = outs as [(typeof outs)[number], (typeof outs)[number]]
    const pa = partById.get(a.partInstanceId)!
    const pb = partById.get(b.partInstanceId)!
    diagnostics.push({
      code: 'ic_output_short',
      severity: 'error',
      netId: net.id,
      partInstanceId: pa.id,
      pins: outs,
      message: `outputs shorted together: pin ${physicalPin(input.catalog.get(pa.partId)!, a.pinId)} of ${pa.name} and pin ${physicalPin(input.catalog.get(pb.partId)!, b.pinId)} of ${pb.name}`,
    })
  }
  return diagnostics
}
