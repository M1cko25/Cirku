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
import type { ViewportBoardLedState } from '@cirku/scene'
import {
  DEFAULT_SLICE_NS,
  makePinKey,
  SimScheduler,
  solveCircuit,
  WorldSimulation,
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

interface RunningBoardHandle {
  readonly partInstanceId: string
  readonly sendUart: (bytes: Uint8Array) => Promise<void> | void
  readonly dispose: () => void
}

interface PinStateRecord {
  partInstanceId: string
  pinId: string
  mode: PinDriverMode
  pwmDuty?: number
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
  const serialLinesByBoardId = ref<Record<string, SerialOutputLine[]>>({})
  const baudRate = ref<number>(9600)
  const lineEnding = ref<SerialLineEnding>('\n')
  const lastError = ref<string | null>(null)
  const sparklineByZoneId = ref<Record<string, ZoneSparklineSample[]>>({})
  const worldEvalTick = ref(0)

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
  const serialBuffers = new Map<string, SerialLineBuffer>()
  let txPulseUntilNs = new Map<string, bigint>()
  let rxPulseUntilNs = new Map<string, bigint>()
  let rafId: number | null = null
  let stepInFlight = false
  let lastFrameWallMs = 0
  let simAccumulatorNs = 0n
  let ratioWindowWallMs = 0
  let ratioWindowSimMs = 0
  let runEpoch = 0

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

  function recomputeVisualOutputs(nowNs: bigint) {
    recordSparklineSamples(nowNs)
    worldEvalTick.value++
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

    const nextLeds: Record<string, number> = {}
    const nextVisuals: Record<string, PartVisualState> = {}

    if (partBridges.length > 0) {
      for (const bridge of partBridges) {
        const solved = bridge.getLastCircuitResult()
        for (const led of solved.leds) {
          nextLeds[led.partInstanceId] = led.lit ? led.brightness : 0
        }
        Object.assign(nextVisuals, bridge.getAllVisualStates())
      }
    } else {
      const solved = solveCircuit({
        parts,
        wires,
        contacts,
        catalog: getEffectiveManifestCatalog(),
        pinDrivers,
      })
      for (const led of solved.leds) {
        nextLeds[led.partInstanceId] = led.lit ? led.brightness : 0
      }
    }

    ledBrightnessByPartId.value = nextLeds
    partVisualByPartId.value = nextVisuals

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
    txPulseUntilNs = new Map()
    rxPulseUntilNs = new Map()
    stepInFlight = false
    simAccumulatorNs = 0n
  }

  async function initializeSession(platform: Platform): Promise<boolean> {
    const epoch = ++runEpoch
    lastError.value = null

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
    })

    nextScheduler.bus.on('uart:tx', (ev) => {
      const buf = getOrCreateSerialBuffer(ev.deviceId)
      const lines = buf.pushBytes(new Uint8Array([ev.byte & 0xff]), ev.timeNs)
      serialLinesByBoardId.value = {
        ...serialLinesByBoardId.value,
        [ev.deviceId]: [...lines],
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
            sendUart: async (bytes) => {
              for (const byte of bytes) {
                await workerHandle.api.sendUart(byte)
              }
            },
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
          sendUart: (bytes) => {
            for (const byte of bytes) {
              emu.sendUart(byte)
            }
          },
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

    // Cancel active editing states when entering simulation
    editorStore.cancelPlacing()
    editorStore.cancelDraftWire()
    if (editorStore.activeTool !== 'select') {
      editorStore.setActiveTool('select')
    }

    recomputeVisualOutputs(0n)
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
          recomputeVisualOutputs(scheduler.nowNs)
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
      recomputeVisualOutputs(scheduler.nowNs)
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
    ledBrightnessByPartId.value = {}
    boardLedsByPartId.value = {}
    partVisualByPartId.value = {}
    sparklineByZoneId.value = {}
    worldEvalTick.value++
  }

  async function sendSerial(boardPartId: string, text: string): Promise<boolean> {
    const handle = boardHandles.find((h) => h.partInstanceId === boardPartId)
    if (!handle || !scheduler) return false
    const bytes = encodeSerialTx(text, lineEnding.value)
    if (bytes.length === 0) return false
    await handle.sendUart(bytes)
    rxPulseUntilNs.set(boardPartId, scheduler.nowNs + 60_000_000n)
    recomputeVisualOutputs(scheduler.nowNs)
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
