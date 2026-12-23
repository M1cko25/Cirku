import * as Comlink from 'comlink'
import type { BenchSupplySettings, FireAction, SensorField, WaterAction } from '@cirku/sim-core'
import type { CameraFrameRequest } from '@cirku/parts/camera'
import type { PartControlValue } from '@cirku/parts/sdk'
import type { RealNetHostApi } from './realNetBridge'
import { createSimWorkerTarget, type SimWorkerApi } from './simWorkerApi'
import type { SimRfidAction, SimSessionConfig, SimSnapshot, SimWorldInput } from './simTypes'

/**
 * Main-thread handle on one simulation session (ADR-031). Calls that change what is shown resolve
 * only after the snapshot they produced was handed to `onSnapshot`, so callers can read the store
 * right after `await`.
 */
export interface SimEngine {
  /** True when the session runs in a Web Worker (false in tests / without Worker support). */
  readonly inWorker: boolean
  init(config: SimSessionConfig): Promise<void>
  run(speed: number): Promise<void>
  pause(): Promise<void>
  setSpeed(speed: number): Promise<void>
  step(): Promise<void>
  setButtonPressed(partInstanceId: string, pressed: boolean): Promise<void>
  setPotRatio(partInstanceId: string, ratio: number): Promise<void>
  setTrimmer(partInstanceId: string, property: string, value: number): Promise<boolean>
  setBenchSupply(partInstanceId: string, settings: Partial<BenchSupplySettings>): Promise<void>
  setSwitchPosition(partInstanceId: string, position: 0 | 1): Promise<void>
  setDipSwitch(partInstanceId: string, index: number, on: boolean): Promise<void>
  setKeypadKeyPressed(partInstanceId: string, key: string, pressed: boolean): Promise<void>
  setTouchActive(partInstanceId: string, active: boolean): Promise<void>
  setControl(
    partInstanceId: string,
    controlId: string,
    value: PartControlValue,
    holdMs?: number,
  ): Promise<boolean>
  setSensorValue(partInstanceId: string, field: SensorField, value: number | null): Promise<void>
  setRfidCard(cardId: string, action: SimRfidAction): Promise<boolean>
  waterAction(itemId: string, action: WaterAction): Promise<boolean>
  /** Light, put out or more smoke; false when it does not fit. */
  fireAction(itemId: string, action: FireAction): Promise<boolean>
  triggerIrKey(address: number, command: number): Promise<void>
  sendUart(boardId: string, bytes: number[]): Promise<boolean>
  syncWorld(input: SimWorldInput): Promise<void>
  mqttPublish(topic: string, payload: string, qos: 0 | 1, retain: boolean): Promise<boolean>
  setStationLinkCut(boardId: string, cut: boolean): Promise<boolean>
  scheduleRouterOutage(
    routerId: string,
    startNs: bigint | null,
    durationNs: bigint,
  ): Promise<boolean>
  setRouterEnabled(routerId: string, enabled: boolean): Promise<boolean>
  /** A picture made on the UI side's own clock (webcam, video or image file; 9.2). RGBA, top row first. */
  pushCameraFrame(cameraId: string, frame: CameraFramePixels): void
  /** Answer to a lockstep `cameraRequester` call (9.6); `null` just releases the simulation. */
  answerCameraFrame(cameraId: string, frame: CameraFramePixels | null, timeNs: number): void
  dispose(): void
}

export interface CameraFramePixels {
  width: number
  height: number
  data: Uint8Array
}

export interface SimEngineOptions {
  /**
   * Called (on the main thread) for every frame a 3D-scene camera asks for while the simulation
   * runs (lockstep, 9.6). Answer with `answerCameraFrame`; the simulation waits a moment for it.
   */
  readonly cameraRequester?: (request: CameraFrameRequest) => void
  readonly onSnapshot: (snapshot: SimSnapshot) => void
  /** The worker crashed outside a call (e.g. failed to load). */
  readonly onError?: (message: string) => void
  /** Force the in-process engine (tests). Default: use a worker when `Worker` exists. */
  readonly inProcess?: boolean
  /**
   * Real-internet bridge on the main thread (Phase 8, ADR-077). Used only when the session's
   * config has `realNetwork.enabled`.
   */
  readonly realNetHost?: RealNetHostApi
}

type MaybePromise<T> = T | Promise<T>
type AsyncApi = {
  [K in keyof SimWorkerApi]: (
    ...args: Parameters<SimWorkerApi[K]>
  ) => MaybePromise<ReturnType<SimWorkerApi[K]>>
}

export function createSimEngine(options: SimEngineOptions): SimEngine {
  let appliedSeq = 0
  let disposed = false
  const waiters: { seq: number; resolve: () => void }[] = []

  const handleSnapshot = (snapshot: SimSnapshot) => {
    if (disposed) return
    options.onSnapshot(snapshot)
    appliedSeq = Math.max(appliedSeq, snapshot.seq)
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i]!.seq <= appliedSeq) {
        waiters[i]!.resolve()
        waiters.splice(i, 1)
      }
    }
  }

  const waitApplied = (seq: number): Promise<void> => {
    if (disposed || seq <= appliedSeq) return Promise.resolve()
    return new Promise((resolve) => waiters.push({ seq, resolve }))
  }
  const applied = async (seq: number): Promise<boolean> => {
    if (seq < 0) return false
    await waitApplied(seq)
    return true
  }

  const useWorker = !options.inProcess && typeof Worker !== 'undefined'
  let api: AsyncApi
  let teardown: () => void

  if (useWorker) {
    const worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' })
    worker.addEventListener('error', (ev) => {
      options.onError?.(ev.message || 'The simulation worker stopped')
    })
    const remote = Comlink.wrap<SimWorkerApi>(worker)
    void remote.subscribe(Comlink.proxy(handleSnapshot))
    if (options.realNetHost) void remote.setRealNetHost(Comlink.proxy(options.realNetHost))
    if (options.cameraRequester)
      void remote.setCameraRequester(Comlink.proxy(options.cameraRequester))
    api = remote as unknown as AsyncApi
    teardown = () => {
      remote[Comlink.releaseProxy]()
      worker.terminate()
    }
  } else {
    const target = createSimWorkerTarget()
    target.subscribe(handleSnapshot)
    if (options.realNetHost) target.setRealNetHost(options.realNetHost)
    if (options.cameraRequester) target.setCameraRequester(options.cameraRequester)
    api = target
    teardown = () => target.dispose()
  }

  // The pixel buffer moves to the worker instead of being copied (only when there is a worker).
  const transferFrame = (frame: CameraFramePixels): CameraFramePixels =>
    useWorker ? Comlink.transfer(frame, [frame.data.buffer]) : frame

  return {
    inWorker: useWorker,
    async init(config) {
      await waitApplied(await api.init(config))
    },
    async run(speed) {
      await api.run(speed)
    },
    async pause() {
      await waitApplied(await api.pause())
    },
    async setSpeed(speed) {
      await api.setSpeed(speed)
    },
    async step() {
      await waitApplied(await api.step())
    },
    async setButtonPressed(partInstanceId, pressed) {
      await waitApplied(await api.setButtonPressed(partInstanceId, pressed))
    },
    async setPotRatio(partInstanceId, ratio) {
      await waitApplied(await api.setPotRatio(partInstanceId, ratio))
    },
    async setTrimmer(partInstanceId, property, value) {
      return applied(await api.setTrimmer(partInstanceId, property, value))
    },
    async setBenchSupply(partInstanceId, settings) {
      await waitApplied(await api.setBenchSupply(partInstanceId, settings))
    },
    async setSwitchPosition(partInstanceId, position) {
      await waitApplied(await api.setSwitchPosition(partInstanceId, position))
    },
    async setDipSwitch(partInstanceId, index, on) {
      await waitApplied(await api.setDipSwitch(partInstanceId, index, on))
    },
    async setKeypadKeyPressed(partInstanceId, key, pressed) {
      await waitApplied(await api.setKeypadKeyPressed(partInstanceId, key, pressed))
    },
    async setSensorValue(partInstanceId, field, value) {
      await waitApplied(await api.setSensorValue(partInstanceId, field, value))
    },
    async setTouchActive(partInstanceId, active) {
      await waitApplied(await api.setTouchActive(partInstanceId, active))
    },
    async setControl(partInstanceId, controlId, value, holdMs) {
      return applied(await api.setControl(partInstanceId, controlId, value, holdMs))
    },
    async fireAction(itemId, action) {
      return applied(await api.fireAction(itemId, action))
    },
    async waterAction(itemId, action) {
      return applied(await api.waterAction(itemId, action))
    },
    async setRfidCard(cardId, action) {
      return applied(await api.setRfidCard(cardId, action))
    },
    async triggerIrKey(address, command) {
      await waitApplied(await api.triggerIrKey(address, command))
    },
    async sendUart(boardId, bytes) {
      const seq = await api.sendUart(boardId, bytes)
      if (seq < 0) return false
      await waitApplied(seq)
      return true
    },
    async syncWorld(input) {
      await api.syncWorld(input)
    },
    async mqttPublish(topic, payload, qos, retain) {
      return applied(await api.mqttPublish(topic, payload, qos, retain))
    },
    async setStationLinkCut(boardId, cut) {
      return applied(await api.setStationLinkCut(boardId, cut))
    },
    async scheduleRouterOutage(routerId, startNs, durationNs) {
      return applied(await api.scheduleRouterOutage(routerId, startNs, durationNs))
    },
    async setRouterEnabled(routerId, enabled) {
      return applied(await api.setRouterEnabled(routerId, enabled))
    },
    pushCameraFrame(cameraId, frame) {
      void api.pushCameraFrame(cameraId, transferFrame(frame))
    },
    answerCameraFrame(cameraId, frame, timeNs) {
      void api.answerCameraFrame(cameraId, frame ? transferFrame(frame) : null, timeNs)
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const w of waiters.splice(0)) w.resolve()
      try {
        teardown()
      } catch {
        // Ignore worker termination errors during stop.
      }
    },
  }
}
