import type { CameraFrameRequest, CameraFrameSource, CameraImage } from '@cirku/parts/camera'
import { resizeRgba } from './resample'

/**
 * Where the app's frame renderer hands frames to the simulation (9.2, ADR-095). The WebGL render
 * of the 3D scene lives on the UI thread; the guest's `esp_camera_fb_get` is answered inside the
 * simulation. The renderer calls `push()` as it finishes frames (the app forwards them to the sim
 * worker as messages), and `capture()` returns the newest one, resampled to the size the firmware
 * asked for. A mailbox source is **not repeatable** run to run (frames arrive on the renderer's
 * own schedule); `deterministic` says so, and the lockstep mode of 9.6 hooks `onRequest` to
 * render exactly the frame asked for instead.
 */
export class CameraFrameMailbox implements CameraFrameSource {
  deterministic: boolean
  readonly label: string
  readonly #latest = new Map<string, { image: CameraImage; timeNs: number; count: number }>()
  /** Called for every `capture` (the renderer can start the next frame). */
  onRequest: ((req: CameraFrameRequest) => void) | null = null

  constructor(label = '3D scene', deterministic = false) {
    this.label = label
    this.deterministic = deterministic
  }

  /** Stores the newest frame of a camera. */
  push(cameraId: string, image: CameraImage, timeNs = 0): void {
    const prev = this.#latest.get(cameraId)
    this.#latest.set(cameraId, { image, timeNs, count: (prev?.count ?? 0) + 1 })
  }

  /** Frames pushed so far for a camera. */
  framesReceived(cameraId: string): number {
    return this.#latest.get(cameraId)?.count ?? 0
  }

  clear(): void {
    this.#latest.clear()
  }

  capture(req: CameraFrameRequest): CameraImage | null {
    this.onRequest?.(req)
    const entry = this.#latest.get(req.cameraId)
    if (!entry) return null
    const img = entry.image
    if (img.kind === 'jpeg' || (img.width === req.width && img.height === req.height)) return img
    return {
      kind: 'rgba',
      width: req.width,
      height: req.height,
      data: resizeRgba(img.data, img.width, img.height, req.width, req.height),
    }
  }
}
