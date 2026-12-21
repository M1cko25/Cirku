import {
  cameraSourceLabel,
  isDeterministicPictureSource,
  type CameraFrameRequest,
  type CameraFrameSource,
  type CameraImage,
  type CameraPictureSource,
} from '@cirku/parts/camera'
import { CameraFrameMailbox } from './mailbox'
import { TestPatternSource } from './testPattern'

/**
 * Where a frame is rendered for a request, in lockstep with simulated time (9.6): the app's 3D-scene
 * renderer (one frame behind, with the simulation held until it answers) or, headless, a software
 * source. It sees the request's `timeNs` and `index`, never the wall clock.
 */
export type LockstepRenderer = (req: CameraFrameRequest) => CameraImage | null

export interface CameraSourceInfo {
  readonly cameraId: string
  readonly kind: CameraPictureSource
  readonly label: string
  /** True while every frame the firmware got so far was a function of seed and simulated time. */
  readonly deterministic: boolean
}

/**
 * Per-session picture routing for every camera (9.2, 9.6, ADR-095/096). A camera's source kind
 * (`picture_source` property) picks the path:
 *
 * - `scene`: frames come from the lockstep renderer set with `setLockstepRenderer` (through the
 *   mailbox's `onRequest` hook: the frame is rendered *for* the request, so the same seed gives the
 *   same pixels). Without one, frames the app pumped on its own clock are used (marked not
 *   repeatable), and with neither the deterministic `TestPatternSource` answers.
 * - `webcam` / `file`: the newest frame the app pushed (live, not repeatable); the test pattern
 *   until the first frame arrives.
 */
export class CameraFrameHub {
  /** Frames pushed by the app on its own clock (viewport pump, webcam, video file). */
  readonly live = new CameraFrameMailbox('Live', false)
  /** Frames rendered for a request in lockstep. */
  readonly lockstep = new CameraFrameMailbox('3D scene', true)
  readonly #pattern: TestPatternSource
  readonly #sources = new Map<string, HubSource>()
  #renderer: LockstepRenderer | null = null

  constructor(seed: number) {
    this.#pattern = new TestPatternSource(seed)
    this.lockstep.onRequest = (req) => {
      const image = this.#renderer?.(req)
      if (image) this.lockstep.push(req.cameraId, image, req.timeNs)
    }
  }

  setLockstepRenderer(renderer: LockstepRenderer | null): void {
    this.#renderer = renderer
  }

  get hasLockstepRenderer(): boolean {
    return this.#renderer !== null
  }

  /** The source a camera uses for this run (created once per camera). */
  sourceFor(cameraId: string, kind: CameraPictureSource, fileName?: string): CameraFrameSource {
    let s = this.#sources.get(cameraId)
    if (!s) {
      s = new HubSource(this, cameraId, kind, fileName)
      this.#sources.set(cameraId, s)
    }
    return s
  }

  /** What each camera used, for the Camera panel and the test report. */
  sourceInfo(): CameraSourceInfo[] {
    return [...this.#sources.values()].map((s) => s.info())
  }

  /** Test pattern capture (shared so every source falls back to the same picture). */
  patternFrame(req: CameraFrameRequest): CameraImage | null {
    return this.#pattern.capture(req)
  }
}

class HubSource implements CameraFrameSource {
  readonly label: string
  #usedLive = false
  constructor(
    private readonly hub: CameraFrameHub,
    private readonly cameraId: string,
    readonly kind: CameraPictureSource,
    fileName?: string,
  ) {
    this.label = cameraSourceLabel(kind, fileName)
  }

  get deterministic(): boolean {
    return isDeterministicPictureSource(this.kind) && !this.#usedLive
  }

  info(): CameraSourceInfo {
    return {
      cameraId: this.cameraId,
      kind: this.kind,
      label: this.label,
      deterministic: this.deterministic,
    }
  }

  capture(req: CameraFrameRequest): CameraImage | null {
    const hub = this.hub
    if (this.kind === 'scene') {
      if (hub.hasLockstepRenderer) {
        const frame = hub.lockstep.capture(req)
        if (frame) return frame
        return hub.patternFrame(req)
      }
      if (hub.live.framesReceived(this.cameraId) > 0) {
        this.#usedLive = true
        return hub.live.capture(req)
      }
      return hub.patternFrame(req)
    }
    if (hub.live.framesReceived(this.cameraId) > 0) return hub.live.capture(req)
    return hub.patternFrame(req)
  }
}
