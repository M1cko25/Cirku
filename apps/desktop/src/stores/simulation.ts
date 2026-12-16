import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import {
  AvrEmulator,
  AvrPartRuntimeBridge,
  createAvrSimDevice,
  createAvrWorker,
  createAvrWorkerSimDevice,
  type AvrWorkerHandle,
} from '@cirku/emulators'
import { createDefaultBehaviourRegistry, type PartVisualState } from '@cirku/parts'
import { registerCustomPartBehaviours } from '@cirku/parts/custom'
import type { PartInstance } from '@cirku/project-format'
import type { ViewportBoardLedState, ViewportFloatingBadge } from '@cirku/scene'
import {
  DEFAULT_SLICE_NS,
  isBenchSupplyManifest,
  makePinKey,
  resolveBenchSupplySettings,
  SimScheduler,
  solveCircuit,
  WorldSimulation,
  type BenchSupplyEvaluation,
  type BenchSupplySettings,
  type NetSolverResult,
  type PinDriveInput,
  type PinDriverMode,
  type WalkingPersonState,
} from '@cirku/sim-core'
import type { Platform } from '@cirku/ui'
import { BuzzerAudioController } from '@/services/buzzerAudio'
import { getArduinoBoardSpec, isArduinoBoardPartId } from '@/services/compilerService'
import {
  encodeSerialTx,
  formatSimTime,
  SerialLineBuffer,
  type SerialLineEnding,
  type SerialOutputLine,
} from '@/services/serialBuffer'
import { getProjectBreadboardContacts } from '@/services/wireService'
import { getEffectiveManifestCatalog } from '@/services/partsCatalog'
import {
  appendSparklineSample,
  buildWorldSimulationFromProject,
  DEFAULT_SOIL_MOISTURE_PCT,
  evaluateCurrentHour,
  evaluatePeopleForProject,
  evaluateSensorInspectorTelemetry,
  getDayNightSettings,
  syncWorldSimulationFromProject,
  type SensorInspectorTelemetry,
  type ZoneSparklineSample,
} from '@/services/worldService'
import { useCompilerStore } from '@/stores/compiler'
import { useCustomPartsStore } from '@/stores/customParts'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

export type SimulationStatus = 'idle' | 'compiling' | 'running' | 'paused'
export type SimSpeed = 0.25 | 0.5 | 1 | 2 | 4

export const SIM_SPEED_OPTIONS: readonly SimSpeed[] = [0.25, 0.5, 1, 2, 4]

export interface LivePinReading {
  readonly label: string
  readonly tone: 'high' | 'low' | 'pwm' | 'analog' | 'conflict' | 'floating'
}

interface RunningBoardHandle {
  readonly partInstanceId: string
  readonly partId: string
  readonly sendUart: (bytes: Uint8Array) => Promise<void> | void
  readonly setPin: (pinId: string, high: boolean) => Promise<void> | void
  readonly setAdc: (channel: number, voltage: number) => Promise<void> | void
  readonly dispose: () => void
}

interface PinStateRecord {
  partInstanceId: string
  pinId: string
  mode: PinDriverMode
  pwmDuty?: number
}

interface TimedFloatingBadge extends ViewportFloatingBadge {
  readonly expiresAtMs: number
}

const BADGE_TTL_MS = 1600
const MAX_FLOATING_BADGES = 4

export const useSimulationStore = defineStore('simulation', () => {
  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const compilerStore = useCompilerStore()

  const status = ref<SimulationStatus>('idle')
  const speed = ref<SimSpeed>(1)
  const simTimeNs = ref<bigint>(0n)
  const realTimeRatio = ref<number>(0)
  const ledBrightnessByPartId = ref<Record<string, number>>({})
  const boardLedsByPartId = ref<Record<string, ViewportBoardLedState>>({})
  const partVisualByPartId = ref<Record<string, PartVisualState>>({})
  const pressedButtonIds = ref<Set<string>>(new Set())
  const potRatios = ref<Record<string, number>>({})
  /** Bench supply settings changed while running (knobs / inspector); written to the project on Stop. */
  const benchSupplyLive = ref<Record<string, Partial<BenchSupplySettings>>>({})
  /** Solved CV / CC operating point of every bench supply while running. */
  const benchSupplyById = ref<Record<string, BenchSupplyEvaluation>>({})
  const livePinReadingsByPartId = ref<Record<string, Record<string, LivePinReading>>>({})
  const floatingBadges = ref<ViewportFloatingBadge[]>([])
  const serialLinesByBoardId = ref<Record<string, SerialOutputLine[]>>({})
  const baudRate = ref<number>(9600)
  const lineEnding = ref<SerialLineEnding>('\n')
  const lastError = ref<string | null>(null)
  const sparklineByZoneId = ref<Record<string, ZoneSparklineSample[]>>({})
  const worldEvalTick = ref(0)
  /** Optional pre-run ERC guard hook registered by app shell / ERC service. */
  let preRunValidator: (() => string | null) | null = null
  /** Optional listener notified whenever a complete Serial line arrives (used by Plotter). */
  const serialLineListeners = new Set<(boardId: string, line: SerialOutputLine) => void>()

  const isRunning = computed(() => status.value === 'running')
  const isPaused = computed(() => status.value === 'paused')
  const isCompiling = computed(() => status.value === 'compiling')
  /** True whenever editing parts, wires, and code must be locked (Wiring and Running v1). */
  const isEditingLocked = computed(() => status.value !== 'idle')
  const formattedSimTime = computed(() => formatSimTime(simTimeNs.value))

  let scheduler: SimScheduler | null = null
  let activeWorld: WorldSimulation | null = null
  let lastSparklineRecordSec = -1
  let boardHandles: RunningBoardHandle[] = []
  let partBridges: AvrPartRuntimeBridge[] = []
  const buzzerAudio = new BuzzerAudioController()
  let pinStates = new Map<string, PinStateRecord>()
  const lastExternalPinSent = new Map<string, boolean>()
  const lastAdcSent = new Map<string, number>()
  const serialBuffers = new Map<string, SerialLineBuffer>()
  const lastCompletedLineId = new Map<string, number>()
  let activeBadges: TimedFloatingBadge[] = []
  let txPulseUntilNs = new Map<string, bigint>()
  let rxPulseUntilNs = new Map<string, bigint>()
  let rafId: number | null = null
  let stepInFlight = false
  let lastFrameWallMs = 0
  let simAccumulatorNs = 0n
  let ratioWindowWallMs = 0
  let ratioWindowSimMs = 0
  let runEpoch = 0

  function setPreRunValidator(fn: (() => string | null) | null) {
    preRunValidator = fn
  }

  function onSerialLine(listener: (boardId: string, line: SerialOutputLine) => void): () => void {
    serialLineListeners.add(listener)
    return () => {
      serialLineListeners.delete(listener)
    }
  }

  function getOrCreateSerialBuffer(boardId: string): SerialLineBuffer {
    let buf = serialBuffers.get(boardId)
    if (!buf) {
      buf = new SerialLineBuffer(2000)
      serialBuffers.set(boardId, buf)
    }
    return buf
  }

  function clearSerial(boardId: string) {
    const buf = serialBuffers.get(boardId)
    buf?.clear()
    lastCompletedLineId.delete(boardId)
    serialLinesByBoardId.value = {
      ...serialLinesByBoardId.value,
      [boardId]: [],
    }
  }

  function setSpeed(next: SimSpeed) {
    speed.value = next
  }

  function setBaudRate(next: number) {
    baudRate.value = next
  }

  function setLineEnding(next: SerialLineEnding) {
    lineEnding.value = next
  }

  function recordSparklineSamples(nowNs: bigint) {
    if (!activeWorld) return
    const nowSec = Number(nowNs) / 1_000_000_000
    if (lastSparklineRecordSec >= 0 && nowSec - lastSparklineRecordSec < 0.45) return
    lastSparklineRecordSec = nowSec

    const nextHistory: Record<string, ZoneSparklineSample[]> = { ...sparklineByZoneId.value }
    const globalSample = activeWorld.sampleEnvironment([1e6, 1e6, 1e6], nowNs)
    nextHistory.global = appendSparklineSample(nextHistory.global ?? [], {
      timeSec: nowSec,
      temperatureC: globalSample.temperatureC,
      humidityPct: globalSample.humidityPct,
      lightLux: globalSample.lightLux,
      soilMoisturePct: globalSample.soilMoisturePct,
    })

    for (const zone of projectStore.project.environment.zones ?? []) {
      const env = projectStore.project.environment
      nextHistory[zone.id] = appendSparklineSample(nextHistory[zone.id] ?? [], {
        timeSec: nowSec,
        temperatureC: zone.fields.temperatureC ?? globalSample.temperatureC,
        humidityPct: zone.fields.humidityPct ?? env.humidityPct,
        lightLux: zone.fields.lightLux ?? globalSample.lightLux,
        soilMoisturePct:
          zone.fields.soilMoisturePct ?? env.soilMoisturePct ?? DEFAULT_SOIL_MOISTURE_PCT,
      })
    }

    sparklineByZoneId.value = nextHistory
  }

  // Sync live environment/zone/day-night/person/model edits into the running WorldSimulation immediately.
  watch(
    () => [projectStore.project.environment, projectStore.project.scene.models] as const,
    () => {
      if (activeWorld) {
        syncWorldSimulationFromProject(activeWorld, projectStore.project, simTimeNs.value)
        lastSparklineRecordSec = -1
        recordSparklineSamples(simTimeNs.value)
      }
      worldEvalTick.value++
    },
    { deep: true },
  )

  const currentHourOfDay = computed(() => {
    void worldEvalTick.value
    return evaluateCurrentHour(projectStore.project, simTimeNs.value)
  })

  const isDayNightVisualActive = computed(() => {
    const dn = getDayNightSettings(projectStore.project.environment)
    return dn.enabled || Math.abs(dn.startHour - 12) > 0.01
  })

  const evaluatedPeople = computed<WalkingPersonState[]>(() => {
    void worldEvalTick.value
    return evaluatePeopleForProject(projectStore.project, simTimeNs.value, activeWorld)
  })

  function getSensorTelemetry(part: PartInstance): SensorInspectorTelemetry | null {
    void worldEvalTick.value
    if (!activeWorld || status.value === 'idle') return null
    return evaluateSensorInspectorTelemetry(
      part,
      activeWorld,
      projectStore.project,
      simTimeNs.value,
    )
  }

  function getPotRatio(partInstanceId: string): number {
    const existing = potRatios.value[partInstanceId]
    if (typeof existing === 'number' && Number.isFinite(existing)) return existing
    const part = projectStore.project.parts.find((p) => p.id === partInstanceId)
    const rawAngle = part?.properties.angle_deg
    if (typeof rawAngle === 'number' && Number.isFinite(rawAngle)) {
      return Math.min(1, Math.max(0, rawAngle / 270))
    }
    return 0.5
  }

  function pushFloatingBadge(
    partInstanceId: string,
    pinId: string,
    text: string,
    tone: 'high' | 'low' | 'info',
  ) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const id = `${partInstanceId}:${pinId}`
    activeBadges = activeBadges.filter((b) => b.id !== id && b.expiresAtMs > now)
    activeBadges.push({
      id,
      partInstanceId,
      pinId,
      text,
      tone,
      expiresAtMs: now + BADGE_TTL_MS,
    })
    if (activeBadges.length > MAX_FLOATING_BADGES) {
      activeBadges = activeBadges.slice(activeBadges.length - MAX_FLOATING_BADGES)
    }
    floatingBadges.value = activeBadges.map(
      ({ id: bid, partInstanceId: pid, pinId: pin, text: t, tone: tn }) => ({
        id: bid,
        partInstanceId: pid,
        pinId: pin,
        text: t,
        tone: tn,
      }),
    )
  }

  function pruneExpiredBadges() {
    if (activeBadges.length === 0) return
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const next = activeBadges.filter((b) => b.expiresAtMs > now)
    if (next.length !== activeBadges.length) {
      activeBadges = next
      floatingBadges.value = activeBadges.map(({ id, partInstanceId, pinId, text, tone }) => ({
        id,
        partInstanceId,
        pinId,
        text,
        tone,
      }))
    }
  }

  async function syncExternalInputsToBoards(solved: NetSolverResult): Promise<void> {
    if (boardHandles.length === 0) return

    for (const handle of boardHandles) {
      const manifest = getEffectiveManifestCatalog().get(handle.partId)
      if (!manifest) continue

      for (const pin of manifest.pins) {
        if (pin.type !== 'digital' && pin.type !== 'analog') continue
        const key = makePinKey(handle.partInstanceId, pin.id)
        const netId = solved.pinToNetId.get(key)
        const net = netId ? solved.netById.get(netId) : undefined

        // 1. Analog channel voltage (A0..A15) from potentiometer / voltage divider or driven net
        const analogMatch = /^A(\d+)$/.exec(pin.id)
        if (analogMatch && netId) {
          const channel = Number.parseInt(analogMatch[1]!, 10)
          const analogV = solved.analogNetVoltages.get(netId) ?? net?.voltage ?? null
          if (analogV !== null) {
            const adcKey = `${handle.partInstanceId}:A${channel}`
            const prevV = lastAdcSent.get(adcKey)
            if (prevV === undefined || Math.abs(prevV - analogV) > 0.005) {
              lastAdcSent.set(adcKey, analogV)
              await handle.setAdc(channel, analogV)
            }
          }
        }

        // 2. External digital input level for MCU pins configured as input / input_pullup
        const mcuState = pinStates.get(key)
        const isOutput = mcuState?.mode === 'output_high' || mcuState?.mode === 'output_low'
        if (!isOutput && net && net.digitalValue !== null) {
          const prevHigh = lastExternalPinSent.get(key)
          if (prevHigh !== net.digitalValue) {
            lastExternalPinSent.set(key, net.digitalValue)
            await handle.setPin(pin.id, net.digitalValue)
          }
        }
      }
    }
  }

  function buildLivePinReadings(
    solved: NetSolverResult,
  ): Record<string, Record<string, LivePinReading>> {
    const readings: Record<string, Record<string, LivePinReading>> = {}
    for (const part of projectStore.project.parts) {
      const manifest = getEffectiveManifestCatalog().get(part.partId)
      if (!manifest) continue
      const partMap: Record<string, LivePinReading> = {}

      for (const pin of manifest.pins) {
        const key = makePinKey(part.id, pin.id)
        const mcuState = pinStates.get(key)
        const netId = solved.pinToNetId.get(key)
        const net = netId ? solved.netById.get(netId) : undefined
        const analogV = netId ? solved.analogNetVoltages.get(netId) : undefined

        if (typeof mcuState?.pwmDuty === 'number' && mcuState.pwmDuty > 0 && mcuState.pwmDuty < 1) {
          partMap[pin.id] = {
            label: `PWM ${Math.round(mcuState.pwmDuty * 100)} %`,
            tone: 'pwm',
          }
        } else if (pin.type === 'analog' && typeof analogV === 'number') {
          const adcVal = Math.round(Math.min(1, Math.max(0, analogV / 5)) * 1023)
          partMap[pin.id] = {
            label: `ADC ${adcVal}`,
            tone: 'analog',
          }
        } else if (typeof analogV === 'number') {
          partMap[pin.id] = {
            label: `${analogV.toFixed(2)} V`,
            tone: 'analog',
          }
        } else if (net) {
          if (net.level === 'conflict') {
            partMap[pin.id] = { label: 'CONFLICT', tone: 'conflict' }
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

  function solveCurrentCircuit(): NetSolverResult {
    const parts = projectStore.project.parts
    const wires = projectStore.project.wires
    const contacts = getProjectBreadboardContacts(parts)

    const pinDrivers: PinDriveInput[] = []
    for (const rec of pinStates.values()) {
      pinDrivers.push({
        partInstanceId: rec.partInstanceId,
        pinId: rec.pinId,
        mode: rec.mode,
        pwmDuty: rec.pwmDuty,
      })
    }

    return solveCircuit({
      parts,
      wires,
      contacts,
      catalog: getEffectiveManifestCatalog(),
      pinDrivers,
      pressedButtons: pressedButtonIds.value,
      potRatios: potRatios.value,
      benchSupplies: benchSupplyLive.value,
    })
  }

  function applySolvedVisuals(solved: NetSolverResult, nowNs: bigint) {
    const parts = projectStore.project.parts
    recordSparklineSamples(nowNs)
    worldEvalTick.value++

    const nextLeds: Record<string, number> = {}
    const nextVisuals: Record<string, PartVisualState> = {}

    for (const led of solved.leds) {
      nextLeds[led.partInstanceId] = led.lit ? led.brightness : 0
    }
    // Servo, relay, OLED, NeoPixel and buzzer states come from the cycle-accurate part bridges (ADR-024).
    for (const bridge of partBridges) {
      Object.assign(nextVisuals, bridge.getAllVisualStates())
    }

    ledBrightnessByPartId.value = nextLeds
    partVisualByPartId.value = nextVisuals
    const nextSupplies: Record<string, BenchSupplyEvaluation> = {}
    for (const supply of solved.supplies) nextSupplies[supply.partInstanceId] = supply
    benchSupplyById.value = nextSupplies

    // Drive optional Web Audio tone for the first active buzzer (safely no-ops in headless Node)
    let activeBuzzerFreq = 0
    let activeBuzzerVol = 0
    for (const vis of Object.values(nextVisuals)) {
      if (vis.kind === 'buzzer' && vis.active && vis.frequencyHz > 0) {
        activeBuzzerFreq = vis.frequencyHz
        activeBuzzerVol = vis.volume
        break
      }
    }
    buzzerAudio.update(activeBuzzerFreq > 0, activeBuzzerFreq, activeBuzzerVol)

    const nextBoardLeds: Record<string, ViewportBoardLedState> = {}
    for (const part of parts) {
      if (!isArduinoBoardPartId(part.partId)) continue
      const d13Key = makePinKey(part.id, 'D13')
      const d13State = pinStates.get(d13Key)
      let l13 = 0
      if (d13State) {
        if (typeof d13State.pwmDuty === 'number') {
          l13 = d13State.pwmDuty
        } else if (d13State.mode === 'output_high') {
          l13 = 1
        }
      }
      const txUntil = txPulseUntilNs.get(part.id) ?? 0n
      const rxUntil = rxPulseUntilNs.get(part.id) ?? 0n
      nextBoardLeds[part.id] = {
        power: true,
        l13,
        tx: nowNs < txUntil,
        rx: nowNs < rxUntil,
      }
    }
    boardLedsByPartId.value = nextBoardLeds
    livePinReadingsByPartId.value = buildLivePinReadings(solved)
    pruneExpiredBadges()
  }

  async function recomputeAndSync(nowNs: bigint): Promise<void> {
    const solved = solveCurrentCircuit()
    applySolvedVisuals(solved, nowNs)
    await syncExternalInputsToBoards(solved)
  }

  async function setButtonPressed(partInstanceId: string, pressed: boolean): Promise<void> {
    const next = new Set(pressedButtonIds.value)
    if (pressed) next.add(partInstanceId)
    else next.delete(partInstanceId)
    pressedButtonIds.value = next
    if (scheduler) {
      await recomputeAndSync(scheduler.nowNs)
    }
  }

  async function setPotRatio(partInstanceId: string, ratio: number): Promise<void> {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0.5))
    potRatios.value = {
      ...potRatios.value,
      [partInstanceId]: clamped,
    }
    if (scheduler) {
      await recomputeAndSync(scheduler.nowNs)
    }
  }

  /**
   * Effective settings of a bench supply: live (running) changes first, then the part's properties.
   */
  function getBenchSupplySettings(part: PartInstance): BenchSupplySettings {
    const manifest = getEffectiveManifestCatalog().get(part.partId)
    return resolveBenchSupplySettings(part, manifest, benchSupplyLive.value[part.id])
  }

  /**
   * Change a bench supply's voltage, current limit or output switch. When stopped this is an
   * undoable project edit; while running it applies live and is written to the project on Stop.
   */
  async function setBenchSupplySetting(
    partInstanceId: string,
    patch: Partial<BenchSupplySettings>,
  ): Promise<void> {
    const part = projectStore.project.parts.find((p) => p.id === partInstanceId)
    if (!part) return
    const manifest = getEffectiveManifestCatalog().get(part.partId)
    if (!isBenchSupplyManifest(manifest)) return
    const current = getBenchSupplySettings(part)
    const next = resolveBenchSupplySettings(part, manifest, { ...current, ...patch })

    if (status.value === 'idle') {
      writeBenchSupplyToProject(part.id, current, next)
      return
    }
    benchSupplyLive.value = { ...benchSupplyLive.value, [partInstanceId]: next }
    if (scheduler) {
      await recomputeAndSync(scheduler.nowNs)
    }
  }

  function writeBenchSupplyToProject(
    partInstanceId: string,
    from: BenchSupplySettings,
    to: BenchSupplySettings,
  ) {
    const edits: [string, number | boolean][] = []
    if (Math.abs(from.vSet - to.vSet) > 1e-9) edits.push(['v_set', to.vSet])
    if (Math.abs(from.iLimit - to.iLimit) > 1e-9) edits.push(['i_limit', to.iLimit])
    if (from.outputOn !== to.outputOn) edits.push(['output_on', to.outputOn])
    for (const [key, value] of edits) {
      projectStore.run('set_part_property', { id: partInstanceId, key, value })
    }
  }

  /** On Stop, keep the knob positions: write live bench supply changes to the project (undoable). */
  function commitBenchSupplyLive() {
    const live = benchSupplyLive.value
    benchSupplyLive.value = {}
    benchSupplyById.value = {}
    for (const [partInstanceId, settings] of Object.entries(live)) {
      const part = projectStore.project.parts.find((p) => p.id === partInstanceId)
      if (!part) continue
      const manifest = getEffectiveManifestCatalog().get(part.partId)
      const saved = resolveBenchSupplySettings(part, manifest)
      const next = resolveBenchSupplySettings(part, manifest, settings)
      writeBenchSupplyToProject(partInstanceId, saved, next)
    }
  }

  function teardownHandles() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    for (const bridge of partBridges) {
      bridge.dispose()
    }
    partBridges = []
    buzzerAudio.silence()
    for (const handle of boardHandles) {
      try {
        handle.dispose()
      } catch {
        // Ignore worker termination errors during stop.
      }
    }
    boardHandles = []
    scheduler = null
    activeWorld = null
    lastSparklineRecordSec = -1
    pinStates = new Map()
    lastExternalPinSent.clear()
    lastAdcSent.clear()
    txPulseUntilNs = new Map()
    rxPulseUntilNs = new Map()
    activeBadges = []
    floatingBadges.value = []
    stepInFlight = false
    simAccumulatorNs = 0n
  }

  async function initializeSession(platform: Platform): Promise<boolean> {
    const epoch = ++runEpoch
    lastError.value = null

    // 0. Run Electrical Rule Check gate: blocking errors (shorts / 5V->3.3V) prevent Run
    if (preRunValidator) {
      const blockingMsg = preRunValidator()
      if (blockingMsg) {
        lastError.value = blockingMsg
        editorStore.openBottomTab('problems')
        return false
      }
    }

    const boards = projectStore.project.parts.filter((p) => isArduinoBoardPartId(p.partId))

    // 1. Compile any board whose sketch changed (or has no hex yet)
    status.value = 'compiling'
    const hexByBoardId = new Map<string, string>()

    for (const board of boards) {
      if (epoch !== runEpoch) return false
      if (compilerStore.needsCompile(board)) {
        const res = await compilerStore.compileBoard(platform, board.id)
        if (epoch !== runEpoch) return false
        if (!res.success || !res.hex) {
          status.value = 'idle'
          editorStore.openBottomTab('problems')
          return false
        }
        hexByBoardId.set(board.id, res.hex)
      } else {
        const build = compilerStore.getBuildState(board.id)
        if (build.hex) {
          hexByBoardId.set(board.id, build.hex)
        }
      }
    }

    if (epoch !== runEpoch) return false

    // 2. Build fresh deterministic scheduler and AVR board runtimes
    teardownHandles()
    const nextScheduler = new SimScheduler({ seed: 1, sliceNs: DEFAULT_SLICE_NS })

    // Clear previous serial lines for active boards on fresh run
    const clearedSerial: Record<string, SerialOutputLine[]> = {}
    for (const board of boards) {
      getOrCreateSerialBuffer(board.id).clear()
      lastCompletedLineId.delete(board.id)
      clearedSerial[board.id] = []
    }
    serialLinesByBoardId.value = clearedSerial

    // Subscribe to MCU events on the shared bus
    nextScheduler.bus.on('pin:change', (ev) => {
      const key = makePinKey(ev.deviceId, ev.pinId)
      const prev = pinStates.get(key)
      pinStates.set(key, {
        partInstanceId: ev.deviceId,
        pinId: ev.pinId,
        mode: ev.mode,
        pwmDuty: prev?.pwmDuty,
      })
      if (ev.mode === 'output_high' || ev.mode === 'output_low') {
        const levelText = ev.mode === 'output_high' ? 'HIGH' : 'LOW'
        if (prev?.mode !== ev.mode) {
          pushFloatingBadge(
            ev.deviceId,
            ev.pinId,
            `${ev.pinId} ${levelText}`,
            ev.mode === 'output_high' ? 'high' : 'low',
          )
        }
      }
    })

    nextScheduler.bus.on('pwm:change', (ev) => {
      const key = makePinKey(ev.deviceId, ev.pinId)
      const prev = pinStates.get(key)
      pinStates.set(key, {
        partInstanceId: ev.deviceId,
        pinId: ev.pinId,
        mode: prev?.mode ?? (ev.duty > 0 ? 'output_high' : 'output_low'),
        pwmDuty: ev.duty,
      })
      if (ev.duty > 0 && ev.duty < 1) {
        pushFloatingBadge(
          ev.deviceId,
          ev.pinId,
          `${ev.pinId} PWM ${Math.round(ev.duty * 100)} %`,
          'info',
        )
      }
    })

    nextScheduler.bus.on('uart:tx', (ev) => {
      const byteVal = ev.byte & 0xff
      const buf = getOrCreateSerialBuffer(ev.deviceId)
      const lines = buf.pushBytes(new Uint8Array([byteVal]), ev.timeNs)
      serialLinesByBoardId.value = {
        ...serialLinesByBoardId.value,
        [ev.deviceId]: [...lines],
      }
      if (byteVal === 0x0a && lines.length > 0) {
        const latest = lines[lines.length - 1]!
        if (lastCompletedLineId.get(ev.deviceId) !== latest.id) {
          lastCompletedLineId.set(ev.deviceId, latest.id)
          for (const listener of serialLineListeners) {
            listener(ev.deviceId, latest)
          }
        }
      }
      txPulseUntilNs.set(ev.deviceId, ev.timeNs + 60_000_000n)
    })

    const registry = createDefaultBehaviourRegistry()
    registerCustomPartBehaviours(registry, useCustomPartsStore().packages)
    const hasInteractiveParts = projectStore.project.parts.some((p) => registry.has(p.partId))
    const canUseWorker = typeof Worker !== 'undefined' && !hasInteractiveParts
    const world = buildWorldSimulationFromProject(projectStore.project, 1)
    activeWorld = world
    sparklineByZoneId.value = {}
    lastSparklineRecordSec = -1

    for (const board of boards) {
      const spec = getArduinoBoardSpec(board.partId)
      const hex = hexByBoardId.get(board.id)
      if (!spec || !hex) continue

      if (canUseWorker) {
        const workerHandle: AvrWorkerHandle = createAvrWorker()
        try {
          await workerHandle.api.init({ mcu: spec.mcu, deviceId: board.id })
          await workerHandle.api.load(hex)
          nextScheduler.registerDevice(createAvrWorkerSimDevice(workerHandle.api, { id: board.id }))
          boardHandles.push({
            partInstanceId: board.id,
            partId: board.partId,
            sendUart: async (bytes) => {
              for (const byte of bytes) {
                await workerHandle.api.sendUart(byte)
              }
            },
            setPin: (pinId, high) => workerHandle.api.setPin(pinId, high),
            setAdc: (channel, voltage) => workerHandle.api.setAdc(channel, voltage),
            dispose: () => workerHandle.dispose(),
          })
        } catch (err) {
          workerHandle.dispose()
          teardownHandles()
          status.value = 'idle'
          lastError.value = err instanceof Error ? err.message : String(err)
          return false
        }
      } else {
        const emu = new AvrEmulator({ mcu: spec.mcu, deviceId: board.id })
        emu.loadHex(hex)
        nextScheduler.registerDevice(createAvrSimDevice(emu, { id: board.id }))
        if (hasInteractiveParts) {
          const bridge = new AvrPartRuntimeBridge({
            emulator: emu,
            boardPartInstanceId: board.id,
            parts: projectStore.project.parts,
            wires: projectStore.project.wires,
            catalog: getEffectiveManifestCatalog(),
            world,
            registry,
            seed: 1,
          })
          partBridges.push(bridge)
          nextScheduler.registerAfterSliceHook({
            id: `part-bridge-${board.id}`,
            onAfterSlice(ctx) {
              bridge.afterSlice(ctx.endNs, ctx.durationNs)
            },
          })
        }
        boardHandles.push({
          partInstanceId: board.id,
          partId: board.partId,
          sendUart: (bytes) => {
            for (const byte of bytes) {
              emu.sendUart(byte)
            }
          },
          setPin: (pinId, high) => emu.setPin(pinId, high),
          setAdc: (channel, voltage) => emu.setAdc(channel, voltage),
          dispose: () => {},
        })
      }
    }

    if (epoch !== runEpoch) {
      teardownHandles()
      return false
    }

    scheduler = nextScheduler
    simTimeNs.value = 0n
    realTimeRatio.value = 0
    simAccumulatorNs = 0n
    ratioWindowWallMs = 0
    ratioWindowSimMs = 0
    pressedButtonIds.value = new Set()

    // Cancel active editing states when entering simulation
    editorStore.cancelPlacing()
    editorStore.cancelDraftWire()
    if (editorStore.activeTool !== 'select') {
      editorStore.setActiveTool('select')
    }

    await recomputeAndSync(0n)
    return true
  }

  function scheduleNextFrame() {
    if (status.value !== 'running') return
    rafId = requestAnimationFrame((nowMs) => {
      void tickAnimationFrame(nowMs)
    })
  }

  async function tickAnimationFrame(nowMs: number) {
    rafId = null
    if (status.value !== 'running' || !scheduler) return
    if (stepInFlight) {
      scheduleNextFrame()
      return
    }

    const activeEpoch = runEpoch
    const rawDtMs = lastFrameWallMs > 0 ? nowMs - lastFrameWallMs : 16
    lastFrameWallMs = nowMs
    const dtMs = Math.min(50, Math.max(0, rawDtMs))

    const targetNs = BigInt(Math.round(dtMs * speed.value * 1_000_000))
    simAccumulatorNs += targetNs

    const maxSlicesPerFrame = Math.max(4, Math.ceil(20 * speed.value))
    let slicesToRun = Number(simAccumulatorNs / DEFAULT_SLICE_NS)
    if (slicesToRun > maxSlicesPerFrame) {
      slicesToRun = maxSlicesPerFrame
      simAccumulatorNs = BigInt(slicesToRun) * DEFAULT_SLICE_NS
    }

    if (slicesToRun > 0) {
      stepInFlight = true
      const stepStartWall = performance.now()
      try {
        for (let i = 0; i < slicesToRun; i++) {
          if (status.value !== 'running' || activeEpoch !== runEpoch || !scheduler) break
          await scheduler.stepSlice(DEFAULT_SLICE_NS)
          simAccumulatorNs -= DEFAULT_SLICE_NS
          // Cap frame wall time at ~18 ms so UI and 3D camera stay smooth
          if (performance.now() - stepStartWall > 18) {
            simAccumulatorNs = 0n
            break
          }
        }
        if (activeEpoch === runEpoch && scheduler) {
          const prevNs = simTimeNs.value
          simTimeNs.value = scheduler.nowNs
          const advancedMs = Number(scheduler.nowNs - prevNs) / 1_000_000
          ratioWindowSimMs += advancedMs
          ratioWindowWallMs += dtMs
          if (ratioWindowWallMs >= 300) {
            realTimeRatio.value =
              ratioWindowWallMs > 0 ? ratioWindowSimMs / ratioWindowWallMs : speed.value
            ratioWindowWallMs = 0
            ratioWindowSimMs = 0
          }
          await recomputeAndSync(scheduler.nowNs)
        }
      } catch (err) {
        if (activeEpoch === runEpoch) {
          lastError.value = err instanceof Error ? err.message : String(err)
          stop()
          return
        }
      } finally {
        stepInFlight = false
      }
    } else {
      pruneExpiredBadges()
    }

    if (status.value === 'running' && activeEpoch === runEpoch) {
      scheduleNextFrame()
    }
  }

  async function startOrResume(platform: Platform): Promise<boolean> {
    if (status.value === 'running' || status.value === 'compiling') return true
    if (status.value === 'paused' && scheduler) {
      status.value = 'running'
      lastFrameWallMs = performance.now()
      simAccumulatorNs = 0n
      scheduleNextFrame()
      return true
    }

    const ok = await initializeSession(platform)
    if (!ok) return false

    status.value = 'running'
    lastFrameWallMs = performance.now()
    scheduleNextFrame()
    return true
  }

  function pause() {
    if (status.value !== 'running') return
    status.value = 'paused'
    buzzerAudio.silence()
    if (rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    realTimeRatio.value = 0
  }

  async function stepOnce(platform: Platform): Promise<boolean> {
    if (status.value === 'compiling' || stepInFlight) return false
    if (status.value === 'running') {
      pause()
    }
    if (status.value === 'idle' || !scheduler) {
      const ok = await initializeSession(platform)
      if (!ok) return false
      status.value = 'paused'
    }
    if (!scheduler) return false

    stepInFlight = true
    try {
      await scheduler.stepSlice(DEFAULT_SLICE_NS)
      simTimeNs.value = scheduler.nowNs
      await recomputeAndSync(scheduler.nowNs)
      return true
    } finally {
      stepInFlight = false
    }
  }

  function stop() {
    runEpoch++
    teardownHandles()
    status.value = 'idle'
    simTimeNs.value = 0n
    realTimeRatio.value = 0
    pressedButtonIds.value = new Set()
    commitBenchSupplyLive()
    ledBrightnessByPartId.value = {}
    boardLedsByPartId.value = {}
    partVisualByPartId.value = {}
    sparklineByZoneId.value = {}
    worldEvalTick.value++
    livePinReadingsByPartId.value = {}
  }

  async function sendSerial(boardPartId: string, text: string): Promise<boolean> {
    const handle = boardHandles.find((h) => h.partInstanceId === boardPartId)
    if (!handle || !scheduler) return false
    const bytes = encodeSerialTx(text, lineEnding.value)
    if (bytes.length === 0) return false
    await handle.sendUart(bytes)
    rxPulseUntilNs.set(boardPartId, scheduler.nowNs + 60_000_000n)
    await recomputeAndSync(scheduler.nowNs)
    return true
  }

  return {
    status,
    speed,
    simTimeNs,
    formattedSimTime,
    realTimeRatio,
    ledBrightnessByPartId,
    boardLedsByPartId,
    partVisualByPartId,
    pressedButtonIds,
    potRatios,
    benchSupplyLive,
    benchSupplyById,
    livePinReadingsByPartId,
    floatingBadges,
    serialLinesByBoardId,
    baudRate,
    lineEnding,
    lastError,
    currentHourOfDay,
    isDayNightVisualActive,
    evaluatedPeople,
    sparklineByZoneId,
    getSensorTelemetry,
    isRunning,
    isPaused,
    isCompiling,
    isEditingLocked,
    setPreRunValidator,
    onSerialLine,
    getPotRatio,
    getBenchSupplySettings,
    setBenchSupplySetting,
    setButtonPressed,
    setPotRatio,
    setSpeed,
    setBaudRate,
    setLineEnding,
    clearSerial,
    startOrResume,
    pause,
    stepOnce,
    stop,
    sendSerial,
  }
})
