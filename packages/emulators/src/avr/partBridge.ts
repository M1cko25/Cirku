import {
  buzzerBehaviour,
  createDefaultBehaviourRegistry,
  parseI2cAddress,
  RFID_READER_PART_ID,
  RfidField,
  soilSensePosition,
  TRANSISTOR_PINS,
  transistorConducts,
} from '@cirku/parts/behaviours'
import { computeBreadboardContacts } from '@cirku/parts/breadboard'
import {
  computeForwardVector,
  EMPTY_WORLD_CONTEXT,
  type DigitalEdgeEvent,
  type EnvironmentSample,
  type I2cTransaction,
  type PartBehaviourInstance,
  type PartBehaviourRegistry,
  type PartControlValues,
  type PartVisualState,
  type PinElectricalState,
  type WorldContext,
} from '@cirku/parts/sdk'
import type { PartManifest } from '@cirku/parts/types'
import type { PartInstance, Wire } from '@cirku/project-format'
import {
  createRng,
  deriveSeed,
  LogicIcEngine,
  makePinKey,
  solveCircuit,
  type BenchSupplySettings,
  type NetSolverResult,
  type PinContact,
  type PinDriveInput,
  type PinDriverMode,
  type LogicIcSnapshot,
  type Rng,
} from '@cirku/sim-core'
import type { McuEmulator } from '../mcu'

/** Part IDs that emit cycle-accurate sub-slice pulses in response to MCU pin edges. */
const IMMEDIATE_PULSE_PART_IDS = new Set([
  'dht22',
  'dht11',
  'ultrasonic_hcsr04',
  // TM1637 pulls DIO low for the ACK bit right after the 8th clock, mid-slice.
  'seg7_4digit_tm1637',
])

/** What the user changes while running; the bridge solves with the same inputs as the session. */
export interface BridgeUserInputs {
  /** Bumped by the owner whenever one of the fields below changes. */
  readonly version: number
  readonly pressedButtons: ReadonlySet<string>
  readonly potRatios: Readonly<Record<string, number>>
  readonly benchSupplies: Readonly<Record<string, Partial<BenchSupplySettings>>>
  readonly switchPositions?: Readonly<Record<string, 0 | 1>>
  readonly dipStates?: Readonly<Record<string, readonly boolean[]>>
  readonly pressedKeypadKeys?: Readonly<Record<string, readonly string[]>>
  readonly touchedParts?: ReadonlySet<string>
  /** Controls of user-built parts: values by part, and the pins their buttons connect right now. */
  readonly controls?: Readonly<Record<string, PartControlValues>>
  readonly controlContacts?: readonly PinContact[]
  readonly irSignal?: {
    readonly seq: number
    readonly address: number
    readonly command: number
  } | null
}

export interface AvrPartRuntimeBridgeOptions {
  /** Any emulated MCU (AVR, RP2040, ...; ADR-044). */
  readonly emulator: McuEmulator
  readonly boardPartInstanceId: string
  readonly parts: readonly PartInstance[]
  readonly wires: readonly Wire[]
  readonly catalog: ReadonlyMap<string, PartManifest>
  /** Optional explicit breadboard contacts (computed automatically from transforms if omitted). */
  readonly contacts?: readonly PinContact[]
  /** Deterministic world context (EnvironmentModel + WalkingPerson + DayNightCycle). */
  readonly world?: WorldContext
  /** Behaviour registry (defaults to `createDefaultBehaviourRegistry()`). */
  readonly registry?: PartBehaviourRegistry
  /** Base RNG seed for deterministic per-part PRNG streams (default: 1). */
  readonly seed?: number
  /**
   * Replaces what a part reads from the room (sensor sliders and curves, Phase 8 step 8.4).
   * Returns the sample unchanged for parts it does not drive.
   */
  readonly environmentOverride?: (
    partInstanceId: string,
    sample: EnvironmentSample,
    timeNs: bigint,
  ) => EnvironmentSample
  /** RFID cards of the project; shared by the bridges of one session (default: its own). */
  readonly rfid?: RfidField
  /** Live buttons, pots and bench supplies (default: none, so parts see the manifest defaults). */
  readonly userInputs?: () => BridgeUserInputs
}

interface ManagedPart {
  readonly part: PartInstance
  readonly manifest: PartManifest
  readonly instance: PartBehaviourInstance
  readonly rng: Rng
  readonly i2cAddress: number | null
  readonly isImmediatePulse: boolean
  /** Manifest defaults with the part's own values on top: the object the behaviour reads. */
  readonly properties: Record<string, unknown>
  /** RFID readers: how far they read, in metres. */
  readonly rfidRangeM: number | null
  pendingEdges: DigitalEdgeEvent[]
  /** Pin states built from `pinsSolved`; the same object is reused until the solve changes. */
  pins: Record<string, PinElectricalState> | null
  pinsSolved: NetSolverResult | null
  lastVisual: PartVisualState | undefined
  lastBridges: PinContact[]
  lastPinDrives: PinDriveInput[]
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * Deterministic cycle-accurate bridge uniting `AvrEmulator`, `solveCircuit`, `WorldSimulation`,
 * and Part SDK v1 `PartBehaviourModule`s.
 *
 * Works identically in headless Node tests (Phase 3 exit gate) and the desktop app runtime.
 */
export class AvrPartRuntimeBridge {
  readonly #emulator: McuEmulator
  readonly #boardId: string
  readonly #parts: readonly PartInstance[]
  readonly #wires: readonly Wire[]
  readonly #catalog: ReadonlyMap<string, PartManifest>
  readonly #baseContacts: readonly PinContact[]
  readonly #world: WorldContext
  readonly #seed: number

  /** Soil modules feel the soil at their probe. */
  readonly #sensePositions = new Map<string, readonly [number, number, number]>()
  readonly #managed: ManagedPart[] = []
  readonly #managedById = new Map<string, ManagedPart>()
  readonly #unsubscribers: Array<() => void> = []

  readonly #userInputs: (() => BridgeUserInputs) | null
  readonly #aliasCache = new Map<string, readonly string[]>()
  /** Hardware PWM of the board's pins (duty and carrier frequency), set by the owner of the bus. */
  readonly #boardPwm = new Map<string, { duty: number; frequencyHz: number }>()
  /** Bumped when a part's dynamic contacts or pin drives change (the owner's solve is stale). */
  #dynamicVersion = 0

  /** Logic ICs (74HC gates, 74HC595; ADR-090), or null when the project has none. */
  readonly #logic: LogicIcEngine | null
  /** Simulated time of the latest slice end or board pin edge (what the logic ICs advance to). */
  #nowNs = 0n
  /** Logic IC outputs already pushed to the board's pins (pin key -> level). */
  readonly #logicPushed = new Map<string, boolean>()

  #lastSolved!: NetSolverResult
  /** Inputs of the last solve; the solver is pure, so equal inputs skip the solve (most slices). */
  #lastSolveKey: string | null = null
  #boardPinModes = new Map<string, PinDriverMode>()
  /** `emulator.pinStateVersion` at the last full pin read (-1 = never). */
  #syncedPinVersion = -1
  /** Board-pin part of the solve key, rebuilt only when `#boardPinModes` changed. */
  #boardKey: string | null = null
  #boardPinToPartPins = new Map<string, Array<{ partInstanceId: string; pinId: string }>>()
  #partPinToBoardPins = new Map<string, string[]>()
  #partPinToAdcChannels = new Map<string, number[]>()

  /** Buzzers, the transistors that may switch them, and the circuit with every transistor open. */
  readonly #buzzers: ManagedPart[] = []
  readonly #transistors: ManagedPart[] = []
  #openCircuit: NetSolverResult | null = null
  /** Buzzer terminals a board pin switches through a resistor or a transistor (see `#linkBuzzers`). */
  #boardPinToBuzzers = new Map<string, Array<{ entry: ManagedPart; pinId: string }>>()
  #buzzerPinToBoardPins = new Map<string, string[]>()

  readonly #rfid: RfidField
  readonly #ownsRfid: boolean

  #envOverride: AvrPartRuntimeBridgeOptions['environmentOverride'] | null = null

  #sampleEnv(part: PartInstance, timeNs: bigint): EnvironmentSample {
    const raw = this.#world.sampleEnvironment(
      this.#sensePositions.get(part.id) ?? part.transform.position,
      timeNs,
    )
    return this.#envOverride ? this.#envOverride(part.id, raw, timeNs) : raw
  }

  constructor(options: AvrPartRuntimeBridgeOptions) {
    this.#emulator = options.emulator
    this.#boardId = options.boardPartInstanceId
    this.#parts = options.parts
    this.#wires = options.wires
    this.#catalog = options.catalog
    this.#world = options.world ?? EMPTY_WORLD_CONTEXT
    this.#envOverride = options.environmentOverride ?? null
    this.#seed = (options.seed ?? 1) >>> 0
    this.#userInputs = options.userInputs ?? null
    this.#ownsRfid = options.rfid === undefined
    this.#rfid =
      options.rfid ?? new RfidField(options.parts, (id) => options.catalog.get(id)?.properties?.uid)
    this.#baseContacts =
      options.contacts ??
      computeBreadboardContacts(
        options.parts.map((p) => ({
          id: p.id,
          partId: p.partId,
          position: p.transform.position,
          rotation: p.transform.rotation,
        })),
      )

    const logic = new LogicIcEngine({ parts: options.parts, catalog: options.catalog })
    this.#logic = logic.active ? logic : null
    const registry = options.registry ?? createDefaultBehaviourRegistry()
    const sortedParts = [...options.parts].sort((a, b) => compareAscii(a.id, b.id))

    for (const part of sortedParts) {
      if (part.id === this.#boardId) continue
      const mod = registry.get(part.partId)
      const manifest = options.catalog.get(part.partId)
      if (!mod || !manifest) continue

      const mergedProps: Record<string, unknown> = {
        ...(manifest.properties ?? {}),
        ...part.properties,
      }
      const rng = createRng(deriveSeed(this.#seed, `part:${part.id}`))
      const instance = mod.create({
        partInstanceId: part.id,
        partId: part.partId,
        manifest,
        properties: mergedProps,
        position: part.transform.position,
        rotation: part.transform.rotation,
        forward: computeForwardVector(part.transform.rotation),
        rng,
      })

      const hasI2cPin = manifest.pins.some((p) => p.type === 'i2c')
      const i2cAddress =
        hasI2cPin && !instance.i2c
          ? parseI2cAddress(mergedProps.i2c_address ?? mergedProps.address, 0x3c)
          : null

      const entry: ManagedPart = {
        part,
        manifest,
        instance,
        rng,
        properties: mergedProps,
        i2cAddress,
        isImmediatePulse: IMMEDIATE_PULSE_PART_IDS.has(part.partId),
        rfidRangeM:
          part.partId === RFID_READER_PART_ID
            ? (typeof mergedProps.range_mm === 'number' ? mergedProps.range_mm : 50) / 1000
            : null,
        pendingEdges: [],
        pins: null,
        pinsSolved: null,
        lastVisual: undefined,
        lastBridges: [],
        lastPinDrives: [],
      }
      if (part.partId === 'soil_module') {
        this.#sensePositions.set(part.id, soilSensePosition(part, options.parts, options.wires))
      }
      this.#managed.push(entry)
      this.#managedById.set(part.id, entry)
      if (buzzerBehaviour.partIds.includes(part.partId)) this.#buzzers.push(entry)
      if (part.partId in TRANSISTOR_PINS) this.#transistors.push(entry)
    }

    this.#syncBoardPinSnapshot()
    this.#solveAndIndex()
    this.#attachEmulatorHooks()
    // Perform an initial t = 0 evaluation so analog/digital sensors and relay NC contacts are ready before cycle 0
    this.afterSlice(0n, 0n)
  }

  /** Run once at the end of each simulation slice to evaluate all parts, update ADC/GPIO, and refresh circuit nets. */
  afterSlice(timeNs: bigint, dtNs: bigint): NetSolverResult {
    if (timeNs > this.#nowNs) this.#nowNs = timeNs
    this.#syncBoardPinSnapshot()
    this.#solveAndIndex()

    const i2cTransactions = this.#emulator.drainI2cTransactions()
    let bridgesChanged = false

    for (const entry of this.#managed) {
      const pins = this.#buildPartPinStates(entry)
      const env = this.#sampleEnv(entry.part, timeNs)
      const partI2c: I2cTransaction[] | undefined =
        entry.i2cAddress !== null
          ? i2cTransactions.filter((t) => t.address === entry.i2cAddress)
          : undefined

      const edges = entry.pendingEdges
      entry.pendingEdges = []

      const user = this.#userInputs?.()
      const out = entry.instance.step({
        timeNs,
        dtNs,
        pins,
        pinEdges: edges.length > 0 ? edges : undefined,
        i2cTransactions: partI2c && partI2c.length > 0 ? partI2c : undefined,
        environment: env,
        world: this.#world,
        rng: entry.rng,
        irSignal: user?.irSignal ?? null,
        pressedKeys: user?.pressedKeypadKeys?.[entry.part.id],
        controls: user?.controls?.[entry.part.id],
        touched: user?.touchedParts?.has(entry.part.id) ?? false,
        rfidCards:
          entry.rfidRangeM !== null
            ? this.#rfid.cardsAt(
                entry.part.id,
                entry.part.transform.position,
                entry.rfidRangeM,
                timeNs,
              )
            : undefined,
      })

      entry.lastVisual = out.visual

      // Apply scheduled pulses (if any were emitted during slice-end step)
      if (out.pulses) {
        for (const pulse of out.pulses) {
          this.#schedulePartPinPulse(entry.part.id, pulse.pinId, pulse.atNs, pulse.level)
        }
      }

      // Apply digital pin drives to connected MCU input pins and net solver
      const nextDrives: PinDriveInput[] = []
      if (out.pinDrives) {
        for (const [pinId, drive] of Object.entries(out.pinDrives)) {
          nextDrives.push({
            partInstanceId: entry.part.id,
            pinId,
            mode: drive.mode,
            voltage: drive.voltage,
            pwmDuty: drive.pwmDuty,
          })
          if (drive.mode === 'output_high' || drive.mode === 'output_low') {
            const high = drive.mode === 'output_high'
            const boardPins = this.#partPinToBoardPins.get(makePinKey(entry.part.id, pinId)) ?? []
            for (const bp of boardPins) {
              this.#emulator.setPin(bp, high)
            }
          }
        }
      }
      if (!drivesEqual(entry.lastPinDrives, nextDrives)) this.#dynamicVersion++
      entry.lastPinDrives = nextDrives

      // Apply analog voltages to connected MCU ADC channels
      if (out.analogVoltages) {
        for (const [pinId, voltage] of Object.entries(out.analogVoltages)) {
          const channels = this.#partPinToAdcChannels.get(makePinKey(entry.part.id, pinId)) ?? []
          for (const ch of channels) {
            this.#emulator.setAdc(ch, voltage)
          }
        }
      }

      // Collect dynamic internal bridges (e.g. relay COM <-> NO or COM <-> NC)
      const nextBridges: PinContact[] = (out.bridges ?? []).map((b) => ({
        from: { partInstanceId: entry.part.id, pinId: b.pinA },
        to: { partInstanceId: entry.part.id, pinId: b.pinB },
      }))
      if (!contactsEqual(entry.lastBridges, nextBridges)) {
        entry.lastBridges = nextBridges
        bridgesChanged = true
        this.#dynamicVersion++
      }
    }

    if (bridgesChanged || this.#managed.some((m) => m.lastPinDrives.length > 0)) {
      this.#solveAndIndex()
    }
    return this.#lastSolved
  }

  /** Reset all part behaviour state to virtual t = 0 and re-apply initial sensor states. */
  reset(): void {
    if (this.#ownsRfid) this.#rfid.reset()
    for (const entry of this.#managed) {
      entry.pendingEdges = []
      entry.pins = null
      entry.pinsSolved = null
      entry.lastVisual = undefined
      entry.lastBridges = []
      entry.lastPinDrives = []
      entry.instance.reset()
    }
    this.#logic?.reset()
    this.#logicPushed.clear()
    this.#nowNs = 0n
    this.#lastSolveKey = null
    this.#syncBoardPinSnapshot()
    this.#solveAndIndex()
    this.afterSlice(0n, 0n)
  }

  /** Detach all listeners from `AvrEmulator`. */
  dispose(): void {
    for (const off of this.#unsubscribers) {
      off()
    }
    this.#unsubscribers.length = 0
  }

  getVisualState(partInstanceId: string): PartVisualState | undefined {
    return this.#managedById.get(partInstanceId)?.lastVisual
  }

  getAllVisualStates(): Record<string, PartVisualState> {
    const out: Record<string, PartVisualState> = {}
    if (this.#logic) {
      for (const snap of this.#logic.snapshots()) {
        out[snap.partInstanceId] = {
          kind: 'logic',
          powered: snap.powered,
          vcc: snap.vcc,
          pins: snap.pins,
          ...(snap.shift !== undefined ? { shift: snap.shift, latch: snap.latch } : {}),
        }
      }
    }
    for (const entry of this.#managed) {
      if (entry.lastVisual) {
        out[entry.part.id] = entry.lastVisual
      }
    }
    return out
  }

  getLastCircuitResult(): NetSolverResult {
    return this.#lastSolved
  }

  /** A setting turned while running (an onboard potentiometer); behaviours read it on their next step. */
  setPartProperty(partInstanceId: string, key: string, value: number): void {
    const entry = this.#managedById.get(partInstanceId)
    if (entry) entry.properties[key] = value
  }

  /** Hardware PWM seen on a board pin (`pwm:change` on the bus); `duty` 0 ends it. */
  setBoardPwm(pinId: string, duty: number, frequencyHz = 0): void {
    const prev = this.#boardPwm.get(pinId)
    if (prev && prev.duty === duty && prev.frequencyHz === frequencyHz) return
    this.#boardPwm.set(pinId, { duty, frequencyHz })
    this.#boardKey = null
    // A new note at the same duty does not change the solve, but the parts must see its frequency.
    for (const entry of this.#managed) entry.pins = null
  }

  /** Contacts closed by parts right now (relay COM-NO, transistor C-E, ...). */
  getDynamicContacts(): readonly PinContact[] {
    const out: PinContact[] = []
    for (const entry of this.#managed) out.push(...entry.lastBridges)
    return out
  }

  /** Voltages parts drive onto their own pins right now (L298N outputs, ...). */
  getPartPinDrives(): readonly PinDriveInput[] {
    const out: PinDriveInput[] = []
    for (const entry of this.#managed) out.push(...entry.lastPinDrives)
    if (this.#logic) out.push(...this.#logic.drives())
    return out
  }

  /** Live state of every logic IC (levels, power, 74HC595 registers) for the inspector (ADR-090). */
  getLogicIcStates(): LogicIcSnapshot[] {
    return this.#logic ? this.#logic.snapshots() : []
  }

  /** Changes whenever `getDynamicContacts()` or `getPartPinDrives()` changed. */
  get dynamicVersion(): number {
    return this.#dynamicVersion
  }

  #attachEmulatorHooks(): void {
    // 1. Cycle-accurate GPIO listener for immediate 1-wire/ultrasonic pulses & edge buffering
    const offPin = this.#emulator.addPinCycleListener((ev) => {
      if (this.#boardPinModes.get(ev.pinId) !== ev.mode) this.#boardKey = null
      this.#boardPinModes.set(ev.pinId, ev.mode)
      const edgeLevel = ev.mode === 'output_high' || ev.mode === 'input_pullup' || ev.level === true
      for (const { entry, pinId } of this.#boardPinToBuzzers.get(ev.pinId) ?? []) {
        entry.pendingEdges.push({ pinId, timeNs: ev.timeNs, level: edgeLevel, mode: ev.mode })
      }
      const targets = this.#boardPinToPartPins.get(ev.pinId)
      if (!targets || targets.length === 0) return

      let logicTouched = false
      for (const target of targets) {
        if (this.#logic?.has(target.partInstanceId)) {
          logicTouched = true
          continue
        }
        const entry = this.#managedById.get(target.partInstanceId)
        if (!entry) continue
        const edge: DigitalEdgeEvent = {
          pinId: target.pinId,
          timeNs: ev.timeNs,
          level: edgeLevel,
          mode: ev.mode,
        }
        if (entry.isImmediatePulse) {
          // Immediately evaluate pulse-responding sensor mid-slice so exact µs pulses hit the CPU clock
          const pins = this.#buildPartPinStates(entry)
          const env = this.#sampleEnv(entry.part, ev.timeNs)
          const out = entry.instance.step({
            timeNs: ev.timeNs,
            dtNs: 0n,
            pins,
            pinEdges: [edge],
            environment: env,
            world: this.#world,
            rng: entry.rng,
          })
          entry.lastVisual = out.visual
          if (out.pulses) {
            for (const pulse of out.pulses) {
              this.#schedulePartPinPulse(entry.part.id, pulse.pinId, pulse.atNs, pulse.level)
            }
          }
        } else {
          entry.instance.spi?.pinEdge?.(edge)
          entry.pendingEdges.push(edge)
        }
      }
      if (logicTouched) {
        // Clock edges (shiftOut) come faster than a slice: let the chips see each one in order.
        if (ev.timeNs > this.#nowNs) this.#nowNs = ev.timeNs
        this.#solveAndIndex()
      }
    })
    this.#unsubscribers.push(offPin)

    this.#attachSpiParts()

    // 2. Register hardware I2C slave addresses for any I2C part wired to this board's I2C pins
    const i2cBoardPins = this.#emulator.i2cBusPins
    const boardI2cNetIds = new Set<string>()
    for (const bp of i2cBoardPins) {
      const net = this.#lastSolved.getPinNet(this.#boardId, bp)
      if (net) boardI2cNetIds.add(net.id)
    }

    for (const entry of this.#managed) {
      const slave = entry.instance.i2c
      if (slave) {
        // A part that answers reads (Pi HAT): on the bus when any of its I2C pins is on the board's I2C nets.
        const onBus = entry.manifest.pins.some((p) => {
          if (p.type !== 'i2c') return false
          const net = this.#lastSolved.getPinNet(entry.part.id, p.id)
          return net !== undefined && boardI2cNetIds.has(net.id)
        })
        if (!onBus) continue
        for (const address of slave.addresses) {
          const offI2c = this.#emulator.registerI2cDevice(address, {
            onWrite: (data, timeNs) => slave.write(address, data, timeNs),
            onRead: (timeNs) => slave.read(address, timeNs),
          })
          this.#unsubscribers.push(offI2c)
        }
        continue
      }
      if (entry.i2cAddress === null) continue
      const sdaNet = this.#lastSolved.getPinNet(entry.part.id, 'SDA')
      const sclNet = this.#lastSolved.getPinNet(entry.part.id, 'SCL')
      if (sdaNet && sclNet && boardI2cNetIds.has(sdaNet.id) && boardI2cNetIds.has(sclNet.id)) {
        const offI2c = this.#emulator.registerI2cDevice(entry.i2cAddress, {})
        this.#unsubscribers.push(offI2c)
      }
    }
  }

  /** Parts on the SPI bus: all four wires must reach a pin of this board. */
  #attachSpiParts(): void {
    for (const entry of this.#managed) {
      const spi = entry.instance.spi
      if (!spi) continue
      const boardPin = (pinId: string) =>
        this.#partPinToBoardPins.get(makePinKey(entry.part.id, pinId))?.[0]
      const csPin = boardPin(spi.pins.cs)
      const sck = boardPin(spi.pins.sck)
      const mosi = boardPin(spi.pins.mosi)
      const miso = boardPin(spi.pins.miso)
      if (!csPin || !sck || !mosi || !miso) continue
      const idleNs = spi.idleNs?.bind(spi)
      this.#unsubscribers.push(
        this.#emulator.registerSpiSlave({
          csPin,
          bus: { sck, mosi, miso },
          select: () => spi.select(),
          deselect: () => spi.deselect(),
          transfer: (byte, timeNs) => spi.transfer(byte, timeNs),
          ...(idleNs ? { idleNs } : {}),
        }),
      )
    }
  }

  #schedulePartPinPulse(partInstanceId: string, pinId: string, atNs: bigint, level: boolean): void {
    const boardPins = this.#partPinToBoardPins.get(makePinKey(partInstanceId, pinId)) ?? []
    for (const bp of boardPins) {
      this.#emulator.schedulePinChange(bp, atNs, level)
    }
  }

  #syncBoardPinSnapshot(): void {
    // Pin states only change through a GPIO write, which bumps the emulator's pin version.
    const version = this.#emulator.pinStateVersion
    if (version === this.#syncedPinVersion) return
    this.#syncedPinVersion = version
    const all = this.#emulator.getAllPinStates()
    for (const [pinId, mode] of Object.entries(all)) {
      if (this.#boardPinModes.get(pinId) !== mode) this.#boardKey = null
      this.#boardPinModes.set(pinId, mode)
    }
  }

  /** Manifest pin ids of the board that the emulator treats as the same pin (cached). */
  #boardAliases(canonical: string): readonly string[] {
    let list: readonly string[] | undefined = this.#aliasCache.get(canonical)
    if (!list) {
      const found: string[] = []
      const boardPart = this.#parts.find((p) => p.id === this.#boardId)
      const manifest = boardPart ? this.#catalog.get(boardPart.partId) : undefined
      for (const pin of manifest?.pins ?? []) {
        if (pin.id !== canonical && this.#emulator.resolvePinAlias(pin.id) === canonical) {
          found.push(pin.id)
        }
      }
      list = found
      this.#aliasCache.set(canonical, list)
    }
    return list
  }

  #solving = false

  #solveAndIndex(): void {
    // Pushing a logic IC output into the board can raise a pin event; do not solve inside a solve.
    if (this.#solving) return
    this.#solving = true
    try {
      this.#solveAndIndexNow()
    } finally {
      this.#solving = false
    }
    this.#pushLogicOutputs()
  }

  /** Gate and shift-register outputs reach the board's input pins (an Arduino reading a gate). */
  #pushLogicOutputs(): void {
    const logic = this.#logic
    if (!logic) return
    for (const snap of logic.snapshots()) {
      for (const [pinId, level] of Object.entries(snap.outputs)) {
        if (level === 'off') continue
        const key = makePinKey(snap.partInstanceId, pinId)
        const high = level === 'high'
        for (const bp of this.#partPinToBoardPins.get(key) ?? []) {
          const memo = `${key}|${bp}`
          if (this.#logicPushed.get(memo) === high) continue
          this.#logicPushed.set(memo, high)
          this.#emulator.setPin(bp, high)
        }
      }
    }
  }

  #solveAndIndexNow(): void {
    const user = this.#userInputs?.()
    // Closed control contacts are part of the key through `user.version`.
    const contacts: PinContact[] = [...this.#baseContacts, ...(user?.controlContacts ?? [])]
    const pinDrivers: PinDriveInput[] = []

    for (const [pinId, mode] of this.#boardPinModes) {
      const pwmDuty = this.#boardPwm.get(pinId)?.duty
      pinDrivers.push({ partInstanceId: this.#boardId, pinId, mode, pwmDuty })
      // The part's own pin names for it (an ESP8266's `GPIO5` is the part's `D1`): the circuit is
      // wired to those, so the drive has to be there too.
      for (const alias of this.#boardAliases(pinId)) {
        pinDrivers.push({ partInstanceId: this.#boardId, pinId: alias, mode, pwmDuty })
      }
    }

    const boardDriverCount = pinDrivers.length
    for (const entry of this.#managed) {
      for (const b of entry.lastBridges) contacts.push(b)
      for (const d of entry.lastPinDrives) pinDrivers.push(d)
    }
    const logic = this.#logic

    // Same key as before (all drivers, then '#', then dynamic contacts); the board pins' part is
    // cached because it only changes with a board pin mode.
    let boardKey = this.#boardKey
    if (boardKey === null) {
      boardKey = ''
      for (const [pinId, mode] of this.#boardPinModes)
        boardKey += `${this.#boardId}|${pinId}|${mode}|${this.#boardPwm.get(pinId)?.duty ?? ''};`
      this.#boardKey = boardKey
    }
    let key = `${user?.version ?? 0}~${boardKey}`
    for (let i = boardDriverCount; i < pinDrivers.length; i++) {
      const d = pinDrivers[i]!
      key += `${d.partInstanceId}|${d.pinId}|${d.mode}|${d.voltage ?? ''}|${d.pwmDuty ?? ''};`
    }
    key += '#'
    for (let i = this.#baseContacts.length; i < contacts.length; i++) {
      const c = contacts[i]!
      key += `${c.from.partInstanceId}|${c.from.pinId}|${c.to.partInstanceId}|${c.to.pinId};`
    }
    // Logic ICs have state in time: also solve when a pending output change has come due, and when
    // the chips' own outputs changed since the last solve.
    if (logic) key += `@${logic.driveKey()}`
    if (key === this.#lastSolveKey && !(logic && logic.hasDueEvents(this.#nowNs))) return
    this.#lastSolveKey = key

    const solveWith = (extra: PinDriveInput[]): NetSolverResult =>
      solveCircuit({
        parts: this.#parts,
        wires: this.#wires,
        contacts,
        catalog: this.#catalog,
        pinDrivers: extra.length > 0 ? [...pinDrivers, ...extra] : pinDrivers,
        pressedButtons: user?.pressedButtons,
        potRatios: user?.potRatios,
        benchSupplies: user?.benchSupplies,
        switchPositions: user?.switchPositions,
        dipStates: user?.dipStates,
        pressedKeypadKeys: user?.pressedKeypadKeys,
        touchedParts: user?.touchedParts,
      })
    if (logic) {
      const before = logic.driveKey()
      this.#lastSolved = logic.settle(this.#nowNs, solveWith)
      if (logic.driveKey() !== before) this.#dynamicVersion++
      this.#lastSolveKey = key.slice(0, key.lastIndexOf('@')) + `@${logic.driveKey()}`
    } else {
      this.#lastSolved = solveWith([])
    }

    // Rebuild fast boardPin <-> partPin lookup maps from solved nets
    this.#boardPinToPartPins.clear()
    this.#partPinToBoardPins.clear()
    this.#partPinToAdcChannels.clear()

    for (const net of this.#lastSolved.nets) {
      const boardPins: string[] = []
      const partPins: Array<{ partInstanceId: string; pinId: string }> = []

      for (const ref of net.pins) {
        if (ref.partInstanceId === this.#boardId) {
          boardPins.push(ref.pinId)
        } else if (this.#managedById.has(ref.partInstanceId) || logic?.has(ref.partInstanceId)) {
          partPins.push({ partInstanceId: ref.partInstanceId, pinId: ref.pinId })
        }
      }

      if (boardPins.length === 0 || partPins.length === 0) continue

      // Normalize board pin aliases (e.g. Uno SDA -> A4, SCL -> A5)
      const resolvedBoardPins = new Set<string>()
      for (const bp of boardPins) {
        resolvedBoardPins.add(this.#emulator.resolvePinAlias(bp))
      }

      for (const bp of resolvedBoardPins) {
        let list = this.#boardPinToPartPins.get(bp)
        if (!list) {
          list = []
          this.#boardPinToPartPins.set(bp, list)
        }
        for (const pp of partPins) {
          list.push(pp)
        }
      }

      for (const pp of partPins) {
        const key = makePinKey(pp.partInstanceId, pp.pinId)
        const bpList = [...resolvedBoardPins]
        this.#partPinToBoardPins.set(key, bpList)
        const adcChannels: number[] = []
        for (const bp of bpList) {
          const ch = this.#emulator.getAdcChannelForPin(bp)
          if (ch !== null) adcChannels.push(ch)
        }
        if (adcChannels.length > 0) {
          this.#partPinToAdcChannels.set(key, adcChannels)
        }
      }
    }
    if (this.#buzzers.length > 0) this.#linkBuzzers()
  }

  /** Board pins that drive a part pin, directly or through series resistors, and that resistance. */
  #drivingBoardPins(partId: string, pinId: string): { pins: string[]; resistanceOhm: number } {
    const direct = this.#partPinToBoardPins.get(makePinKey(partId, pinId))
    if (direct && direct.length > 0) return { pins: direct, resistanceOhm: 0 }
    const drive = this.#lastSolved.getPinResistiveDrive(partId, pinId)
    const source = drive ? this.#lastSolved.netById.get(drive.sourceNetId) : undefined
    const pins = (source?.pins ?? [])
      .filter((p) => p.partInstanceId === this.#boardId)
      .map((p) => this.#emulator.resolvePinAlias(p.pinId))
    return { pins: [...new Set(pins)], resistanceOhm: drive?.resistanceOhm ?? 0 }
  }

  /**
   * A tone switches faster than the circuit is solved, so a buzzer cannot read it from the net
   * levels. A pin wired straight to the buzzer already hands over its edges; this finds the pins
   * that reach a buzzer through a series resistor, or that switch it with a transistor on either
   * side (emitter at ground under the buzzer, or at the supply above it).
   */
  #linkBuzzers(): void {
    this.#boardPinToBuzzers.clear()
    this.#buzzerPinToBoardPins.clear()
    if (this.#openCircuit === null && this.#transistors.length > 0) {
      this.#openCircuit = solveCircuit({
        parts: this.#parts,
        wires: this.#wires,
        contacts: this.#baseContacts,
        catalog: this.#catalog,
      })
    }
    for (const entry of this.#buzzers) {
      for (const pinId of ['positive', 'negative']) {
        const key = makePinKey(entry.part.id, pinId)
        const boardPins = new Set<string>()
        if (!this.#partPinToBoardPins.has(key)) {
          for (const bp of this.#drivingBoardPins(entry.part.id, pinId).pins) boardPins.add(bp)
        }
        for (const bp of this.#pinsSwitching(entry.part.id, pinId)) boardPins.add(bp)
        if (boardPins.size === 0) continue
        this.#buzzerPinToBoardPins.set(key, [...boardPins])
        for (const bp of boardPins) {
          const list = this.#boardPinToBuzzers.get(bp) ?? []
          list.push({ entry, pinId })
          this.#boardPinToBuzzers.set(bp, list)
        }
      }
    }
  }

  /** Board pins that turn a transistor on this buzzer terminal on and off. */
  #pinsSwitching(buzzerId: string, pinId: string): string[] {
    const terminalNet = this.#openCircuit?.getPinNet(buzzerId, pinId)
    if (!terminalNet) return []
    const found: string[] = []
    for (const { part, properties } of this.#transistors) {
      const { control, load, common } = TRANSISTOR_PINS[part.partId]!
      if (this.#openCircuit?.getPinNet(part.id, load)?.id !== terminalNet.id) continue
      const commonV = this.#lastSolved.getPinResistiveDrive(part.id, common)?.voltage
      if (commonV === undefined) continue
      if (pinId === 'negative' ? commonV >= 0.5 : commonV < 2) continue
      const { pins, resistanceOhm } = this.#drivingBoardPins(part.id, control)
      const conductsAt = (voltage: number) =>
        transistorConducts(part.partId, properties, { voltage, resistanceOhm, pwmDuty: 1 }, commonV)
      if (conductsAt(0) !== conductsAt(this.#emulator.logicVoltage)) found.push(...pins)
    }
    return found
  }

  /** Pin states of a part from the last solve (cached per solve result; behaviours get them read-only). */
  #buildPartPinStates(entry: ManagedPart): Record<string, PinElectricalState> {
    if (entry.pins !== null && entry.pinsSolved === this.#lastSolved) return entry.pins
    const pins: Record<string, PinElectricalState> = {}
    for (const p of entry.manifest.pins) {
      const net = this.#lastSolved.getPinNet(entry.part.id, p.id)
      if (!net) {
        pins[p.id] = { level: 'floating', digital: null, voltage: null }
        continue
      }
      const pwmDriver = net.drivers.find((d) => typeof d.pwmDuty === 'number')
      // Undriven nets: look through series resistors (transistor base, segment, backlight).
      const drive =
        net.voltage === null || net.level === 'floating'
          ? this.#lastSolved.getPinResistiveDrive(entry.part.id, p.id)
          : null
      let frequencyHz: number | undefined
      if (pwmDriver && this.#boardPwm.size > 0) {
        for (const bp of this.#partPinToBoardPins.get(makePinKey(entry.part.id, p.id)) ?? []) {
          const f = this.#boardPwm.get(bp)?.frequencyHz
          if (f) frequencyHz = f
        }
      }
      let pwmDuty = pwmDriver?.pwmDuty
      for (const bp of this.#buzzerPinToBoardPins.get(makePinKey(entry.part.id, p.id)) ?? []) {
        const pwm = this.#boardPwm.get(bp)
        if (!pwm || pwm.frequencyHz <= 0 || pwm.duty <= 0) continue
        frequencyHz = pwm.frequencyHz
        pwmDuty = pwm.duty
      }
      pins[p.id] = {
        level: net.level,
        digital: net.digitalValue,
        voltage: net.voltage,
        pwmDuty,
        frequencyHz,
        resistive: drive
          ? {
              voltage: drive.voltage,
              resistanceOhm: drive.resistanceOhm,
              pwmDuty: drive.pwmDuty,
            }
          : undefined,
      }
    }
    entry.pins = pins
    entry.pinsSolved = this.#lastSolved
    return pins
  }
}

function drivesEqual(a: readonly PinDriveInput[], b: readonly PinDriveInput[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!
    const y = b[i]!
    if (
      x.partInstanceId !== y.partInstanceId ||
      x.pinId !== y.pinId ||
      x.mode !== y.mode ||
      x.voltage !== y.voltage ||
      x.pwmDuty !== y.pwmDuty
    ) {
      return false
    }
  }
  return true
}

function contactsEqual(a: readonly PinContact[], b: readonly PinContact[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const ca = a[i]!
    const cb = b[i]!
    if (
      ca.from.partInstanceId !== cb.from.partInstanceId ||
      ca.from.pinId !== cb.from.pinId ||
      ca.to.partInstanceId !== cb.to.partInstanceId ||
      ca.to.pinId !== cb.to.pinId
    ) {
      return false
    }
  }
  return true
}
