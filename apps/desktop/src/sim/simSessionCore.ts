import {
  AvrEmulator,
  AvrPartRuntimeBridge,
  createAvrSimDevice,
  EthernetShieldNet,
  ESP32_HAL_PROFILE,
  ESP8266_HAL_PROFILE,
  GuestEmulator,
  NullMcuEmulator,
  type GuestCameraBinding,
  type RealNetLink,
  type RealNetTransport,
  PI_TIER1_PROFILE,
  Rp2040Emulator,
  W5100,
  type AvrCoreLoop,
  type GuestLauncher,
  type McuEmulator,
} from '@cirku/emulators'
import { ScriptHost, type ScriptWorkerLauncher } from './scriptHost'
import { createDefaultBehaviourRegistry, RfidField } from '@cirku/parts/behaviours'
import { mountedDescendants } from '@cirku/parts/mounting'
import { registerCustomPartBehaviours } from '@cirku/parts/custom'
import {
  controlPinPairs,
  controlStartValue,
  initialControlValues,
  MIN_CONTROL_PRESS_NS,
  normaliseControlValue,
  trimmersOf,
  type PartControl,
  type PartControlValue,
  type PartVisualState,
} from '@cirku/parts/sdk'
import { cameraPictureSource, getCameraSensor } from '@cirku/parts/camera'
import type { PartManifest } from '@cirku/parts/types'
import {
  DEFAULT_SLICE_NS,
  HttpMockServer,
  makePinKey,
  MqttBroker,
  isLogicIcPartId,
  NetworkModel,
  RateLimiter,
  SensorCurveRunner,
  SimScheduler,
  CameraFrameHub,
  VirtualSdCard,
  type SensorField,
  solveCircuit,
  type BenchSupplyEvaluation,
  type BenchSupplySettings,
  type NetSolverResult,
  type PinContact,
  type PinDriveInput,
  type PinDriverMode,
  type FireAction,
  type WaterAction,
  type WaterPartInputs,
  FIRE_STEP_NS,
  WATER_STEP_NS,
  type WorldSimulation,
} from '@cirku/sim-core'
import {
  buildWorldSimulationFromProject,
  syncWorldSimulationFromProject,
} from '@/services/worldService'
import { RFID_TAP_NS } from './simTypes'
import type {
  LivePinReading,
  SimBadgeEvent,
  SimBoardLedState,
  SimSessionConfig,
  SimSnapshot,
  SimNetworkState,
  SimPacketRow,
  SimRfidAction,
  SimUartChunk,
  SimWorldInput,
} from './simTypes'

/**
 * The circuit (LEDs, supplies, pin readings, button/pot inputs to the MCUs) is solved every
 * `SOLVE_EVERY_SLICES` slices of simulated time, and right after every user input. Solving on a
 * fixed simulated-time grid (not per rendered frame, as before ADR-031) keeps a run deterministic
 * however the worker's wall-clock ticks fall.
 */
export const SOLVE_EVERY_SLICES = 4

/** Board TX/RX LEDs stay lit this long after a byte (simulated time). */
const UART_LED_PULSE_NS = 60_000_000n

/** Ways a board pin itself sets the level of its net. */
const GPIO_DRIVES: ReadonlySet<string> = new Set(['output_high', 'output_low', 'input_pullup'])

/** At most this many pin badges per snapshot (the store shows the last 4). */
const MAX_BADGES_PER_SNAPSHOT = 8
/** Packet inspector rows kept between two snapshots (older ones are dropped while busy). */
const MAX_PACKETS_PER_SNAPSHOT = 500

type EnvironmentSampleLike = Parameters<SensorCurveRunner['apply']>[1]

export interface SimSessionCoreOptions {
  readonly avrCore?: AvrCoreLoop
  readonly reuseSolve?: boolean
  /** Starts guest boards (ESP32 HAL, Pi) in their own workers (ADR-045). */
  readonly guestLauncher?: GuestLauncher
  /** Starts the locked-down workers that run custom part behaviour scripts (7.9, ADR-071). */
  readonly scriptLauncher?: ScriptWorkerLauncher
  /**
   * Carries real-internet calls out of the simulation (Phase 8, ADR-077): the main thread and the
   * Rust bridge in the app, a local server in tests. Without it every call stays simulated.
   */
  readonly realNetTransport?: RealNetTransport
}

/**
 * Hardware UART pins per board kind: [port, TX pin, RX pin]. A wire from one board's TX to another
 * board's RX carries the bytes (an Uno or a Pico sending readings to an ESP32 or Pi gateway).
 */
const UART_PINS: Readonly<Record<string, readonly (readonly [number, string, string])[]>> = {
  avr: [[0, 'D1', 'D0']],
  rp2040: [
    [0, 'GP0', 'GP1'],
    [1, 'GP4', 'GP5'],
  ],
  'esp32-hal': [
    [0, 'TX0', 'RX0'],
    [2, 'TX2', 'RX2'],
  ],
  'esp8266-hal': [[0, 'TX', 'RX']],
  pi: [[1, 'GPIO14', 'GPIO15']],
}

function uartPinsOf(mcu: string): readonly (readonly [number, string, string])[] {
  return UART_PINS[mcu] ?? UART_PINS.avr!
}

/** Board pins that can be read as inputs (bus pins like a Pi's GPIO2/SDA are GPIOs too). */
const GPIO_PIN_TYPES: ReadonlySet<string> = new Set([
  'digital',
  'analog',
  'i2c',
  'spi',
  'uart',
  'pwm',
])

/** Part id of the Wi-Fi router (an access point in the network model, ADR-042). */
export const WIFI_ROUTER_PART_ID = 'wifi_router'

const GUEST_MCUS = new Set(['esp32-hal', 'esp8266-hal', 'pi'])

/** Part id of the Ethernet shield (a W5100 on the Uno/Mega SPI bus, 9.12, ADR-092). */
export const ETHERNET_SHIELD_PART_ID = 'shield_ethernet'

/** Network side of a session: present when the project has a router or a Wi-Fi guest board. */
export interface SimNetwork {
  readonly net: NetworkModel
  readonly broker: MqttBroker
  readonly http: HttpMockServer
}

interface PinStateRecord {
  partInstanceId: string
  pinId: string
  mode: PinDriverMode
  pwmDuty?: number
}

interface BoardRuntime {
  readonly id: string
  readonly partId: string
  readonly emulator: McuEmulator
  /** The on-board LED lights when its pin is LOW (ESP8266: GPIO2). */
  readonly ledActiveLow?: boolean
  /** Pin of the on-board LED (`D13` on Arduino boards, `GP25` on the Pico). */
  readonly ledPin: string
}

/** Stable text for change detection; typed arrays (OLED frame buffers) become a short hash. */
function stableKey(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (ArrayBuffer.isView(v)) {
      const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength)
      let h = 0x811c9dc5
      for (let i = 0; i < bytes.length; i++) {
        h ^= bytes[i]!
        h = Math.imul(h, 0x01000193)
      }
      return `#${bytes.length}:${(h >>> 0).toString(16)}`
    }
    if (typeof v === 'bigint') return v.toString()
    return v
  })
}

/**
 * Pure, synchronous simulation session: AVR emulators, Part SDK bridges, the world model and
 * the net solver, stepped in deterministic 1 ms slices. Runs inside the simulation Web Worker
 * (ADR-031) and directly in tests. No Vue, DOM or Tauri imports.
 */
export class SimSessionCore {
  readonly scheduler: SimScheduler
  readonly world: WorldSimulation
  /** Network model, built-in MQTT broker and HTTP mock (null when nothing uses the network). */
  readonly network: SimNetwork | null
  /** The run's virtual SD card, shared by every board with a slot (ESP32-CAM `SD_MMC`, 9.3). */
  readonly sdCard = new VirtualSdCard()
  /** Picture routing of every camera of the run (3D scene in lockstep, webcam, file, test pattern; 9.2, 9.6). */
  readonly cameraHub: CameraFrameHub

  readonly #config: SimSessionConfig
  /** The project's RFID cards: one set for every reader and board of the run. */
  readonly #rfid: RfidField
  readonly #catalog: ReadonlyMap<string, PartManifest>
  readonly #boards: BoardRuntime[] = []
  readonly #uartLinks = new Map<string, { emulator: McuEmulator; port: number }[]>()
  #pendingPackets: SimPacketRow[] = []
  /** Display names for network nodes (board / router part names) in the packet inspector. */
  readonly #nodeNames = new Map<string, string>()
  readonly #bridges: AvrPartRuntimeBridge[] = []
  /** Ethernet shields by station id (the shield part's id). */
  readonly #ethernet = new Map<string, EthernetShieldNet>()
  /** Board id each bridge belongs to (`null`: the board-less bridge). */
  readonly #bridgeBoardIds: (string | null)[] = []
  /** Sum of the bridges' `dynamicVersion`s at the last solve (relay / transistor / L298N changes). */
  #bridgeVersionSeen = 0
  /** Bumped when a button, pot or bench supply changes; the bridges solve with the same inputs. */
  #userInputsVersion = 0
  readonly #pinStates = new Map<string, PinStateRecord>()
  readonly #partPinIdCache = new Map<string, readonly string[]>()
  readonly #lastExternalPinSent = new Map<string, boolean>()
  /** Pins of one board joined by a net only that board drives (a closed keypad key), by pin key. */
  readonly #linkedPins = new Map<string, readonly string[]>()
  readonly #lastAdcSent = new Map<string, number>()
  readonly #txPulseUntilNs = new Map<string, bigint>()
  readonly #rxPulseUntilNs = new Map<string, bigint>()
  readonly #scriptHost: ScriptHost | null
  readonly #pendingBadges = new Map<string, SimBadgeEvent>()
  readonly #pendingUart = new Map<string, { bytes: number[]; timesNs: bigint[] }>()
  readonly #lastSectionKeys = new Map<string, string>()

  #pressedButtons: Set<string>
  #potRatios: Record<string, number>
  #benchSupplies: Record<string, Partial<BenchSupplySettings>>
  #switchPositions: Record<string, 0 | 1>
  #dipStates: Record<string, boolean[]>
  #pressedKeypadKeys: Record<string, string[]>
  #touchedParts: Set<string>
  /** What the controls of user-built parts are set to, and the pins they connect (ADR-099). */
  #controls: Record<string, Record<string, PartControlValue>> = {}
  #controlContacts: PinContact[] = []
  /** Simulated time each held button / tapped object went on, by `part|control`. */
  readonly #controlDownNs = new Map<string, bigint>()
  /** Releases waiting for their simulated time (quick clicks, the 1 s of a Tap). */
  readonly #controlReleases = new Map<
    string,
    { partId: string; control: PartControl; atNs: bigint }
  >()
  #irSignal: { seq: number; address: number; command: number } | null = null
  #irSeq = 0
  #solved: NetSolverResult
  /** Bumped on every MCU pin / PWM change and every user input: the solve's inputs changed. */
  #inputsVersion = 0
  /** `#inputsVersion` the current `#solved` was computed from. */
  #solvedVersion = -1
  /** Pin readings built from `#solved` + pin states, reused while neither changed. */
  #pinReadingsCache: {
    solved: NetSolverResult
    version: number
    value: Record<string, Record<string, LivePinReading>>
  } | null = null
  readonly #reuseSolve: boolean
  #sliceCount = 0
  #seq = 0

  /**
   * Options select the reference (pre-optimisation) paths for the identical-output test and the
   * benchmark's A/B mode: `avrCore: 'avr8js'` runs avr8js's stock instruction loop (default
   * `'fast'`); `reuseSolve: false` re-solves the circuit every time even if nothing changed.
   */
  constructor(config: SimSessionConfig, options: SimSessionCoreOptions = {}) {
    this.#reuseSolve = options.reuseSolve ?? true
    // Own copies: onboard potentiometers change part properties while the session runs.
    config = {
      ...config,
      parts: config.parts.map((p) => ({ ...p, properties: { ...p.properties } })),
    }
    this.#config = config
    this.#catalog = new Map(config.manifests.map((m) => [m.id, m]))
    this.#rfid = new RfidField(config.parts, (id) => this.#catalog.get(id)?.properties?.uid)
    this.cameraHub = new CameraFrameHub(config.seed)
    this.#pressedButtons = new Set(config.pressedButtons)
    this.#potRatios = { ...config.potRatios }
    this.#benchSupplies = { ...config.benchSupplies }
    this.#switchPositions = { ...(config.switchPositions ?? {}) }
    this.#dipStates = Object.fromEntries(
      Object.entries(config.dipStates ?? {}).map(([id, arr]) => [id, [...arr]]),
    )
    this.#pressedKeypadKeys = Object.fromEntries(
      Object.entries(config.pressedKeypadKeys ?? {}).map(([id, arr]) => [id, [...arr]]),
    )
    this.#touchedParts = new Set(config.touchedParts ?? [])
    for (const part of config.parts) {
      const controls = this.#catalog.get(part.partId)?.controls
      if (!controls?.length) continue
      this.#controls[part.id] = {
        ...initialControlValues(controls, part.properties),
        ...config.controlValues?.[part.id],
      }
    }
    this.#controlContacts = this.#buildControlContacts()

    // The event log is not needed and would grow without bound in a long run.
    this.scheduler = new SimScheduler({
      seed: config.seed,
      sliceNs: DEFAULT_SLICE_NS,
      busOptions: { recordLog: false },
    })
    this.world = buildWorldSimulationFromProject(config.world, config.seed)
    this.#subscribeBus()

    const registry = createDefaultBehaviourRegistry()
    const scripts = options.scriptLauncher
      ? config.customBehaviours.flatMap((p) =>
          p.meta.behaviour.kind === 'script' && p.behaviourScript
            ? [{ partId: p.manifest.id, script: p.behaviourScript }]
            : [],
        )
      : []
    this.#scriptHost = scripts.length > 0 ? new ScriptHost(scripts, options.scriptLauncher!) : null
    registerCustomPartBehaviours(registry, config.customBehaviours, this.#scriptHost ?? undefined)
    const hasInteractiveParts = config.parts.some(
      (p) => registry.has(p.partId) || isLogicIcPartId(p.partId),
    )
    this.network = this.#buildNetwork(config)
    if (this.network) {
      for (const part of config.parts) this.#nodeNames.set(part.id, part.name || part.id)
      this.network.net.onPacket((e) => {
        if (this.#pendingPackets.length >= MAX_PACKETS_PER_SNAPSHOT) this.#pendingPackets.shift()
        this.#pendingPackets.push({
          seq: e.seq,
          sentNs: e.sentNs,
          deliveredNs: e.deliveredNs,
          from: this.#nodeNames.get(e.from) ?? e.from,
          to: this.#nodeNames.get(e.to) ?? e.to,
          type: e.app,
          summary: e.summary,
          size: e.size,
          retransmits: e.retransmits,
          ...(e.detail ? { detail: e.detail } : {}),
        })
      })
    }

    const realNet: RealNetLink | null =
      config.realNetwork?.enabled && options.realNetTransport && this.network
        ? {
            policy: config.realNetwork,
            transport: options.realNetTransport,
            limiter: new RateLimiter(),
          }
        : null
    this.#sensorCurves = new SensorCurveRunner(config.sensorCurves ?? [], config.seed)
    this.#watchPumps(config)
    this.#runWater()
    this.#runFire()
    for (const board of config.boards) {
      const emulator = createBoardEmulator(board, options, this.network, config, realNet, {
        sdCard: this.sdCard,
        camera: this.#cameraBinding(board, config),
      })
      if (emulator instanceof AvrEmulator && this.network) {
        this.#attachEthernetShields(emulator, board.id, config, this.network, realNet)
      }
      this.scheduler.registerDevice(createAvrSimDevice(emulator, { id: board.id }))
      this.#boards.push({
        id: board.id,
        partId: board.partId,
        emulator,
        ledPin: ledPinOf(board.mcu, board.partId),
        ledActiveLow: board.mcu === 'esp8266-hal',
      })
      const runtime = this.#boards.at(-1)!
      emulator.addPinCycleListener((ev) => this.#followLinkedPins(runtime, ev.pinId, ev.mode))
      if (!hasInteractiveParts) continue
      // Servo, relay, OLED, NeoPixel, buzzer and sensors run cycle-accurately next to the MCU (ADR-024).
      const bridge = new AvrPartRuntimeBridge({
        emulator,
        boardPartInstanceId: board.id,
        parts: config.parts,
        wires: config.wires,
        catalog: this.#catalog,
        contacts: config.contacts,
        world: this.world,
        registry,
        seed: config.seed,
        userInputs: this.#bridgeUserInputs,
        environmentOverride: this.#environmentOverride,
        rfid: this.#rfid,
      })
      this.#addBridge(bridge, board.id)
    }

    // Parts that need no microcontroller (a battery or bench supply with a fan, motor, LED, relay or
    // L298N) still react: they get a bridge on a board that is not there.
    if (config.boards.length === 0 && hasInteractiveParts) {
      this.#addBridge(
        new AvrPartRuntimeBridge({
          emulator: new NullMcuEmulator(),
          boardPartInstanceId: NullMcuEmulator.DEVICE_ID,
          parts: config.parts,
          wires: config.wires,
          catalog: this.#catalog,
          contacts: config.contacts,
          world: this.world,
          registry,
          seed: config.seed,
          userInputs: this.#bridgeUserInputs,
          environmentOverride: this.#environmentOverride,
          rfid: this.#rfid,
        }),
        null,
      )
    }

    this.#solved = this.#solve()
    this.#solvedVersion = this.#inputsVersion
    this.#syncExternalInputsToBoards(this.#solved)
    this.#buildUartLinks(config)
  }

  readonly #bridgeUserInputs = () => ({
    version: this.#userInputsVersion,
    pressedButtons: this.#pressedButtons,
    potRatios: this.#potRatios,
    benchSupplies: this.#benchSupplies,
    switchPositions: this.#switchPositions,
    dipStates: this.#dipStates,
    pressedKeypadKeys: this.#pressedKeypadKeys,
    touchedParts: this.#touchedParts,
    controls: this.#controls,
    controlContacts: this.#controlContacts,
    irSignal: this.#irSignal,
  })

  /** Sensor sliders and curves (Phase 8, 8.4); empty when the project has none. */
  #sensorCurves = new SensorCurveRunner([])
  readonly #environmentOverride = <S extends EnvironmentSampleLike>(
    partInstanceId: string,
    sample: S,
    timeNs: bigint,
  ): S => this.#sensorCurves.apply(partInstanceId, sample, timeNs)

  /** Slider value for a sensor while running; `null` gives it back to its curve or the room. */
  setSensorValue(partInstanceId: string, field: SensorField, value: number | null): void {
    this.#sensorCurves.setManual(partInstanceId, field, value)
    this.#inputsVersion++
  }

  /** Drying-soil curves refill while a pump runs (checked every 100 ms of sim time). */
  /**
   * The camera module a guest board uses (9.1, 9.4, ADR-095/096): an ESP32 HAL board whose part is a
   * camera (the ESP32-CAM), or a Pi with a camera part mounted on its CSI ribbon. Its picture source
   * follows the camera part's `picture_source` property.
   */
  #cameraBinding(
    board: SimSessionConfig['boards'][number],
    config: SimSessionConfig,
  ): GuestCameraBinding | undefined {
    let cameraPartId: string | undefined
    if (board.mcu === 'esp32-hal') {
      if (this.#catalog.get(board.partId)?.camera) cameraPartId = board.id
    } else if (board.mcu === 'pi') {
      cameraPartId = mountedDescendants(config.parts, board.id).find(
        (p) => this.#catalog.get(p.partId)?.camera,
      )?.id
    }
    const part = config.parts.find((p) => p.id === cameraPartId)
    const spec = part ? this.#catalog.get(part.partId)?.camera : undefined
    if (!part || !spec) return undefined
    const source = this.cameraHub.sourceFor(part.id, cameraPictureSource(part.properties ?? {}))
    return {
      source,
      cameraId: part.id,
      modes: getCameraSensor(spec.sensor)?.modes,
      sensorId: spec.sensor,
    }
  }

  /** Camera of a board (frame log for the Camera panel and tests), or `null`. */
  cameraOf(boardId: string) {
    const board = this.#boards.find((b) => b.id === boardId)
    return board?.emulator instanceof GuestEmulator ? board.emulator.camera : null
  }

  #watchPumps(config: SimSessionConfig): void {
    const curves = config.sensorCurves ?? []
    if (!curves.some((c) => c.curve.kind === 'dryingSoil')) return
    const pumps = config.parts
      .filter((p) => p.partId === 'pump_mini' && !this.world.water.hasHose(p.id))
      .map((p) => p.id)
    if (pumps.length === 0) return
    let slices = 0
    this.scheduler.registerAfterSliceHook({
      id: 'sensor-curves-pumps',
      onAfterSlice: (ctx) => {
        if (++slices % 100 !== 0) return
        let running = false
        for (const bridge of this.#bridges) {
          const visuals = bridge.getAllVisualStates() as Record<string, { speed?: unknown }>
          if (pumps.some((id) => Number(visuals[id]?.speed ?? 0) > 0.2)) running = true
        }
        this.#sensorCurves.setWatering(running, ctx.endNs)
      },
    })
  }

  /** Tanks, hoses, rain and leaks move on in steps of 10 ms of simulated time (ADR-104). */
  #runWater(): void {
    const visualOf = (partId: string) => {
      // The board that drives the part shows the largest value; the others see it idle.
      return this.#bridges.map((b) => b.getVisualState(partId))
    }
    const inputs: WaterPartInputs = {
      pumpSpeed: (id) =>
        Math.max(0, ...visualOf(id).map((v) => (v?.kind === 'motor' ? v.speed : 0))),
      valveOpening: (id) =>
        Math.max(0, ...visualOf(id).map((v) => (v?.kind === 'solenoid' ? v.position : 0))),
    }
    const dtS = Number(WATER_STEP_NS) / 1e9
    const everySlices = Number(WATER_STEP_NS / DEFAULT_SLICE_NS)
    let slices = 0
    this.scheduler.registerAfterSliceHook({
      id: 'water',
      onAfterSlice: () => {
        if (++slices % everySlices === 0) this.world.water.step(dtS, inputs)
      },
    })
  }

  /** Fire, smoke and what catches fire move on in steps of 50 ms of simulated time (ADR-106). */
  #runFire(): void {
    const dtS = Number(FIRE_STEP_NS) / 1e9
    const everySlices = Number(FIRE_STEP_NS / DEFAULT_SLICE_NS)
    let slices = 0
    this.scheduler.registerAfterSliceHook({
      id: 'z-fire', // after the water of the same moment
      onAfterSlice: () => {
        if (++slices % everySlices === 0) this.world.stepFire(dtS)
      },
    })
  }

  /** A button of a fire or a burnable thing in the World panel. */
  fireAction(itemId: string, action: FireAction): boolean {
    return this.world.fire.act(itemId, action)
  }

  /** A button of a tank, pot or tap in the World panel. */
  waterAction(itemId: string, action: WaterAction): boolean {
    return this.world.water.act(itemId, action)
  }

  #addBridge(bridge: AvrPartRuntimeBridge, boardId: string | null): void {
    this.#bridges.push(bridge)
    this.#bridgeBoardIds.push(boardId)
    this.scheduler.registerAfterSliceHook({
      id: `part-bridge-${boardId ?? 'none'}`,
      onAfterSlice: (ctx) => {
        bridge.afterSlice(ctx.endNs, ctx.durationNs)
        // A relay, transistor or L298N changed what it connects or drives: the session's own solve
        // (LEDs, pin readings, ADC feed) must include it too.
        let version = 0
        for (const b of this.#bridges) version += b.dynamicVersion
        if (version !== this.#bridgeVersionSeen) {
          this.#bridgeVersionSeen = version
          this.#inputsVersion++
        }
      },
    })
  }

  /** Board-to-board serial wires, from the first solve's nets (wiring is fixed while running). */
  #buildUartLinks(config: SimSessionConfig): void {
    const net = (boardId: string, pin: string) =>
      this.#solved.pinToNetId.get(makePinKey(boardId, pin))
    // The RX pin may also sit one series resistor away from the TX net: a 5 V TX into a 3.3 V RX
    // goes through a voltage divider (TX - R1 - RX - R2 - GND), as on real hardware.
    const resistors = config.parts.filter((p) => p.partId === 'resistor')
    const reachable = (txNet: string): Set<string> => {
      const nets = new Set([txNet])
      for (const r of resistors) {
        const a = net(r.id, '1')
        const b = net(r.id, '2')
        if (a === txNet && b) nets.add(b)
        if (b === txNet && a) nets.add(a)
      }
      return nets
    }
    for (const from of config.boards) {
      for (const [port, tx] of uartPinsOf(from.mcu)) {
        const txNet = net(from.id, tx)
        if (!txNet) continue
        const txNets = reachable(txNet)
        for (const to of this.#boards) {
          if (to.id === from.id) continue
          const toMcu = config.boards.find((b) => b.id === to.id)?.mcu ?? ''
          for (const [toPort, , rx] of uartPinsOf(toMcu)) {
            const rxNet = net(to.id, rx)
            if (!rxNet || !txNets.has(rxNet)) continue
            const key = `${from.id}:${port}`
            const list = this.#uartLinks.get(key) ?? []
            list.push({ emulator: to.emulator, port: toPort })
            this.#uartLinks.set(key, list)
          }
        }
      }
    }
  }

  get nowNs(): bigint {
    return this.scheduler.nowNs
  }

  /** Advance `count` 1 ms slices, solving the circuit on the fixed grid. */
  stepSlices(count: number): void {
    for (let i = 0; i < count; i++) {
      if (this.#controlReleases.size > 0) this.#releaseDueControls()
      this.scheduler.stepSliceSync(DEFAULT_SLICE_NS)
      this.#sliceCount++
      if (this.#sliceCount % SOLVE_EVERY_SLICES === 0) this.recompute()
    }
  }

  /**
   * Solve the circuit now and feed external levels (buttons, pots, dividers) to the MCU inputs.
   * `solveCircuit` is a pure function of the pin drivers and user inputs, so when none of them
   * changed since the last solve the previous result is kept (same result, and feeding it to the
   * boards again would send nothing new).
   */
  recompute(): void {
    if (this.#reuseSolve && this.#solvedVersion === this.#inputsVersion) return
    this.#solvedVersion = this.#inputsVersion
    this.#solved = this.#solve()
    this.#syncExternalInputsToBoards(this.#solved)
  }

  setButtonPressed(partInstanceId: string, pressed: boolean): void {
    this.#inputsVersion++
    this.#userInputsVersion++
    if (pressed) this.#pressedButtons.add(partInstanceId)
    else this.#pressedButtons.delete(partInstanceId)
    this.recompute()
  }

  setPotRatio(partInstanceId: string, ratio: number): void {
    this.#inputsVersion++
    this.#userInputsVersion++
    this.#potRatios = { ...this.#potRatios, [partInstanceId]: ratio }
    this.recompute()
  }

  /**
   * Turn an onboard potentiometer (`trimmers.ts`). Only those properties change while running;
   * returns `false` for any other one.
   */
  setTrimmer(partInstanceId: string, property: string, value: number): boolean {
    const part = this.#config.parts.find((p) => p.id === partInstanceId)
    if (!part || !Number.isFinite(value)) return false
    const trimmer = trimmersOf(part.partId, this.#catalog.get(part.partId)).find(
      (t) => t.property === property,
    )
    if (!trimmer) return false
    const next = Math.min(trimmer.max, Math.max(trimmer.min, value))
    part.properties[property] = next
    for (const bridge of this.#bridges) bridge.setPartProperty(partInstanceId, property, next)
    this.#inputsVersion++
    this.#userInputsVersion++
    this.recompute()
    return true
  }

  setBenchSupply(partInstanceId: string, settings: Partial<BenchSupplySettings>): void {
    this.#inputsVersion++
    this.#userInputsVersion++
    this.#benchSupplies = { ...this.#benchSupplies, [partInstanceId]: settings }
    this.recompute()
  }

  setSwitchPosition(partInstanceId: string, position: 0 | 1): void {
    this.#inputsVersion++
    this.#userInputsVersion++
    this.#switchPositions = { ...this.#switchPositions, [partInstanceId]: position }
    this.recompute()
  }

  setDipSwitch(partInstanceId: string, index: number, on: boolean): void {
    if (index < 0 || index > 15) return
    const prev = this.#dipStates[partInstanceId] ?? [false, false, false, false]
    const next = [...prev]
    while (next.length <= index) next.push(false)
    next[index] = on
    this.#inputsVersion++
    this.#userInputsVersion++
    this.#dipStates = { ...this.#dipStates, [partInstanceId]: next }
    this.recompute()
  }

  setKeypadKeyPressed(partInstanceId: string, key: string, pressed: boolean): void {
    const prev = this.#pressedKeypadKeys[partInstanceId] ?? []
    const set = new Set(prev)
    if (pressed) set.add(key)
    else set.delete(key)
    this.#inputsVersion++
    this.#userInputsVersion++
    this.#pressedKeypadKeys = { ...this.#pressedKeypadKeys, [partInstanceId]: [...set] }
    // The RST key of the LCD keypad shield is the board's reset line: it restarts the host board.
    if (key === 'RST' && pressed) this.#resetHostBoard(partInstanceId)
    this.recompute()
  }

  /** Restart the board a shield sits on (through any shields stacked between them): its sketch begins again. */
  #resetHostBoard(shieldId: string): void {
    let part = this.#config.parts.find((p) => p.id === shieldId)
    for (let hops = 0; part?.mount && hops < 8; hops++) {
      const hostId = part.mount.hostId
      const board = this.#boards.find((b) => b.id === hostId)
      if (board) {
        board.emulator.reset()
        return
      }
      part = this.#config.parts.find((p) => p.id === hostId)
    }
  }

  setTouchActive(partInstanceId: string, active: boolean): void {
    this.#inputsVersion++
    this.#userInputsVersion++
    if (active) this.#touchedParts.add(partInstanceId)
    else this.#touchedParts.delete(partInstanceId)
    this.recompute()
  }

  /**
   * Work a control of a user-built part (Custom Controls v1). A button or a tapped object stays on
   * for at least `MIN_CONTROL_PRESS_NS` of simulated time, so a click that is shorter than a script
   * step or a sketch's poll still counts. `holdMs` lets go by itself after that much simulated time.
   * Returns `false` when the part has no such control or the value does not fit it.
   */
  setControl(
    partInstanceId: string,
    controlId: string,
    value: PartControlValue,
    holdMs?: number,
  ): boolean {
    const control = this.#controlOf(partInstanceId, controlId)
    const next = control ? normaliseControlValue(control, value) : undefined
    if (!control || next === undefined) return false
    if (control.kind !== 'button' && control.kind !== 'tap') {
      this.#applyControl(partInstanceId, controlId, next)
      return true
    }
    const key = `${partInstanceId}|${controlId}`
    if (next === controlStartValue(control)) {
      const down = this.#controlDownNs.get(key)
      if (down === undefined) return true
      const atNs = down + MIN_CONTROL_PRESS_NS
      if (atNs > this.nowNs) {
        this.#controlReleases.set(key, { partId: partInstanceId, control, atNs })
        return true
      }
      this.#releaseControl(key, partInstanceId, control)
      return true
    }
    this.#controlDownNs.set(key, this.nowNs)
    this.#controlReleases.delete(key)
    if (holdMs !== undefined) {
      const holdNs = BigInt(Math.max(0, Math.round(holdMs))) * 1_000_000n
      this.#controlReleases.set(key, {
        partId: partInstanceId,
        control,
        atNs: this.nowNs + (holdNs > MIN_CONTROL_PRESS_NS ? holdNs : MIN_CONTROL_PRESS_NS),
      })
    }
    this.#applyControl(partInstanceId, controlId, next)
    return true
  }

  #controlOf(partInstanceId: string, controlId: string): PartControl | undefined {
    const part = this.#config.parts.find((p) => p.id === partInstanceId)
    const controls = part ? this.#catalog.get(part.partId)?.controls : undefined
    return controls?.find((c) => c.id === controlId)
  }

  #applyControl(partInstanceId: string, controlId: string, value: PartControlValue): void {
    this.#controls = {
      ...this.#controls,
      [partInstanceId]: { ...this.#controls[partInstanceId], [controlId]: value },
    }
    this.#controlContacts = this.#buildControlContacts()
    this.#inputsVersion++
    this.#userInputsVersion++
    this.recompute()
  }

  #releaseControl(key: string, partInstanceId: string, control: PartControl): void {
    this.#controlDownNs.delete(key)
    this.#controlReleases.delete(key)
    this.#applyControl(partInstanceId, control.id, controlStartValue(control))
  }

  #releaseDueControls(): void {
    for (const [key, r] of [...this.#controlReleases]) {
      if (r.atNs <= this.nowNs) this.#releaseControl(key, r.partId, r.control)
    }
  }

  #buildControlContacts(): PinContact[] {
    const out: PinContact[] = []
    for (const part of this.#config.parts) {
      const controls = this.#catalog.get(part.partId)?.controls
      if (!controls) continue
      for (const [a, b] of controlPinPairs(controls, this.#controls[part.id] ?? {})) {
        out.push({
          from: { partInstanceId: part.id, pinId: a },
          to: { partInstanceId: part.id, pinId: b },
        })
      }
    }
    return out
  }

  /** Bring an RFID card to a reader or take it away. False when there is no such card. */
  setRfidCard(cardId: string, action: SimRfidAction): boolean {
    if (!this.#rfid.getCard(cardId)) return false
    switch (action.kind) {
      case 'tap':
        this.#rfid.hold(cardId, action.readerId, this.nowNs + RFID_TAP_NS)
        break
      case 'hold':
        this.#rfid.hold(cardId, action.readerId, null)
        break
      case 'release':
        this.#rfid.release(cardId)
        break
      case 'move':
        this.#rfid.move(cardId, action.position)
        break
    }
    return true
  }

  triggerIrKey(address: number, command: number): void {
    this.#irSeq++
    this.#irSignal = { seq: this.#irSeq, address: address & 0xff, command: command & 0xff }
    this.#userInputsVersion++
  }

  sendUart(boardId: string, bytes: readonly number[]): boolean {
    const board = this.#boards.find((b) => b.id === boardId)
    if (!board) return false
    for (const byte of bytes) board.emulator.sendUart(byte & 0xff)
    this.#rxPulseUntilNs.set(boardId, this.nowNs + UART_LED_PULSE_NS)
    this.#inputsVersion++
    this.recompute()
    return true
  }

  /** Live environment / zone / day-night / person / room edits while running. */
  syncWorld(input: SimWorldInput): void {
    // The change happens at the time the user saw, so both copies of the world stay in step.
    const atNs = input.atNs === undefined ? this.nowNs : BigInt(input.atNs)
    syncWorldSimulationFromProject(this.world, input, atNs)
    // Walls and objects of the room weaken the Wi-Fi signal (5.7).
    this.network?.net.setObstacles(this.world.listObstacles())
  }

  /** NETWORK panel "Publish…" form and dashboard switches. */
  mqttPublish(topic: string, payload: string, qos: 0 | 1 = 0, retain = false): boolean {
    if (!this.network || !topic) return false
    this.network.broker.publish(topic, payload, qos, retain)
    return true
  }

  /** The board inspector's Disconnect switch (5.7). */
  setStationLinkCut(boardId: string, cut: boolean): boolean {
    const net = this.network?.net
    if (!net || !net.stations().some((s) => s.id === boardId)) return false
    net.setStationLinkCut(boardId, cut)
    return true
  }

  /** Router outage: `startNs` null = now (5.7). */
  scheduleRouterOutage(routerId: string, startNs: bigint | null, durationNs: bigint): boolean {
    const net = this.network?.net
    if (!net || !net.accessPoints().some((a) => a.id === routerId)) return false
    net.scheduleOutage(routerId, startNs ?? this.nowNs, durationNs)
    return true
  }

  /** Turn a router back on (cancels its outages). */
  setRouterEnabled(routerId: string, enabled: boolean): boolean {
    const net = this.network?.net
    if (!net || !net.accessPoints().some((a) => a.id === routerId)) return false
    net.cancelOutages(routerId)
    net.setAccessPointEnabled(routerId, enabled)
    return true
  }

  #networkState(): SimNetworkState | undefined {
    if (!this.network) return undefined
    const { net, broker } = this.network
    const stations = net.stations()
    const outages = net.outages()
    const decoder = new TextDecoder()
    return {
      routers: net.accessPoints().map((ap) => {
        const o = outages.find((x) => x.apId === ap.id) ?? null
        return {
          id: ap.id,
          ssid: ap.ssid,
          enabled: ap.enabled !== false,
          connected: stations.filter((s) => s.apId === ap.id && s.status === 'connected').length,
          outage: o ? { startNs: o.startNs, endNs: o.endNs, active: o.active } : null,
        }
      }),
      stations: stations.map((st) => ({
        id: st.id,
        status: st.status,
        routerId: st.apId,
        ssid: st.ssid,
        ip: st.ip,
        rssiDbm: st.rssiDbm === null ? null : Math.round(st.rssiDbm),
        packetsIn: st.packetsIn,
        packetsOut: st.packetsOut,
        linkCut: net.isStationLinkCut(st.id),
        ...(st.wired ? { wired: true, mac: this.#ethernet.get(st.id)?.mac ?? null } : {}),
      })),
      topics: broker.topics().map((t) => ({
        topic: t.topic,
        payload: decoder.decode(t.payload.subarray(0, 512)),
        retained: t.retained,
        atNs: t.atNs,
        count: t.count,
      })),
      clients: broker.connectedClients(),
    }
  }

  /**
   * Build the next snapshot from the last solve. Unchanged sections are left out; new badges and
   * serial bytes are drained.
   */
  takeSnapshot(extra: { realTimeRatio?: number; error?: string } = {}): SimSnapshot {
    const nowNs = this.nowNs
    const solved = this.#solved

    const leds: Record<string, number> = {}
    for (const led of solved.leds) leds[led.partInstanceId] = led.lit ? led.brightness : 0

    const visuals: Record<string, PartVisualState> = {}
    for (const bridge of this.#bridges) {
      for (const [id, visual] of Object.entries(bridge.getAllVisualStates())) {
        // Every board's bridge steps every part, but only the board that drives a buzzer hears it.
        const seen = visuals[id]
        if (visual.kind === 'buzzer' && seen?.kind === 'buzzer' && seen.active) continue
        visuals[id] = visual
      }
    }

    const supplies: Record<string, BenchSupplyEvaluation> = {}
    for (const supply of solved.supplies) supplies[supply.partInstanceId] = supply

    const boardLeds: Record<string, SimBoardLedState> = {}
    for (const board of this.#boards) {
      const d13 = this.#pinStates.get(makePinKey(board.id, board.ledPin))
      let l13 = 0
      if (d13) {
        if (typeof d13.pwmDuty === 'number') l13 = d13.pwmDuty
        else if (d13.mode === 'output_high') l13 = 1
        // Active LOW: lit while the pin is driven low (an input or floating pin leaves it off).
        if (board.ledActiveLow) {
          if (typeof d13.pwmDuty === 'number') l13 = 1 - d13.pwmDuty
          else l13 = d13.mode === 'output_low' ? 1 : 0
        }
      }
      boardLeds[board.id] = {
        power: true,
        l13,
        tx: nowNs < (this.#txPulseUntilNs.get(board.id) ?? 0n),
        rx: nowNs < (this.#rxPulseUntilNs.get(board.id) ?? 0n),
      }
    }

    const uart: SimUartChunk[] = []
    for (const [boardId, chunk] of this.#pendingUart) {
      uart.push({ boardId, bytes: chunk.bytes, timesNs: chunk.timesNs })
    }
    this.#pendingUart.clear()
    const badges = [...this.#pendingBadges.values()].slice(-MAX_BADGES_PER_SNAPSHOT)
    this.#pendingBadges.clear()
    const packets = this.#pendingPackets
    this.#pendingPackets = []

    return {
      seq: ++this.#seq,
      simTimeNs: nowNs,
      realTimeRatio: extra.realTimeRatio,
      leds: this.#ifChanged('leds', leds),
      visuals: this.#ifChanged('visuals', visuals),
      supplies: this.#ifChanged('supplies', supplies),
      boardLeds: this.#ifChanged('boardLeds', boardLeds),
      pinReadings: this.#pinReadingsIfChanged(solved),
      badges,
      uart,
      network: this.#ifChanged('network', this.#networkState()),
      water: this.world.water.isEmpty
        ? undefined
        : this.#ifChanged('water', this.world.water.state()),
      fire: this.world.fire.isEmpty ? undefined : this.#ifChanged('fire', this.world.fire.state()),
      packets: packets.length > 0 ? packets : undefined,
      error: extra.error,
    }
  }

  /** Start every guest board (ESP32 HAL, Pi) and wait until each has booted; see `GuestEmulator.boot`. */
  async bootGuests(): Promise<void> {
    await Promise.all([
      this.#scriptHost?.boot(),
      ...this.#boards.map((b) => (b.emulator instanceof GuestEmulator ? b.emulator.boot() : null)),
    ])
  }

  /** An Ethernet shield mounted (directly or in a stack) on an Uno/Mega: W5100 on its SPI bus. */
  #attachEthernetShields(
    emulator: AvrEmulator,
    boardId: string,
    config: SimSessionConfig,
    network: SimNetwork,
    realNet: RealNetLink | null,
  ): void {
    const shields = mountedDescendants(config.parts, boardId).filter(
      (p) => p.partId === ETHERNET_SHIELD_PART_ID,
    )
    // One W5100 per board is all the SPI chip select (D10) allows; extra shields are a Problem.
    const shield = shields[0]
    if (!shield) return
    const chip = new W5100()
    network.net.addStation({
      id: shield.id,
      position: shield.transform.position as [number, number, number],
      wired: true,
    })
    const net = new EthernetShieldNet({
      net: network.net,
      stationId: shield.id,
      chip,
      real: realNet ?? undefined,
    })
    this.#ethernet.set(shield.id, net)
    emulator.registerSpiSlave({
      csPin: 'D10',
      select: () => chip.select(),
      deselect: () => chip.deselect(),
      transfer: (byte) => chip.transfer(byte),
      reset: () => {
        net.dispose()
        chip.reset()
      },
    })
  }

  dispose(): void {
    for (const shield of this.#ethernet.values()) shield.dispose()
    this.#ethernet.clear()
    this.#scriptHost?.dispose()
    for (const bridge of this.#bridges) bridge.dispose()
    this.#bridges.length = 0
    for (const board of this.#boards) {
      if (board.emulator instanceof GuestEmulator) board.emulator.dispose()
    }
  }

  /**
   * Routers become access points at their place in the room; walls and doors of the world block
   * the signal (ADR-042). The broker and the HTTP mock are always there once a network exists.
   */
  #buildNetwork(config: SimSessionConfig): SimNetwork | null {
    const routers = config.parts.filter((p) => p.partId === WIFI_ROUTER_PART_ID)
    const guests = config.boards.some((b) => GUEST_MCUS.has(b.mcu))
    const ethernet = config.parts.some((p) => p.partId === ETHERNET_SHIELD_PART_ID)
    if (routers.length === 0 && !guests && !ethernet) return null
    const net = new NetworkModel({ seed: config.seed, obstacles: this.world.listObstacles() })
    const broker = new MqttBroker(net)
    const http = new HttpMockServer(net)
    for (const router of routers) {
      const props = router.properties as Record<string, unknown>
      net.upsertAccessPoint({
        id: router.id,
        ssid: typeof props.ssid === 'string' && props.ssid ? props.ssid : 'Cirku',
        password: typeof props.password === 'string' ? props.password : '',
        channel: typeof props.channel === 'number' ? props.channel : undefined,
        txPowerDbm: typeof props.tx_power_dbm === 'number' ? props.tx_power_dbm : undefined,
        enabled: props.enabled !== false,
        position: router.transform.position as [number, number, number],
      })
    }
    this.scheduler.registerDevice(net)
    this.scheduler.registerDevice(broker)
    return { net, broker, http }
  }

  /** Pin readings only change when the solve or the MCU pin states do; skip rebuilding otherwise. */
  #pinReadingsIfChanged(
    solved: NetSolverResult,
  ): Record<string, Record<string, LivePinReading>> | undefined {
    const cache = this.#pinReadingsCache
    if (
      this.#reuseSolve &&
      cache &&
      cache.solved === solved &&
      cache.version === this.#inputsVersion
    ) {
      return undefined
    }
    const value = this.#buildLivePinReadings(solved)
    this.#pinReadingsCache = { solved, version: this.#inputsVersion, value }
    return this.#ifChanged('pinReadings', value)
  }

  #ifChanged<T>(section: string, value: T): T | undefined {
    const key = stableKey(value)
    if (this.#lastSectionKeys.get(section) === key) return undefined
    this.#lastSectionKeys.set(section, key)
    return value
  }

  #pushBadge(badge: SimBadgeEvent) {
    const id = `${badge.partInstanceId}:${badge.pinId}`
    this.#pendingBadges.delete(id)
    this.#pendingBadges.set(id, badge)
  }

  /**
   * Pin ids a board's canonical pin goes by on its part: the canonical id itself plus every part
   * pin that aliases it (an ESP8266's `GPIO2` is the part's `D4`, `IO2` and `LED_BUILTIN`).
   */
  #partPinIds(boardId: string, canonical: string): readonly string[] {
    const cacheKey = makePinKey(boardId, canonical)
    const cached = this.#partPinIdCache.get(cacheKey)
    if (cached) return cached
    const board = this.#boards.find((b) => b.id === boardId)
    const ids = [canonical]
    for (const pin of (board && this.#catalog.get(board.partId)?.pins) ?? []) {
      if (pin.id !== canonical && board!.emulator.resolvePinAlias(pin.id) === canonical) {
        ids.push(pin.id)
      }
    }
    this.#partPinIdCache.set(cacheKey, ids)
    return ids
  }

  #subscribeBus() {
    const bus = this.scheduler.bus
    bus.on('pin:change', (ev) => {
      this.#inputsVersion++
      for (const pinId of this.#partPinIds(ev.deviceId, ev.pinId)) {
        const key = makePinKey(ev.deviceId, pinId)
        const prev = this.#pinStates.get(key)
        this.#pinStates.set(key, {
          partInstanceId: ev.deviceId,
          pinId,
          mode: ev.mode,
          pwmDuty: prev?.pwmDuty,
        })
        if (pinId !== ev.pinId) continue
        if ((ev.mode === 'output_high' || ev.mode === 'output_low') && prev?.mode !== ev.mode) {
          const high = ev.mode === 'output_high'
          this.#pushBadge({
            partInstanceId: ev.deviceId,
            pinId: ev.pinId,
            text: `${ev.pinId} ${high ? 'HIGH' : 'LOW'}`,
            tone: high ? 'high' : 'low',
          })
        }
      }
    })
    bus.on('pwm:change', (ev) => {
      this.#inputsVersion++
      // The parts next to the board see the PWM too (motors, RGB LEDs, buzzers, transistor bases).
      this.#bridges.forEach((bridge, i) => {
        if (this.#bridgeBoardIds[i] === ev.deviceId) {
          bridge.setBoardPwm(ev.pinId, ev.duty, ev.frequencyHz ?? 0)
        }
      })
      for (const pinId of this.#partPinIds(ev.deviceId, ev.pinId)) {
        const key = makePinKey(ev.deviceId, pinId)
        const prev = this.#pinStates.get(key)
        this.#pinStates.set(key, {
          partInstanceId: ev.deviceId,
          pinId,
          mode: prev?.mode ?? (ev.duty > 0 ? 'output_high' : 'output_low'),
          pwmDuty: ev.duty,
        })
        if (pinId === ev.pinId && ev.duty > 0 && ev.duty < 1) {
          this.#pushBadge({
            partInstanceId: ev.deviceId,
            pinId: ev.pinId,
            text: `${ev.pinId} PWM ${Math.round(ev.duty * 100)} %`,
            tone: 'info',
          })
        }
      }
    })
    bus.on('uart:tx', (ev) => {
      const links = this.#uartLinks.get(`${ev.deviceId}:${ev.port}`)
      if (links) for (const l of links) l.emulator.sendUart(ev.byte & 0xff, l.port)
      let chunk = this.#pendingUart.get(ev.deviceId)
      if (!chunk) {
        chunk = { bytes: [], timesNs: [] }
        this.#pendingUart.set(ev.deviceId, chunk)
      }
      chunk.bytes.push(ev.byte & 0xff)
      chunk.timesNs.push(ev.timeNs)
      this.#txPulseUntilNs.set(ev.deviceId, ev.timeNs + UART_LED_PULSE_NS)
    })
  }

  #solve(): NetSolverResult {
    const pinDrivers: PinDriveInput[] = []
    for (const rec of this.#pinStates.values()) {
      pinDrivers.push({
        partInstanceId: rec.partInstanceId,
        pinId: rec.pinId,
        mode: rec.mode,
        pwmDuty: rec.pwmDuty,
      })
    }
    // What the parts do to the circuit: a relay or a transistor closing a path, an L298N driving
    // its outputs. Without them the LEDs behind a switch never light.
    const contacts = [...this.#config.contacts, ...this.#controlContacts]
    for (const bridge of this.#bridges) {
      contacts.push(...bridge.getDynamicContacts())
      pinDrivers.push(...bridge.getPartPinDrives())
    }
    return solveCircuit({
      parts: this.#config.parts,
      wires: this.#config.wires,
      contacts,
      catalog: this.#catalog,
      pinDrivers,
      pressedButtons: this.#pressedButtons,
      potRatios: this.#potRatios,
      benchSupplies: this.#benchSupplies,
      switchPositions: this.#switchPositions,
      dipStates: this.#dipStates,
      pressedKeypadKeys: this.#pressedKeypadKeys,
      touchedParts: this.#touchedParts,
    })
  }

  /**
   * A closed key, button or wire that joins two pins of the same board passes a level on at once, not
   * at the next solve: sketches scan a keypad matrix by pulling one row low and reading the columns
   * microseconds later. Nets that anything else drives are left to the solver.
   */
  #followLinkedPins(board: BoardRuntime, pinId: string, mode: PinDriverMode): void {
    const linked = this.#linkedPins.get(makePinKey(board.id, pinId))
    if (!linked) return
    const modes = linked.map((id) => (id === pinId ? mode : board.emulator.getPinState(id)))
    const high = modes.includes('output_low')
      ? false
      : modes.includes('output_high') || modes.includes('input_pullup')
        ? true
        : null
    if (high === null) return
    linked.forEach((id, i) => {
      if (modes[i] === 'output_high' || modes[i] === 'output_low') return
      const key = makePinKey(board.id, id)
      if (this.#lastExternalPinSent.get(key) === high) return
      for (const alias of this.#partPinIds(board.id, id)) {
        this.#lastExternalPinSent.set(makePinKey(board.id, alias), high)
      }
      board.emulator.setPin(id, high)
    })
  }

  /** Find the nets that join two or more pins of one board and that only the board itself drives. */
  #indexLinkedPins(solved: NetSolverResult): void {
    this.#linkedPins.clear()
    for (const net of solved.nets) {
      if (net.pins.length < 2) continue
      for (const board of this.#boards) {
        const own = net.pins.filter((p) => p.partInstanceId === board.id)
        if (own.length < 2) continue
        if (net.drivers.some((d) => d.partInstanceId !== board.id || !GPIO_DRIVES.has(d.kind))) {
          continue
        }
        const ids = [...new Set(own.map((p) => board.emulator.resolvePinAlias(p.pinId)))]
        if (ids.length < 2) continue
        for (const id of ids) this.#linkedPins.set(makePinKey(board.id, id), ids)
      }
    }
  }

  #syncExternalInputsToBoards(solved: NetSolverResult): void {
    this.#indexLinkedPins(solved)
    for (const board of this.#boards) {
      const manifest = this.#catalog.get(board.partId)
      if (!manifest) continue
      for (const pin of manifest.pins) {
        if (!GPIO_PIN_TYPES.has(pin.type)) continue
        const key = makePinKey(board.id, pin.id)
        const netId = solved.pinToNetId.get(key)
        const net = netId ? solved.netById.get(netId) : undefined

        // 1. Analog channel voltage (A0..A15) from a potentiometer / divider or a driven net
        const channel = board.emulator.getAdcChannelForPin(pin.id)
        if (channel !== null && netId) {
          const analogV = solved.analogNetVoltages.get(netId) ?? net?.voltage ?? null
          if (analogV !== null) {
            const adcKey = `${board.id}:adc${channel}`
            const prevV = this.#lastAdcSent.get(adcKey)
            if (prevV === undefined || Math.abs(prevV - analogV) > 0.005) {
              this.#lastAdcSent.set(adcKey, analogV)
              board.emulator.setAdc(channel, analogV)
            }
          }
        }

        // 2. External digital level for MCU pins configured as input / input_pullup
        const mcuState = this.#pinStates.get(key)
        const isOutput = mcuState?.mode === 'output_high' || mcuState?.mode === 'output_low'
        if (!isOutput && net && net.digitalValue !== null) {
          if (this.#lastExternalPinSent.get(key) !== net.digitalValue) {
            this.#lastExternalPinSent.set(key, net.digitalValue)
            board.emulator.setPin(pin.id, net.digitalValue)
          }
        }
      }
    }
  }

  #buildLivePinReadings(solved: NetSolverResult): Record<string, Record<string, LivePinReading>> {
    const readings: Record<string, Record<string, LivePinReading>> = {}
    for (const part of this.#config.parts) {
      const manifest = this.#catalog.get(part.partId)
      if (!manifest) continue
      const partMap: Record<string, LivePinReading> = {}

      for (const pin of manifest.pins) {
        const key = makePinKey(part.id, pin.id)
        const mcuState = this.#pinStates.get(key)
        const netId = solved.pinToNetId.get(key)
        const net = netId ? solved.netById.get(netId) : undefined
        const analogV = netId ? solved.analogNetVoltages.get(netId) : undefined

        if (typeof mcuState?.pwmDuty === 'number' && mcuState.pwmDuty > 0 && mcuState.pwmDuty < 1) {
          partMap[pin.id] = { label: `PWM ${Math.round(mcuState.pwmDuty * 100)} %`, tone: 'pwm' }
        } else if (pin.type === 'analog' && typeof analogV === 'number') {
          const adcVal = Math.round(Math.min(1, Math.max(0, analogV / 5)) * 1023)
          partMap[pin.id] = { label: `ADC ${adcVal}`, tone: 'analog' }
        } else if (typeof analogV === 'number') {
          partMap[pin.id] = { label: `${analogV.toFixed(2)} V`, tone: 'analog' }
        } else if (net) {
          if (net.level === 'conflict') {
            partMap[pin.id] = { label: 'CONFLICT', tone: 'conflict' }
          } else if (net.level === 'high' && pin.type === 'power' && net.voltage !== null) {
            partMap[pin.id] = { label: `${+net.voltage.toFixed(2)} V`, tone: 'high' }
          } else if (net.level === 'high' || net.level === 'pullup_high') {
            partMap[pin.id] = { label: 'HIGH', tone: 'high' }
          } else if (net.level === 'low') {
            partMap[pin.id] = { label: 'LOW', tone: 'low' }
          } else {
            partMap[pin.id] = { label: 'FLOAT', tone: 'floating' }
          }
        } else if (pin.type === 'power') {
          partMap[pin.id] = { label: `${pin.voltage ?? 5} V`, tone: 'high' }
        } else if (pin.type === 'gnd') {
          partMap[pin.id] = { label: 'LOW', tone: 'low' }
        } else if (mcuState?.mode === 'output_high' || mcuState?.mode === 'input_pullup') {
          partMap[pin.id] = { label: 'HIGH', tone: 'high' }
        } else if (mcuState?.mode === 'output_low') {
          partMap[pin.id] = { label: 'LOW', tone: 'low' }
        } else {
          partMap[pin.id] = { label: 'LOW', tone: 'floating' }
        }
      }
      readings[part.id] = partMap
    }
    return readings
  }
}

function ledPinOf(mcu: string, partId = ''): string {
  if (mcu === 'rp2040') return 'GP25'
  // The ESP32-CAM's lit LED is the white flash on GPIO4.
  if (mcu === 'esp32-hal') return partId === 'esp32_cam' ? 'D4' : 'D2'
  if (mcu === 'esp8266-hal') return 'GPIO2'
  return 'D13'
}

function createBoardEmulator(
  board: SimSessionConfig['boards'][number],
  options: SimSessionCoreOptions,
  network: SimNetwork | null,
  config: SimSessionConfig,
  realNet: RealNetLink | null = null,
  extras: { sdCard?: VirtualSdCard; camera?: GuestCameraBinding } = {},
): McuEmulator {
  if (board.mcu === 'esp32-hal' || board.mcu === 'esp8266-hal' || board.mcu === 'pi') {
    if (!options.guestLauncher) throw new Error(`Board ${board.id} needs a guest worker launcher`)
    const part = config.parts.find((p) => p.id === board.id)
    const position = (part?.transform.position ?? [0, 0, 0]) as [number, number, number]
    network?.net.addStation({ id: board.id, position })
    const isPi = board.mcu === 'pi'
    // A Pi joins the first router when it boots; an ESP32 sketch calls WiFi.begin itself.
    const router = config.parts.find((p) => p.partId === WIFI_ROUTER_PART_ID)
    const props = (router?.properties ?? {}) as Record<string, unknown>
    const autoConnect =
      isPi && router
        ? {
            ssid: typeof props.ssid === 'string' && props.ssid ? props.ssid : 'Cirku',
            password: typeof props.password === 'string' ? props.password : '',
          }
        : undefined
    const program = isPi ? (board.python ?? '') : board.wasm
    if (program === undefined) throw new Error(`Board ${board.id} (ESP32 HAL) has no WebAssembly`)
    return new GuestEmulator({
      deviceId: board.id,
      kind: isPi ? 'pi' : board.mcu,
      profile: isPi
        ? PI_TIER1_PROFILE
        : board.mcu === 'esp8266-hal'
          ? ESP8266_HAL_PROFILE
          : ESP32_HAL_PROFILE,
      program,
      files: board.files,
      launcher: options.guestLauncher,
      seed: config.seed,
      network: network
        ? { net: network.net, stationId: board.id, autoConnect, real: realNet ?? undefined }
        : undefined,
      camera: extras.camera,
      sdCard: isPi ? undefined : extras.sdCard,
    })
  }
  if (board.mcu === 'rp2040') {
    const emulator = new Rp2040Emulator({ deviceId: board.id })
    if (!board.uf2) throw new Error(`Board ${board.id} (RP2040) has no .uf2 firmware`)
    emulator.loadUf2(board.uf2)
    return emulator
  }
  const emulator = new AvrEmulator({ mcu: board.mcu, deviceId: board.id, core: options.avrCore })
  emulator.loadHex(board.hex)
  return emulator
}
