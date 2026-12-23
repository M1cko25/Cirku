import type { RealMqttEvents, RealNetTransport } from '@cirku/emulators'
import type { BenchSupplySettings, FireAction, SensorField, WaterAction } from '@cirku/sim-core'
import type { PartControlValue } from '@cirku/parts/sdk'
import type { CameraFrameRequest } from '@cirku/parts/camera'
import { transportFromHost, type RealNetHostApi } from './realNetBridge'
import { SimSessionCore, type SimSessionCoreOptions } from './simSessionCore'
import type { SimRfidAction, SimSessionConfig, SimSnapshot, SimWorldInput } from './simTypes'

/** Snapshots are posted at most this often while running (render rate). */
export const SNAPSHOT_INTERVAL_MS = 16
/** Wall time one tick may spend stepping before it yields so inputs can arrive. */
export const TICK_BUDGET_MS = 8
/** A long pause of the worker (e.g. the OS suspends it) counts as at most this much time. */
const MAX_TICK_DT_MS = 100
/** If the simulation is slower than real time, drop backlog above this (no catch-up burst). */
const MAX_BACKLOG_MS = 20
/** Slices run between two wall-clock checks. */
const SLICES_PER_CHECK = 4
/** Window for the real-time ratio shown in the status bar. */
const RATIO_WINDOW_MS = 300
/** The simulation waits this long for the viewport to answer a 3D-scene camera request (9.6). */
export const CAMERA_FRAME_WAIT_MS = 250

export type SimSnapshotListener = (snapshot: SimSnapshot) => void

export interface SimWorkerTargetOptions extends SimSessionCoreOptions {
  /** Makes MQTT callbacks callable from the main thread (`Comlink.proxy` in the worker). */
  readonly wrapRealNetEvents?: (events: RealMqttEvents) => RealMqttEvents
}

/** Clock and timers, injectable so tests can run the loop with a fake clock. */
export interface SimRunnerClock {
  now(): number
  /** Run `fn` after `ms` milliseconds. */
  setTimer(fn: () => void, ms: number): () => void
  /** Run `fn` as soon as pending messages were handled (no 4 ms timer clamp). */
  yieldNow(fn: () => void): () => void
}

export function createDefaultClock(): SimRunnerClock {
  const channel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null
  const queue: (() => void)[] = []
  if (channel) {
    channel.port1.onmessage = () => {
      const fn = queue.shift()
      fn?.()
    }
  }
  return {
    now: () => performance.now(),
    setTimer(fn, ms) {
      const id = setTimeout(fn, ms)
      return () => clearTimeout(id)
    },
    yieldNow(fn) {
      if (!channel) {
        const id = setTimeout(fn, 0)
        return () => clearTimeout(id)
      }
      let cancelled = false
      queue.push(() => {
        if (!cancelled) fn()
      })
      channel.port2.postMessage(0)
      return () => {
        cancelled = true
      }
    },
  }
}

/**
 * RPC surface of the simulation worker (`sim.worker.ts`, ADR-031). Methods that change what is
 * shown post a snapshot first and return its `seq`, so the caller can wait until it is applied.
 */
export interface SimWorkerApi {
  /** Register the snapshot listener (a `Comlink.proxy` callback over the worker boundary). */
  subscribe(listener: SimSnapshotListener): void
  /**
   * Build the session at t = 0 (compiled firmware, parts, wires, world) and boot guest boards.
   * Throws on bad firmware.
   */
  init(config: SimSessionConfig): Promise<number>
  /** Run in real time × `speed` until `pause()`. */
  run(speed: number): void
  pause(): number
  setSpeed(speed: number): void
  /** Advance one 1 ms slice (paused). */
  step(): number
  setButtonPressed(partInstanceId: string, pressed: boolean): number
  setPotRatio(partInstanceId: string, ratio: number): number
  /** Onboard potentiometer of a module; -1 when the part has none for that property. */
  setTrimmer(partInstanceId: string, property: string, value: number): number
  setBenchSupply(partInstanceId: string, settings: Partial<BenchSupplySettings>): number
  setSwitchPosition(partInstanceId: string, position: 0 | 1): number
  setDipSwitch(partInstanceId: string, index: number, on: boolean): number
  setKeypadKeyPressed(partInstanceId: string, key: string, pressed: boolean): number
  setTouchActive(partInstanceId: string, active: boolean): number
  /** Control of a user-built part; -1 when there is no such control or the value does not fit it. */
  setControl(
    partInstanceId: string,
    controlId: string,
    value: PartControlValue,
    holdMs?: number,
  ): number
  /** Sensor slider while running (8.4); `null` gives the sensor back to its curve or the room. */
  setSensorValue(partInstanceId: string, field: SensorField, value: number | null): number
  /** Tap, hold, release or move an RFID card; -1 when there is no such card. */
  setRfidCard(cardId: string, action: SimRfidAction): number
  /** A button of a tank, pot or tap; -1 when it does not fit. */
  waterAction(itemId: string, action: WaterAction): number
  fireAction(itemId: string, action: FireAction): number
  triggerIrKey(address: number, command: number): number
  /** Queue bytes for a board's UART RX. Returns the snapshot seq, or -1 if there is no such board. */
  sendUart(boardId: string, bytes: number[]): number
  syncWorld(input: SimWorldInput): void
  /** Network commands (Phase 5 screens); -1 when there is no network or no such node. */
  mqttPublish(topic: string, payload: string, qos: 0 | 1, retain: boolean): number
  setStationLinkCut(boardId: string, cut: boolean): number
  scheduleRouterOutage(routerId: string, startNs: bigint | null, durationNs: bigint): number
  setRouterEnabled(routerId: string, enabled: boolean): number
  /**
   * Real-internet bridge (Phase 8, ADR-077) used by the next `init`; null = none. Over the worker
   * boundary `host` is a `Comlink.proxy` of the main thread's `RealNetHostApi`.
   */
  setRealNetHost(host: RealNetHostApi | null): void
  /**
   * A picture the UI made on its own clock (webcam, video or image file, or the viewport pump when
   * lockstep is off): RGBA, top row first. Cameras on those sources read the newest one; it is not
   * repeatable run to run (9.2, 9.6).
   */
  pushCameraFrame(
    cameraId: string,
    frame: { width: number; height: number; data: Uint8Array },
    timeNs?: number,
  ): void
  /**
   * Lockstep 3D-scene frames (9.6, ADR-096): when set, every frame request of a camera on the
   * 3D-scene source is sent to `requester` with its simulated time, and the simulation waits
   * (at most `CAMERA_FRAME_WAIT_MS`) for `answerCameraFrame`. The firmware gets the newest
   * answered frame, so the pictures follow simulated time and not the wall clock. `null` turns it off.
   */
  setCameraRequester(requester: ((request: CameraFrameRequest) => void) | null): void
  /** Answers a lockstep request; a `null` frame (no viewport) just lets the simulation go on. */
  answerCameraFrame(
    cameraId: string,
    frame: { width: number; height: number; data: Uint8Array } | null,
    timeNs: number,
  ): void
  dispose(): void
}

/**
 * Worker-side implementation: owns one `SimSessionCore` and a real-time loop that steps it off the
 * render thread. Pure (no Worker globals), so tests drive it directly or over a `MessageChannel`.
 */
export function createSimWorkerTarget(
  clock: SimRunnerClock = createDefaultClock(),
  sessionOptions: SimWorkerTargetOptions = {},
): SimWorkerApi {
  let core: SimSessionCore | null = null
  let realNetTransport: RealNetTransport | undefined
  let listener: SimSnapshotListener | null = null
  let running = false
  let speed = 1
  let cancelTick: (() => void) | null = null
  let lastTickMs = 0
  let backlogMs = 0
  let lastEmitMs = 0
  let ratioSimMs = 0
  let ratioWallMs = 0
  let pendingRatio: number | undefined
  let cameraRequester: ((request: CameraFrameRequest) => void) | null = null
  let awaitingFrameSince: number | null = null

  function emit(extra: { realTimeRatio?: number; error?: string } = {}): number {
    if (!core) return 0
    const snapshot = core.takeSnapshot(extra)
    if (listener) {
      // A Comlink proxy returns a promise; snapshots are fire-and-forget.
      void Promise.resolve(listener(snapshot)).catch(() => {})
    }
    return snapshot.seq
  }

  function stopLoop() {
    running = false
    cancelTick?.()
    cancelTick = null
  }

  function lockstepRenderer(): ((req: CameraFrameRequest) => null) | null {
    const send = cameraRequester
    if (!send) return null
    return (req) => {
      awaitingFrameSince = clock.now()
      send(req)
      return null
    }
  }

  function tick() {
    cancelTick = null
    if (!running || !core) return
    if (awaitingFrameSince !== null) {
      if (clock.now() - awaitingFrameSince < CAMERA_FRAME_WAIT_MS) {
        // Hold the simulation until the viewport answers the camera request (lockstep, 9.6).
        lastTickMs = clock.now()
        cancelTick = clock.setTimer(tick, 1)
        return
      }
      awaitingFrameSince = null
    }
    const start = clock.now()
    const dtMs = Math.min(MAX_TICK_DT_MS, Math.max(0, start - lastTickMs))
    lastTickMs = start
    backlogMs += dtMs * speed

    const due = Math.floor(backlogMs)
    let ran = 0
    try {
      while (ran < due) {
        const chunk = Math.min(SLICES_PER_CHECK, due - ran)
        core.stepSlices(chunk)
        ran += chunk
        if (clock.now() - start >= TICK_BUDGET_MS) break
      }
    } catch (err) {
      stopLoop()
      emit({ error: err instanceof Error ? err.message : String(err) })
      return
    }
    backlogMs = Math.min(backlogMs - ran, MAX_BACKLOG_MS * Math.max(1, speed))

    ratioSimMs += ran
    ratioWallMs += dtMs
    if (ratioWallMs >= RATIO_WINDOW_MS) {
      pendingRatio = ratioSimMs / ratioWallMs
      ratioSimMs = 0
      ratioWallMs = 0
    }

    const now = clock.now()
    if (now - lastEmitMs >= SNAPSHOT_INTERVAL_MS) {
      lastEmitMs = now
      emit({ realTimeRatio: pendingRatio })
      pendingRatio = undefined
    }

    cancelTick = backlogMs >= 1 ? clock.yieldNow(tick) : clock.setTimer(tick, 1)
  }

  function requireCore(): SimSessionCore {
    if (!core) throw new Error('Simulation is not initialised')
    return core
  }

  return {
    subscribe(next) {
      listener = next
    },
    pushCameraFrame(cameraId, frame, timeNs = 0) {
      core?.cameraHub.live.push(cameraId, { kind: 'rgba', ...frame }, timeNs)
    },
    setCameraRequester(requester) {
      cameraRequester = requester
      core?.cameraHub.setLockstepRenderer(lockstepRenderer())
    },
    answerCameraFrame(cameraId, frame, timeNs) {
      if (frame) core?.cameraHub.lockstep.push(cameraId, { kind: 'rgba', ...frame }, timeNs)
      awaitingFrameSince = null
    },
    setRealNetHost(host) {
      realNetTransport = host
        ? transportFromHost(host, sessionOptions.wrapRealNetEvents ?? ((e) => e))
        : undefined
    },
    async init(config) {
      stopLoop()
      core?.dispose()
      core = null
      const next = new SimSessionCore(config, {
        ...sessionOptions,
        realNetTransport,
      })
      core = next
      awaitingFrameSince = null
      next.cameraHub.setLockstepRenderer(lockstepRenderer())
      await next.bootGuests()
      if (core !== next) return -1
      return emit()
    },
    run(nextSpeed) {
      requireCore()
      speed = nextSpeed
      if (running) return
      running = true
      lastTickMs = clock.now()
      lastEmitMs = lastTickMs
      backlogMs = 0
      ratioSimMs = 0
      ratioWallMs = 0
      cancelTick = clock.setTimer(tick, 0)
    },
    pause() {
      stopLoop()
      return emit()
    },
    setSpeed(nextSpeed) {
      speed = nextSpeed
    },
    step() {
      const c = requireCore()
      c.stepSlices(1)
      c.recompute()
      return emit()
    },
    setButtonPressed(partInstanceId, pressed) {
      requireCore().setButtonPressed(partInstanceId, pressed)
      return emit()
    },
    setPotRatio(partInstanceId, ratio) {
      requireCore().setPotRatio(partInstanceId, ratio)
      return emit()
    },
    setTrimmer(partInstanceId, property, value) {
      if (!requireCore().setTrimmer(partInstanceId, property, value)) return -1
      return emit()
    },
    setBenchSupply(partInstanceId, settings) {
      requireCore().setBenchSupply(partInstanceId, settings)
      return emit()
    },
    setSwitchPosition(partInstanceId, position) {
      requireCore().setSwitchPosition(partInstanceId, position)
      return emit()
    },
    setDipSwitch(partInstanceId, index, on) {
      requireCore().setDipSwitch(partInstanceId, index, on)
      return emit()
    },
    setKeypadKeyPressed(partInstanceId, key, pressed) {
      requireCore().setKeypadKeyPressed(partInstanceId, key, pressed)
      return emit()
    },
    setSensorValue(partInstanceId, field, value) {
      requireCore().setSensorValue(partInstanceId, field, value)
      return emit()
    },
    setTouchActive(partInstanceId, active) {
      requireCore().setTouchActive(partInstanceId, active)
      return emit()
    },
    setControl(partInstanceId, controlId, value, holdMs) {
      if (!requireCore().setControl(partInstanceId, controlId, value, holdMs)) return -1
      return emit()
    },
    setRfidCard(cardId, action) {
      if (!requireCore().setRfidCard(cardId, action)) return -1
      return emit()
    },
    waterAction(itemId, action) {
      if (!requireCore().waterAction(itemId, action)) return -1
      return emit()
    },
    fireAction(itemId, action) {
      if (!requireCore().fireAction(itemId, action)) return -1
      return emit()
    },
    triggerIrKey(address, command) {
      requireCore().triggerIrKey(address, command)
      return emit()
    },
    sendUart(boardId, bytes) {
      if (!requireCore().sendUart(boardId, bytes)) return -1
      return emit()
    },
    syncWorld(input) {
      core?.syncWorld(input)
    },
    mqttPublish(topic, payload, qos, retain) {
      if (!requireCore().mqttPublish(topic, payload, qos, retain)) return -1
      return emit()
    },
    setStationLinkCut(boardId, cut) {
      if (!requireCore().setStationLinkCut(boardId, cut)) return -1
      return emit()
    },
    scheduleRouterOutage(routerId, startNs, durationNs) {
      if (!requireCore().scheduleRouterOutage(routerId, startNs, durationNs)) return -1
      return emit()
    },
    setRouterEnabled(routerId, enabled) {
      if (!requireCore().setRouterEnabled(routerId, enabled)) return -1
      return emit()
    },
    dispose() {
      stopLoop()
      core?.dispose()
      core = null
      listener = null
    },
  }
}
