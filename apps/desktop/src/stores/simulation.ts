import { defineStore } from 'pinia'
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import type { PartVisualState } from '@cirku/parts'
import {
  CONTROL_TAP_MS,
  CONTROL_VALUES_PROPERTY,
  controlStartValue,
  initialControlValues,
  normaliseControlValue,
  trimmersOf,
  trimmerValue,
  type PartControlOf,
  type PartControlValue,
  type PartControlValues,
  type PartTrimmer,
} from '@cirku/parts/sdk'
import type { PartManifest } from '@cirku/parts/types'
import type { PartInstance, ProjectDocument } from '@cirku/project-format'
import type { ViewportBoardLedState, ViewportFloatingBadge } from '@cirku/scene'
import {
  isBenchSupplyManifest,
  resolveBenchSupplySettings,
  type BenchSupplyEvaluation,
  type BenchSupplySettings,
  SensorCurveRunner,
  type SensorField,
  type WalkingPersonState,
  type FireAction,
  type FireState,
  type WaterAction,
  type WaterState,
  type WorldSimulation,
} from '@cirku/sim-core'
import type { Platform } from '@cirku/ui'
import { BuzzerAudioController, buzzerTones } from '@/services/buzzerAudio'
import {
  decodeUf2Firmware,
  getArduinoBoardSpec,
  isArduinoBoardPartId,
  isUf2Firmware,
  isWasmFirmware,
  decodeWasmFirmware,
} from '@/services/compilerService'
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
  type SensorReadings,
  type WorldProjectInput,
  type ZoneSparklineSample,
} from '@/services/worldService'
import { piPackagesFor } from '@cirku/emulators'
import { usePiPackagesStore } from '@/stores/piPackages'
import { createSimEngine, type CameraFramePixels, type SimEngine } from '@/sim/simEngine'
import type { CameraFrameRequest } from '@cirku/parts/camera'
import { createRealNetSession, type RealNetSession } from '@/services/realNet/realNetSession'
import { isPiPartId, piFilesOf, PI_HOME } from '@/services/piFiles'
import { useNetworkStore } from '@/stores/network'
import {
  RFID_TAP_NS,
  type SimBoardConfig,
  type SimRfidAction,
  type SimSessionConfig,
  type SimSnapshot,
} from '@/sim/simTypes'
import { useCompilerStore } from '@/stores/compiler'
import { useCustomPartsStore } from '@/stores/customParts'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

export type { LivePinReading } from '@/sim/simTypes'
import type { LivePinReading } from '@/sim/simTypes'

export type SimulationStatus = 'idle' | 'compiling' | 'running' | 'paused'
export type SimSpeed = 0.25 | 0.5 | 1 | 2 | 4

export const SIM_SPEED_OPTIONS: readonly SimSpeed[] = [0.25, 0.5, 1, 2, 4]

interface TimedFloatingBadge extends ViewportFloatingBadge {
  /** `Infinity` for a badge that stays ("Script stopped"). */
  readonly expiresAtMs: number
}

function toFloatingBadge({
  id,
  partInstanceId,
  pinId,
  text,
  tone,
  title,
}: TimedFloatingBadge): ViewportFloatingBadge {
  return { id, partInstanceId, pinId, text, tone, title }
}

const BADGE_TTL_MS = 1600
const MAX_FLOATING_BADGES = 4

/** Plain JSON copy (drops Vue proxies) so data can be posted to the simulation worker. */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/** What the world simulation needs from the project, without the (large) embedded room models. */
function worldInputFromProject(project: ProjectDocument): WorldProjectInput {
  return plain({
    environment: project.environment,
    scene: {
      models: (project.scene.models ?? []).map((m) => ({ ...m, glbBase64: '' })),
    },
    // Only the water needs the parts, and most projects have none.
    ...(project.environment.water
      ? {
          parts: project.parts.map(({ id, partId, transform, properties }) => ({
            id,
            partId,
            transform,
            properties,
          })),
        }
      : {}),
  })
}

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
  const switchPositions = ref<Record<string, 0 | 1>>({})
  const dipStates = ref<Record<string, boolean[]>>({})
  const pressedKeypadKeys = ref<Record<string, string[]>>({})
  const touchedPartIds = ref<Set<string>>(new Set())
  const pressedIrKeyByPartId = ref<Record<string, string | null>>({})
  /** Controls of user-built parts moved since Run, by part and control id (Custom Controls v1). */
  const controlValuesByPartId = ref<Record<string, PartControlValues>>({})
  /** Simulated time a Tap ends, by `part|control`: the control then shows "nothing" again. */
  const controlTapEndNs = reactive(new Map<string, bigint>())
  /** Bench supply settings changed while running (knobs / inspector); written to the project on Stop. */
  const benchSupplyLive = ref<Record<string, Partial<BenchSupplySettings>>>({})
  /** Solved CV / CC operating point of every bench supply while running. */
  const benchSupplyById = ref<Record<string, BenchSupplyEvaluation>>({})
  /** Levels, flows and puddles of the running simulation; null when idle (Water Simulation v1). */
  const waterState = shallowRef<WaterState | null>(null)
  /** Fires and smoke of the running simulation; null when idle (Fire and Smoke Simulation v1). */
  const fireState = shallowRef<FireState | null>(null)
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
  /** True while a simulation session exists (compiling, running or paused): live readings. */
  const isLive = computed(() => status.value !== 'idle')
  /**
   * True whenever editing parts, wires, and code must be locked (Wiring and Running v1), and
   * always for a shared project opened read-only (step 4.5).
   */
  const isEditingLocked = computed(() => status.value !== 'idle' || projectStore.readOnly)
  const formattedSimTime = computed(() => formatSimTime(simTimeNs.value))

  /** The running session: emulators, part bridges, world and solver in a Web Worker (ADR-031). */
  let engine: SimEngine | null = null
  /**
   * Renders the picture a 3D-scene camera sees at a simulated time (lockstep, 9.6). The viewport
   * registers it while it is open; without one the simulation just goes on with the test pattern.
   */
  let cameraRequestHandler: ((request: CameraFrameRequest) => CameraFramePixels | null) | null =
    null
  /** Real-internet bridge of the running session (Phase 8, ADR-077); null when off. */
  let realNet: RealNetSession | null = null
  /**
   * Program a Pi runs instead of main.py on the next Run (`/home/pi/<file>`), set by the
   * Terminal's `python3 <file>`; cleared by `setPiEntry(id, null)`.
   */
  const piEntryById = new Map<string, string>()

  function setPiEntry(piId: string, piPath: string | null) {
    if (piPath) piEntryById.set(piId, piPath)
    else piEntryById.delete(piId)
  }
  /** Main-thread copy of the world for display only (people, sensor tiles, sparklines). */
  let activeWorld: WorldSimulation | null = null
  let lastSparklineRecordSec = -1
  const buzzerAudio = new BuzzerAudioController()
  const serialBuffers = new Map<string, SerialLineBuffer>()
  const lastCompletedLineId = new Map<string, number>()
  let activeBadges: TimedFloatingBadge[] = []
  let stepInFlight = false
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
        void engine?.syncWorld({
          ...worldInputFromProject(projectStore.project),
          atNs: String(simTimeNs.value),
        })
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
    void manualSensorValues.value
    if (!activeWorld || status.value === 'idle') return null
    const mirror = sensorMirror
    if (mirror) {
      // The worker refills drying soil while a pump turns; the inspector follows the same rule.
      const pumping = projectStore.project.parts.some(
        (p) =>
          p.partId === 'pump_mini' &&
          !activeWorld?.water.hasHose(p.id) &&
          Number((partVisualByPartId.value[p.id] as { speed?: number } | undefined)?.speed ?? 0) >
            0.2,
      )
      mirror.setWatering(pumping, simTimeNs.value)
    }
    return evaluateSensorInspectorTelemetry(
      part,
      activeWorld,
      projectStore.project,
      simTimeNs.value,
      mirror ? (id, sample, t) => mirror.apply(id, sample, t) : undefined,
      (partVisualByPartId.value[part.id] as { readings?: SensorReadings } | undefined)?.readings,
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
    tone: ViewportFloatingBadge['tone'],
    options: { persistent?: boolean; title?: string; id?: string } = {},
  ) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const id = options.id ?? `${partInstanceId}:${pinId}`
    activeBadges = activeBadges.filter((b) => b.id !== id && b.expiresAtMs > now)
    activeBadges.push({
      id,
      partInstanceId,
      pinId,
      text,
      tone,
      title: options.title,
      expiresAtMs: options.persistent ? Infinity : now + BADGE_TTL_MS,
    })
    const transient = activeBadges.filter((b) => b.expiresAtMs !== Infinity)
    if (transient.length > MAX_FLOATING_BADGES) {
      const drop = new Set(transient.slice(0, transient.length - MAX_FLOATING_BADGES))
      activeBadges = activeBadges.filter((b) => !drop.has(b))
    }
    floatingBadges.value = activeBadges.map(toFloatingBadge)
  }

  /** A behaviour script that threw or ran too long keeps a red badge on its part (7.9). */
  function showScriptStoppedBadges(visuals: Record<string, PartVisualState>) {
    for (const [partInstanceId, vis] of Object.entries(visuals)) {
      if (vis.kind !== 'script') continue
      const id = `${partInstanceId}:script`
      if (activeBadges.some((b) => b.id === id)) continue
      const part = projectStore.project.parts.find((p) => p.id === partInstanceId)
      const pinId = part ? getEffectiveManifestCatalog().get(part.partId)?.pins[0]?.id : undefined
      if (!pinId) continue
      pushFloatingBadge(partInstanceId, pinId, 'Script stopped', 'error', {
        persistent: true,
        title: vis.reason,
        id,
      })
    }
  }

  function pruneExpiredBadges() {
    if (activeBadges.length === 0) return
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const next = activeBadges.filter((b) => b.expiresAtMs > now)
    if (next.length !== activeBadges.length) {
      activeBadges = next
      floatingBadges.value = activeBadges.map(toFloatingBadge)
    }
  }

  function pushSerialBytes(boardId: string, bytes: readonly number[], timesNs: readonly bigint[]) {
    const buf = getOrCreateSerialBuffer(boardId)
    let lines: readonly SerialOutputLine[] = []
    for (let i = 0; i < bytes.length; i++) {
      const byteVal = bytes[i]! & 0xff
      lines = buf.pushBytes(new Uint8Array([byteVal]), timesNs[i]!)
      if (byteVal === 0x0a && lines.length > 0) {
        const latest = lines[lines.length - 1]!
        if (lastCompletedLineId.get(boardId) !== latest.id) {
          lastCompletedLineId.set(boardId, latest.id)
          for (const listener of serialLineListeners) {
            listener(boardId, latest)
          }
        }
      }
    }
    serialLinesByBoardId.value = {
      ...serialLinesByBoardId.value,
      [boardId]: [...lines],
    }
  }

  /** Apply a state snapshot posted by the simulation worker. */
  function applySnapshot(snap: SimSnapshot) {
    if (status.value === 'idle') return
    simTimeNs.value = snap.simTimeNs
    if (snap.water) {
      waterState.value = snap.water
      activeWorld?.water.applyState(snap.water)
    }
    if (snap.fire) {
      fireState.value = snap.fire
      activeWorld?.fire.applyState(snap.fire)
    }
    if (controlTapEndNs.size > 0) endFinishedTaps(snap.simTimeNs)
    if (snap.realTimeRatio !== undefined && status.value === 'running') {
      realTimeRatio.value = snap.realTimeRatio
    }
    recordSparklineSamples(snap.simTimeNs)
    worldEvalTick.value++

    if (snap.leds) ledBrightnessByPartId.value = snap.leds
    if (snap.supplies) benchSupplyById.value = snap.supplies
    if (snap.boardLeds) boardLedsByPartId.value = snap.boardLeds
    if (snap.pinReadings) livePinReadingsByPartId.value = snap.pinReadings
    if (snap.visuals) {
      partVisualByPartId.value = snap.visuals
      showScriptStoppedBadges(snap.visuals)
    }
    // On every snapshot, not only when `visuals` changed: a buzzer that is on when the run starts or
    // resumes has no change to report.
    if (status.value === 'running') buzzerAudio.update(buzzerTones(partVisualByPartId.value))

    if (snap.network || snap.packets) useNetworkStore().apply(snap.network, snap.packets)
    for (const chunk of snap.uart) pushSerialBytes(chunk.boardId, chunk.bytes, chunk.timesNs)
    for (const badge of snap.badges) {
      pushFloatingBadge(badge.partInstanceId, badge.pinId, badge.text, badge.tone)
    }
    pruneExpiredBadges()

    if (snap.error) {
      lastError.value = snap.error
      stop()
    }
  }

  /** NETWORK panel Publish form and dashboard switches (needs a running network). */
  async function mqttPublish(
    topic: string,
    payload: string,
    qos: 0 | 1 = 0,
    retain = false,
  ): Promise<boolean> {
    return (await engine?.mqttPublish(topic, payload, qos, retain)) ?? false
  }

  /** Board inspector Disconnect switch. */
  async function setStationLinkCut(boardId: string, cut: boolean): Promise<boolean> {
    return (await engine?.setStationLinkCut(boardId, cut)) ?? false
  }

  /** Router Outage: `startSec` null = now; times are simulated seconds. */
  async function scheduleRouterOutage(
    routerId: string,
    startSec: number | null,
    durationSec: number,
  ): Promise<boolean> {
    const toNs = (s: number) => BigInt(Math.round(s * 1000)) * 1_000_000n
    return (
      (await engine?.scheduleRouterOutage(
        routerId,
        startSec === null ? null : toNs(startSec),
        toNs(durationSec),
      )) ?? false
    )
  }

  async function setRouterEnabled(routerId: string, enabled: boolean): Promise<boolean> {
    return (await engine?.setRouterEnabled(routerId, enabled)) ?? false
  }

  async function setButtonPressed(partInstanceId: string, pressed: boolean): Promise<void> {
    const next = new Set(pressedButtonIds.value)
    if (pressed) next.add(partInstanceId)
    else next.delete(partInstanceId)
    pressedButtonIds.value = next
    await engine?.setButtonPressed(partInstanceId, pressed)
  }

  async function setPotRatio(partInstanceId: string, ratio: number): Promise<void> {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0.5))
    potRatios.value = {
      ...potRatios.value,
      [partInstanceId]: clamped,
    }
    await engine?.setPotRatio(partInstanceId, clamped)
  }

  function getSwitchPosition(partInstanceId: string): 0 | 1 {
    return switchPositions.value[partInstanceId] === 1 ? 1 : 0
  }

  async function setSwitchPosition(partInstanceId: string, position: 0 | 1): Promise<void> {
    switchPositions.value = {
      ...switchPositions.value,
      [partInstanceId]: position,
    }
    await engine?.setSwitchPosition(partInstanceId, position)
  }

  async function toggleSwitchPosition(partInstanceId: string): Promise<void> {
    const next: 0 | 1 = getSwitchPosition(partInstanceId) === 0 ? 1 : 0
    await setSwitchPosition(partInstanceId, next)
  }

  function getDipState(partInstanceId: string): readonly boolean[] {
    return dipStates.value[partInstanceId] ?? [false, false, false, false]
  }

  async function setDipSwitch(partInstanceId: string, index: number, on: boolean): Promise<void> {
    if (index < 0 || index > 15) return
    const prev = dipStates.value[partInstanceId] ?? [false, false, false, false]
    const next = [...prev]
    while (next.length <= index) next.push(false)
    next[index] = on
    dipStates.value = {
      ...dipStates.value,
      [partInstanceId]: next,
    }
    await engine?.setDipSwitch(partInstanceId, index, on)
  }

  async function toggleDipSwitch(partInstanceId: string, index: number): Promise<void> {
    const current = getDipState(partInstanceId)[index] ?? false
    await setDipSwitch(partInstanceId, index, !current)
  }

  function getPressedKeypadKeys(partInstanceId: string): readonly string[] {
    return pressedKeypadKeys.value[partInstanceId] ?? []
  }

  async function setKeypadKeyPressed(
    partInstanceId: string,
    key: string,
    pressed: boolean,
  ): Promise<void> {
    const prev = pressedKeypadKeys.value[partInstanceId] ?? []
    const set = new Set(prev)
    if (pressed) set.add(key)
    else set.delete(key)
    pressedKeypadKeys.value = {
      ...pressedKeypadKeys.value,
      [partInstanceId]: [...set],
    }
    await engine?.setKeypadKeyPressed(partInstanceId, key, pressed)
  }

  function controlsOf(partInstanceId: string) {
    const part = projectStore.project.parts.find((p) => p.id === partInstanceId)
    const manifest = part ? getEffectiveManifestCatalog().get(part.partId) : undefined
    return part && manifest?.controls ? { part, controls: manifest.controls } : null
  }

  /** What a user-built part's controls are set to: live while running, else its start values. */
  function getControlValues(part: PartInstance): PartControlValues {
    const controls = getEffectiveManifestCatalog().get(part.partId)?.controls
    return {
      ...initialControlValues(controls, part.properties),
      ...controlValuesByPartId.value[part.id],
    }
  }

  function showControlValue(partInstanceId: string, controlId: string, value: PartControlValue) {
    controlValuesByPartId.value = {
      ...controlValuesByPartId.value,
      [partInstanceId]: { ...controlValuesByPartId.value[partInstanceId], [controlId]: value },
    }
  }

  function endFinishedTaps(nowNs: bigint) {
    for (const [key, endNs] of [...controlTapEndNs]) {
      if (endNs > nowNs) continue
      controlTapEndNs.delete(key)
      const cut = key.lastIndexOf('|')
      const partId = key.slice(0, cut)
      const control = controlsOf(partId)?.controls.find((c) => c.id === key.slice(cut + 1))
      if (control) showControlValue(partId, control.id, controlStartValue(control))
    }
  }

  /**
   * Work a control of a user-built part. While running it goes to the simulation; while stopped it
   * sets the part's start value (an undoable edit; buttons and taps have none). Returns `false`
   * when the part has no such control or the value does not fit.
   */
  async function setControl(
    partInstanceId: string,
    controlId: string,
    value: PartControlValue,
    holdMs?: number,
  ): Promise<boolean> {
    const found = controlsOf(partInstanceId)
    const control = found?.controls.find((c) => c.id === controlId)
    const next = control ? normaliseControlValue(control, value) : undefined
    if (!found || !control || next === undefined) return false

    if (status.value === 'idle') {
      if (control.kind === 'button' || control.kind === 'tap') return false
      if (isEditingLocked.value) return false
      const raw = found.part.properties[CONTROL_VALUES_PROPERTY]
      const saved: Record<string, unknown> = {
        ...(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}),
      }
      if (next === controlStartValue(control)) delete saved[controlId]
      else saved[controlId] = next
      projectStore.run('set_part_property', {
        id: partInstanceId,
        key: CONTROL_VALUES_PROPERTY,
        value: Object.keys(saved).length > 0 ? saved : null,
      })
      return true
    }
    if (!engine) return false
    const key = `${partInstanceId}|${controlId}`
    controlTapEndNs.delete(key)
    showControlValue(partInstanceId, controlId, next)
    if (holdMs !== undefined && next !== controlStartValue(control)) {
      controlTapEndNs.set(key, simTimeNs.value + BigInt(Math.round(holdMs)) * 1_000_000n)
    }
    return engine.setControl(partInstanceId, controlId, next, holdMs)
  }

  /** Object each tap spot uses (`partId|controlId` → name), chosen in the inspector. */
  const tapObjects = ref<Record<string, string>>({})

  function chooseTapObject(partInstanceId: string, controlId: string, object: string) {
    tapObjects.value = { ...tapObjects.value, [`${partInstanceId}|${controlId}`]: object }
  }

  /** The object a tap uses: the chosen one, else the first of the list. */
  function getTapObject(partInstanceId: string, control: PartControlOf<'tap'>): string {
    const chosen = tapObjects.value[`${partInstanceId}|${control.id}`]
    return control.objects.find((o) => o.name === chosen)?.name ?? control.objects[0]!.name
  }

  /** Is an object on the part only for the second a Tap takes? */
  function isTapping(partInstanceId: string, controlId: string): boolean {
    return controlTapEndNs.has(`${partInstanceId}|${controlId}`)
  }

  /** Put an object on the part for one simulated second. */
  function tapControl(partInstanceId: string, controlId: string, object: string) {
    return setControl(partInstanceId, controlId, object, CONTROL_TAP_MS)
  }

  async function setTouchActive(partInstanceId: string, active: boolean): Promise<void> {
    const next = new Set(touchedPartIds.value)
    if (active) next.add(partInstanceId)
    else next.delete(partInstanceId)
    touchedPartIds.value = next
    await engine?.setTouchActive(partInstanceId, active)
  }

  /** RFID cards dragged in 3D while running; on Stop they are back where the project has them. */
  const rfidCardPositions = ref<Record<string, readonly [number, number, number]>>({})
  const rfidHolds = ref<Record<string, { readerId: string; untilNs: bigint | null }>>({})

  /** The reader a card is tapped or held on now. */
  function getRfidHold(cardId: string): { readerId: string; tapping: boolean } | null {
    const hold = rfidHolds.value[cardId]
    if (!hold || (hold.untilNs !== null && simTimeNs.value >= hold.untilNs)) return null
    return { readerId: hold.readerId, tapping: hold.untilNs !== null }
  }

  /** Tap (one simulated second), hold, release or drag an RFID card while running. */
  async function setRfidCard(cardId: string, action: SimRfidAction): Promise<void> {
    if (!engine) return
    if (action.kind === 'move') {
      const next = { ...rfidCardPositions.value }
      if (action.position) next[cardId] = action.position
      else delete next[cardId]
      rfidCardPositions.value = next
    } else {
      const next = { ...rfidHolds.value }
      if (action.kind === 'release') delete next[cardId]
      else {
        next[cardId] = {
          readerId: action.readerId,
          untilNs: action.kind === 'tap' ? simTimeNs.value + RFID_TAP_NS : null,
        }
      }
      rfidHolds.value = next
    }
    await engine.setRfidCard(cardId, action)
  }

  /** Light, Put out or More smoke while running. */
  async function fireAction(itemId: string, action: FireAction): Promise<boolean> {
    return (await engine?.fireAction(itemId, action)) ?? false
  }

  /** Add water, Empty, Add dirt, Add salt, Leak or open a tap while running. */
  async function waterAction(itemId: string, action: WaterAction): Promise<boolean> {
    return (await engine?.waterAction(itemId, action)) ?? false
  }

  function clearRfidCards() {
    rfidCardPositions.value = {}
    rfidHolds.value = {}
  }

  async function toggleTouchActive(partInstanceId: string): Promise<void> {
    await setTouchActive(partInstanceId, !touchedPartIds.value.has(partInstanceId))
  }

  async function triggerIrRemoteKey(
    partInstanceId: string,
    keyLabel: string | null,
    address = 0,
    command?: number,
  ): Promise<void> {
    pressedIrKeyByPartId.value = {
      ...pressedIrKeyByPartId.value,
      [partInstanceId]: keyLabel,
    }
    if (keyLabel !== null && typeof command === 'number') {
      await engine?.triggerIrKey(address, command)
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
    await engine?.setBenchSupply(partInstanceId, plain(next))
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

  /** Onboard potentiometers turned since Run: part id → property → value. */
  const trimmerLive = ref<Record<string, Record<string, number>>>({})

  /** Where an onboard potentiometer stands: turned while running, else the part's own setting. */
  function getTrimmerValue(part: PartInstance, trimmer: PartTrimmer): number {
    return (
      trimmerLive.value[part.id]?.[trimmer.property] ??
      trimmerValue(
        trimmer,
        part.properties,
        getEffectiveManifestCatalog().get(part.partId)?.properties,
      )
    )
  }

  /**
   * Turn an onboard potentiometer of a module. When stopped this is an undoable project edit; while
   * running it applies live and is written to the project on Stop, like a real screw stays put.
   */
  async function setTrimmer(
    partInstanceId: string,
    trimmerId: string,
    value: number,
  ): Promise<boolean> {
    const part = projectStore.project.parts.find((p) => p.id === partInstanceId)
    if (!part || !Number.isFinite(value)) return false
    const manifest = getEffectiveManifestCatalog().get(part.partId)
    const trimmer = trimmersOf(part.partId, manifest).find((t) => t.id === trimmerId)
    if (!trimmer) return false
    const next = Math.min(trimmer.max, Math.max(trimmer.min, value))
    if (status.value === 'idle') {
      if (isEditingLocked.value) return false
      if (next !== getTrimmerValue(part, trimmer)) {
        projectStore.run('set_part_property', { id: part.id, key: trimmer.property, value: next })
      }
      return true
    }
    if (!engine) return false
    trimmerLive.value = {
      ...trimmerLive.value,
      [part.id]: { ...trimmerLive.value[part.id], [trimmer.property]: next },
    }
    return engine.setTrimmer(part.id, trimmer.property, next)
  }

  /** On Stop, keep the screws where they were turned to (undoable). */
  function commitTrimmersLive() {
    const live = trimmerLive.value
    trimmerLive.value = {}
    for (const [partId, values] of Object.entries(live)) {
      const part = projectStore.project.parts.find((p) => p.id === partId)
      if (!part) continue
      const manifest = getEffectiveManifestCatalog().get(part.partId)
      for (const t of trimmersOf(part.partId, manifest)) {
        const value = values[t.property]
        if (value === undefined || value === getTrimmerValue(part, t)) continue
        projectStore.run('set_part_property', { id: partId, key: t.property, value })
      }
    }
  }

  /**
   * Sensor sliders (Phase 8, 8.4): `partId|field` → value while running. The inspector reads
   * through `sensorMirror`, a main-thread copy of the worker's curve runner.
   */
  const manualSensorValues = ref<Record<string, number>>({})
  let sensorMirror: SensorCurveRunner | null = null

  /** Sensor slider while running (Phase 8, 8.4); `null` gives the sensor back to its curve. */
  async function setSensorValue(
    partInstanceId: string,
    field: SensorField,
    value: number | null,
  ): Promise<void> {
    const key = `${partInstanceId}|${field}`
    const next = { ...manualSensorValues.value }
    if (value === null) delete next[key]
    else next[key] = value
    manualSensorValues.value = next
    sensorMirror?.setManual(partInstanceId, field, value)
    await engine?.setSensorValue(partInstanceId, field, value)
  }

  function teardownSession() {
    engine?.dispose()
    engine = null
    realNet?.dispose()
    realNet = null
    buzzerAudio.silence()
    activeWorld = null
    waterState.value = null
    fireState.value = null
    lastSparklineRecordSec = -1
    activeBadges = []
    floatingBadges.value = []
    stepInFlight = false
  }

  function buildSessionConfig(boards: readonly SimBoardConfig[]): SimSessionConfig {
    const project = projectStore.project
    const catalog = getEffectiveManifestCatalog()
    const manifests: PartManifest[] = []
    for (const partId of new Set(project.parts.map((p) => p.partId))) {
      const manifest = catalog.get(partId)
      if (manifest) manifests.push(manifest)
    }
    return {
      seed: 1,
      parts: plain(project.parts),
      wires: plain(project.wires),
      contacts: plain(getProjectBreadboardContacts(project.parts)),
      manifests: plain(manifests),
      boards,
      customBehaviours: plain(
        useCustomPartsStore().packages.map((pkg) => ({
          manifest: pkg.manifest,
          meta: pkg.meta,
          behaviourScript: pkg.behaviourScript,
        })),
      ),
      world: worldInputFromProject(project),
      pressedButtons: [],
      potRatios: plain(potRatios.value),
      benchSupplies: plain(benchSupplyLive.value),
      switchPositions: plain(switchPositions.value),
      dipStates: plain(dipStates.value),
      pressedKeypadKeys: {},
      touchedParts: [],
      realNetwork: project.realNetwork?.enabled ? plain(project.realNetwork) : undefined,
      sensorCurves: project.sensorCurves ? plain(project.sensorCurves) : undefined,
    }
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
    const pis = projectStore.project.parts.filter((p) => isPiPartId(p.partId))

    // numpy / OpenCV for Pi scripts are not bundled: ask once before they download (9.4).
    const wheels = piPackagesFor(
      pis.flatMap((pi) => Object.values(piFilesOf(projectStore.project, pi.id))),
    )
    if (wheels.length > 0 && !(await usePiPackagesStore().ask(wheels))) {
      lastError.value =
        'The simulation did not start: the Pi script needs ' +
        wheels.join(' and ') +
        ', which was not downloaded.'
      return false
    }
    if (epoch !== runEpoch) return false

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

    // 2. Start a fresh deterministic session in the simulation worker (ADR-031)
    teardownSession()

    // Clear previous serial lines for active boards on fresh run
    const clearedSerial: Record<string, SerialOutputLine[]> = {}
    for (const board of [...boards, ...pis]) {
      getOrCreateSerialBuffer(board.id).clear()
      lastCompletedLineId.delete(board.id)
      clearedSerial[board.id] = []
    }
    serialLinesByBoardId.value = clearedSerial

    const boardConfigs: SimBoardConfig[] = []
    for (const board of boards) {
      const spec = getArduinoBoardSpec(board.partId)
      const hex = hexByBoardId.get(board.id)
      if (!spec || !hex) continue
      if (spec.mcu === 'esp32-hal' || spec.mcu === 'esp8266-hal') {
        if (!isWasmFirmware(hex)) continue
        boardConfigs.push({
          id: board.id,
          partId: board.partId,
          mcu: spec.mcu,
          hex: '',
          wasm: decodeWasmFirmware(hex),
        })
        continue
      }
      if (spec.mcu === 'rp2040') {
        if (!isUf2Firmware(hex)) continue
        boardConfigs.push({
          id: board.id,
          partId: board.partId,
          mcu: spec.mcu,
          hex: '',
          uf2: decodeUf2Firmware(hex),
        })
        continue
      }
      boardConfigs.push({ id: board.id, partId: board.partId, mcu: spec.mcu, hex })
    }

    // Raspberry Pis run main.py on Pyodide (no compile step; ADR-047).
    for (const pi of pis) {
      const files = piFilesOf(projectStore.project, pi.id)
      boardConfigs.push({
        id: pi.id,
        partId: pi.partId,
        mcu: 'pi',
        hex: '',
        python: files[piEntryById.get(pi.id) ?? `${PI_HOME}/main.py`] ?? '',
        files,
      })
    }
    useNetworkStore().reset()

    activeWorld = buildWorldSimulationFromProject(projectStore.project, 1)
    waterState.value = projectStore.project.environment.water ? activeWorld.water.state() : null
    fireState.value = activeWorld.fire.isEmpty ? null : activeWorld.fire.state()
    sparklineByZoneId.value = {}
    lastSparklineRecordSec = -1
    simTimeNs.value = 0n
    realTimeRatio.value = 0
    pressedButtonIds.value = new Set()
    pressedKeypadKeys.value = {}
    touchedPartIds.value = new Set()
    clearRfidCards()
    pressedIrKeyByPartId.value = {}
    controlValuesByPartId.value = {}
    controlTapEndNs.clear()

    realNet?.dispose()
    realNet = createRealNetSession(projectStore)
    manualSensorValues.value = {}
    sensorMirror = new SensorCurveRunner(projectStore.project.sensorCurves ?? [], 1)
    const nextEngine = createSimEngine({
      realNetHost: realNet?.host,
      cameraRequester: (request) => {
        let frame: CameraFramePixels | null = null
        try {
          frame = cameraRequestHandler?.(request) ?? null
        } catch {
          frame = null // a failed render must never stall the simulation
        }
        engine?.answerCameraFrame(request.cameraId, frame, request.timeNs)
      },
      onSnapshot: (snap) => {
        if (engine === nextEngine) applySnapshot(snap)
      },
      onError: (message) => {
        if (engine !== nextEngine) return
        lastError.value = message
        stop()
      },
    })
    engine = nextEngine
    try {
      await nextEngine.init(buildSessionConfig(boardConfigs))
    } catch (err) {
      if (engine === nextEngine) {
        teardownSession()
        status.value = 'idle'
        lastError.value = err instanceof Error ? err.message : String(err)
      }
      return false
    }

    if (epoch !== runEpoch || engine !== nextEngine) {
      if (engine === nextEngine) teardownSession()
      return false
    }

    // Cancel active editing states when entering simulation
    editorStore.cancelPlacing()
    editorStore.cancelDraftWire()
    if (editorStore.activeTool !== 'select') {
      editorStore.setActiveTool('select')
    }
    return true
  }

  async function startOrResume(platform: Platform): Promise<boolean> {
    if (status.value === 'running' || status.value === 'compiling') return true
    if (status.value === 'paused' && engine) {
      status.value = 'running'
      await engine.run(speed.value)
      return true
    }

    const ok = await initializeSession(platform)
    if (!ok || !engine) return false

    status.value = 'running'
    await engine.run(speed.value)
    return true
  }

  function pause() {
    if (status.value !== 'running') return
    status.value = 'paused'
    buzzerAudio.silence()
    realTimeRatio.value = 0
    void engine?.pause()
  }

  async function stepOnce(platform: Platform): Promise<boolean> {
    if (status.value === 'compiling' || stepInFlight) return false
    if (status.value === 'running') {
      pause()
    }
    if (status.value === 'idle' || !engine) {
      const ok = await initializeSession(platform)
      if (!ok) return false
      status.value = 'paused'
    }
    if (!engine) return false

    stepInFlight = true
    try {
      await engine.step()
      return true
    } finally {
      stepInFlight = false
    }
  }

  function stop() {
    runEpoch++
    teardownSession()
    status.value = 'idle'
    simTimeNs.value = 0n
    realTimeRatio.value = 0
    pressedButtonIds.value = new Set()
    pressedKeypadKeys.value = {}
    touchedPartIds.value = new Set()
    clearRfidCards()
    pressedIrKeyByPartId.value = {}
    controlValuesByPartId.value = {}
    controlTapEndNs.clear()
    commitBenchSupplyLive()
    commitTrimmersLive()
    ledBrightnessByPartId.value = {}
    boardLedsByPartId.value = {}
    partVisualByPartId.value = {}
    sparklineByZoneId.value = {}
    worldEvalTick.value++
    livePinReadingsByPartId.value = {}
  }

  /** Registers how the viewport renders a camera for the simulation (9.6). */
  function setCameraRequestHandler(
    handler: ((request: CameraFrameRequest) => CameraFramePixels | null) | null,
  ): void {
    cameraRequestHandler = handler
  }

  /** A webcam / video / image picture for a camera of the running session (9.2). */
  function pushCameraFrame(cameraId: string, frame: CameraFramePixels): void {
    engine?.pushCameraFrame(cameraId, frame)
  }

  async function sendSerial(boardPartId: string, text: string): Promise<boolean> {
    if (!engine) return false
    const bytes = encodeSerialTx(text, lineEnding.value)
    if (bytes.length === 0) return false
    return engine.sendUart(boardPartId, [...bytes])
  }

  return {
    setSensorValue,
    manualSensorValues,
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
    switchPositions,
    dipStates,
    pressedKeypadKeys,
    touchedPartIds,
    rfidCardPositions,
    getRfidHold,
    setRfidCard,
    waterState,
    waterAction,
    fireState,
    fireAction,
    pressedIrKeyByPartId,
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
    isLive,
    setPreRunValidator,
    onSerialLine,
    getPotRatio,
    getSwitchPosition,
    setSwitchPosition,
    toggleSwitchPosition,
    getDipState,
    setDipSwitch,
    toggleDipSwitch,
    getPressedKeypadKeys,
    setKeypadKeyPressed,
    controlValuesByPartId,
    getControlValues,
    setControl,
    chooseTapObject,
    getTapObject,
    isTapping,
    tapControl,
    setTouchActive,
    toggleTouchActive,
    triggerIrRemoteKey,
    getBenchSupplySettings,
    setBenchSupplySetting,
    setButtonPressed,
    setPotRatio,
    trimmerLive,
    getTrimmerValue,
    setTrimmer,
    setSpeed,
    setBaudRate,
    setLineEnding,
    clearSerial,
    startOrResume,
    pause,
    stepOnce,
    stop,
    sendSerial,
    setCameraRequestHandler,
    pushCameraFrame,
    mqttPublish,
    setPiEntry,
    setStationLinkCut,
    scheduleRouterOutage,
    setRouterEnabled,
  }
})
